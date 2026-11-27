import { execSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  appendTransactionMessageInstruction,
  assertIsTransactionWithBlockhashLifetime,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  getSignatureFromTransaction,
  pipe,
  sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
  type KeyPairSigner,
} from '@solana/kit'
import { expect, it } from 'vitest'
import {
  fetchLease,
  fetchRiderRecord,
  findLeasePda,
  findRiderRecordPda,
  getCreateLeaseInstructionAsync,
  getMarkDefaultInstruction,
  getPayInstallmentInstruction,
  LeaseStatus,
} from '../src'

// Devnet dry-run of every instruction. Run: npm run demo:devnet (see DEMO.md).
// Needs the Solana CLI wallet (funds the demo keys) and spl-token on PATH.
const rpcUrl = process.env.ANCHOR_PROVIDER_URL ?? 'https://api.devnet.solana.com'
const keysDir = process.env.DEMO_KEYS_DIR ?? join(tmpdir(), 'zipmotor-demo-keys') // never inside the repo
const rpc = createSolanaRpc(rpcUrl)
const rpcSubscriptions = createSolanaRpcSubscriptions(rpcUrl.replace('https', 'wss').replace('http', 'ws'))
const sendAndConfirm = sendAndConfirmTransactionFactory({ rpc, rpcSubscriptions })

const PERIOD = 20n
const GRACE = 5n
const PRICE = 3_000_000n
const INSTALLMENT = 1_000_000n

const sh = (cmd: string) => execSync(`${cmd} --url ${rpcUrl}`, { encoding: 'utf8' })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
// Pretty-print an account: bigints as strings, no discriminator, vinHash as hex, status by name.
const show = (v: Record<string, unknown>) => {
  const { discriminator, vinHash, status, ...rest } = v
  const out = { ...rest, ...(vinHash ? { vinHash: Buffer.from(vinHash as Uint8Array).toString('hex') } : {}), ...(status !== undefined ? { status: LeaseStatus[status as number] } : {}) }
  return JSON.stringify(out, (_, x) => (typeof x === 'bigint' ? x.toString() : x), 2)
}
const sigs: [string, string][] = []

async function send(label: string, instruction: Instruction, payer: KeyPairSigner) {
  const { value: blockhash } = await rpc.getLatestBlockhash().send()
  const tx = await signTransactionMessageWithSigners(
    pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(payer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
      (m) => appendTransactionMessageInstruction(instruction, m),
    ),
  )
  assertIsTransactionWithBlockhashLifetime(tx)
  await sendAndConfirm(tx, { commitment: 'confirmed', skipPreflight: false })
  const sig = getSignatureFromTransaction(tx)
  sigs.push([label, sig])
  console.log(`[tx] ${label}: https://explorer.solana.com/tx/${sig}?cluster=devnet`)
  return sig
}

async function newKey(name: string) {
  const file = join(keysDir, `${name}.json`)
  execSync(`solana-keygen new --no-bip39-passphrase --silent --force --outfile ${file}`)
  return createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(file, 'utf8'))))
}

it('devnet demo: create_lease, pay_installment x2, mark_default', async () => {
  mkdirSync(keysDir, { recursive: true })
  const [financier, rider, caller] = [await newKey('financier'), await newKey('rider'), await newKey('caller')]
  console.log(`keys in ${keysDir}\nfinancier ${financier.address}\nrider ${rider.address}`)
  for (const s of [financier, rider, caller]) sh(`solana transfer ${s.address} 0.05 --allow-unfunded-recipient`)

  const mint = sh('spl-token create-token --decimals 6').match(/Address:\s+(\w+)/)![1] as Address
  const ata = (owner: Address) =>
    sh(`spl-token create-account ${mint} --owner ${owner} --fee-payer ${homedir()}/.config/solana/id.json`).match(/Creating account (\w+)/)![1] as Address
  const riderToken = ata(rider.address)
  const financierToken = ata(financier.address)
  sh(`spl-token mint ${mint} 10 ${riderToken}`)
  console.log(`mint ${mint} (6 decimals), 10 minted to rider`)

  const [riderRecord] = await findRiderRecordPda({ rider: rider.address })
  const vin = () => crypto.getRandomValues(new Uint8Array(32))
  const create = async (label: string, vinHash: Uint8Array) => {
    await send(
      label,
      await getCreateLeaseInstructionAsync({
        financier, rider: rider.address, mint, vinHash, price: PRICE, installment: INSTALLMENT, periodSecs: PERIOD, graceSecs: GRACE,
      }),
      financier,
    )
    return (await findLeasePda({ vinHash }))[0]
  }

  // 1. lease A, two on-time payments
  const leaseA = await create('create_lease A', vin())
  console.log('lease A', leaseA, show((await fetchLease(rpc, leaseA)).data))
  for (const n of [1, 2]) {
    await send(
      `pay_installment A #${n}`,
      getPayInstallmentInstruction({ payer: rider, lease: leaseA, riderRecord, mint, payerToken: riderToken, financierToken }),
      rider,
    )
    console.log(`after payment ${n}: lease`, show((await fetchLease(rpc, leaseA)).data), 'rider record', show((await fetchRiderRecord(rpc, riderRecord)).data))
  }
  const a = (await fetchLease(rpc, leaseA)).data
  expect(a.paid).toBe(INSTALLMENT * 2n)
  expect(a.status).toBe(LeaseStatus.Active)

  // 2. lease B, never paid: mark_default is rejected until due + grace passes
  const leaseB = await create('create_lease B', vin())
  const mark = getMarkDefaultInstruction({ caller, lease: leaseB, riderRecord })
  await expect(send('mark_default B (too early, should fail)', mark, caller)).rejects.toThrow()
  console.log('mark_default before due+grace: rejected as expected')
  const wait = Number(PERIOD + GRACE) + 8
  console.log(`waiting ${wait}s for lease B to pass due + grace...`)
  await sleep(wait * 1000)
  await send('mark_default B', mark, caller)
  const b = (await fetchLease(rpc, leaseB)).data
  const r = (await fetchRiderRecord(rpc, riderRecord)).data
  console.log('lease B', show(b), 'rider record', show(r))
  expect(b.status).toBe(LeaseStatus.Defaulted)
  expect(r.defaults).toBe(1)
  expect(r.onTime).toBe(2)

  console.log('\nSignatures:')
  for (const [l, s] of sigs) console.log(`${l}\n  ${s}\n  https://explorer.solana.com/tx/${s}?cluster=devnet`)
})
