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
  fetchMaybeConfig,
  fetchMaybeLease,
  findConfigPda,
  getAcceptLeaseInstructionAsync,
  getAllowMintInstructionAsync,
  getCancelOfferInstruction,
  getCreateLeaseInstructionAsync,
  getMarkDefaultInstruction,
  getPayInstallmentInstruction,
  getRegisterFinancierInstructionAsync,
  getSetImmobilizedInstruction,
  LeaseStatus,
} from '../src'

// Devnet dry-run of every instruction. Run: npm run demo:devnet (see DEMO.md).
// Needs the Solana CLI wallet (funds the demo keys) and spl-token on PATH.
const rpcUrl = process.env.ANCHOR_PROVIDER_URL ?? 'https://api.devnet.solana.com'
const keysDir = process.env.DEMO_KEYS_DIR ?? join(tmpdir(), 'zipmotor-demo-keys') // never inside the repo
const rpc = createSolanaRpc(rpcUrl)
// solana-test-validator serves websockets on rpc port + 1.
const rpcSubscriptions = createSolanaRpcSubscriptions(
  rpcUrl.replace('https', 'wss').replace('http', 'ws').replace(':8899', ':8900'),
)
const explorerCluster = rpcUrl.includes('devnet')
  ? 'cluster=devnet'
  : `cluster=custom&customUrl=${encodeURIComponent(rpcUrl)}`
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
  const out = {
    ...rest,
    ...(vinHash ? { vinHash: Buffer.from(vinHash as Uint8Array).toString('hex') } : {}),
    ...(status !== undefined ? { status: LeaseStatus[status as number] } : {}),
  }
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
  console.log(`[tx] ${label}: https://explorer.solana.com/tx/${sig}?${explorerCluster}`)
  return sig
}

async function newKey(name: string) {
  const file = join(keysDir, `${name}.json`)
  execSync(`solana-keygen new --no-bip39-passphrase --silent --force --outfile ${file}`)
  return createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(file, 'utf8'))))
}

it('devnet demo: offer, accept, pay x2; default, immobilize, cure; cancel an offer', async () => {
  mkdirSync(keysDir, { recursive: true })
  const [financier, rider, caller] = [await newKey('financier'), await newKey('rider'), await newKey('caller')]
  console.log(`keys in ${keysDir}\nfinancier ${financier.address}\nrider ${rider.address}`)
  for (const s of [financier, rider, caller]) sh(`solana transfer ${s.address} 0.05 --allow-unfunded-recipient`)

  const mint = sh('spl-token create-token --decimals 6').match(/Address:\s+(\w+)/)![1] as Address
  const ata = (owner: Address) =>
    sh(`spl-token create-account ${mint} --owner ${owner} --fee-payer ${homedir()}/.config/solana/id.json`).match(
      /Creating account (\w+)/,
    )![1] as Address
  const riderToken = ata(rider.address)
  const financierToken = ata(financier.address)
  sh(`spl-token mint ${mint} 10 ${riderToken}`)
  console.log(`mint ${mint} (6 decimals), 10 minted to rider`)

  // 0. the CLI wallet, as config admin, registers the fresh financier and allowlists the fresh mint
  const config = await fetchMaybeConfig(rpc, (await findConfigPda())[0])
  if (!config.exists) throw new Error('no config on this cluster: run npm run admin -- init-config ... first (DEMO.md)')
  console.log('config', show(config.data as unknown as Record<string, unknown>))
  const admin = await createKeyPairSignerFromBytes(
    Uint8Array.from(JSON.parse(readFileSync(join(homedir(), '.config/solana/id.json'), 'utf8'))),
  )
  await send(
    'register_financier',
    await getRegisterFinancierInstructionAsync({ admin, financier: financier.address }),
    admin,
  )
  await send('allow_mint', await getAllowMintInstructionAsync({ admin, mint }), admin)

  const [riderRecord] = await findRiderRecordPda({ rider: rider.address })
  const terms = { price: PRICE, installment: INSTALLMENT, periodSecs: PERIOD, graceSecs: GRACE }
  const vin = () => crypto.getRandomValues(new Uint8Array(32))
  const offer = async (name: string) => {
    const vinHash = vin()
    await send(
      `create_lease ${name} (offer)`,
      await getCreateLeaseInstructionAsync({ financier, rider: rider.address, mint, vinHash, ...terms }),
      financier,
    )
    return (await findLeasePda({ vinHash }))[0]
  }
  const accept = async (name: string, lease: Address) =>
    send(
      `accept_lease ${name}`,
      await getAcceptLeaseInstructionAsync({ rider, financier: financier.address, mint, lease, ...terms }),
      rider,
    )
  const pay = (label: string, lease: Address) =>
    send(
      label,
      getPayInstallmentInstruction({ payer: rider, lease, riderRecord, mint, payerToken: riderToken, financierToken }),
      rider,
    )
  const record = async () => show((await fetchRiderRecord(rpc, riderRecord)).data)

  // 1. lease A: offered (rider record not created), accepted by the rider, two on-time payments
  const leaseA = await offer('A')
  console.log('lease A offered', show((await fetchLease(rpc, leaseA)).data))
  await accept('A', leaseA)
  console.log('lease A accepted', show((await fetchLease(rpc, leaseA)).data), 'rider record', await record())
  for (const n of [1, 2]) {
    await pay(`pay_installment A #${n}`, leaseA)
    console.log(`after payment ${n}: lease`, show((await fetchLease(rpc, leaseA)).data), 'rider record', await record())
  }
  const a = (await fetchLease(rpc, leaseA)).data
  expect(a.paid).toBe(INSTALLMENT * 2n)
  expect(a.status).toBe(LeaseStatus.Active)

  // 2. lease B: accepted, never paid. mark_default is rejected until due + grace passes
  const leaseB = await offer('B')
  await accept('B', leaseB)
  const mark = getMarkDefaultInstruction({ caller, lease: leaseB, riderRecord })
  await expect(send('mark_default B (too early, should fail)', mark, caller)).rejects.toThrow()
  console.log('mark_default before due+grace: rejected as expected')
  const wait = Number(PERIOD + GRACE) + 8
  console.log(`waiting ${wait}s for lease B to pass due + grace...`)
  await sleep(wait * 1000)
  await send('mark_default B', mark, caller)
  await send(
    'set_immobilized B true',
    getSetImmobilizedInstruction({ financier, lease: leaseB, value: true }),
    financier,
  )
  let b = (await fetchLease(rpc, leaseB)).data
  console.log('lease B defaulted + immobilized', show(b), 'rider record', await record())
  expect(b.status).toBe(LeaseStatus.Defaulted)
  expect(b.immobilized).toBe(true)
  expect((await fetchRiderRecord(rpc, riderRecord)).data.defaults).toBe(1)

  // 3. the rider cures B with a late payment: Active again, lock signal cleared
  await pay('pay_installment B (late, cures)', leaseB)
  b = (await fetchLease(rpc, leaseB)).data
  const r = (await fetchRiderRecord(rpc, riderRecord)).data
  console.log('lease B cured', show(b), 'rider record', show(r))
  expect(b.status).toBe(LeaseStatus.Active)
  expect(b.immobilized).toBe(false)
  expect(r).toMatchObject({ onTime: 2, late: 1, defaults: 1 })

  // 4. lease C: offered, then withdrawn by the financier before the rider accepts
  const leaseC = await offer('C')
  await send('cancel_offer C', getCancelOfferInstruction({ financier, lease: leaseC }), financier)
  expect((await fetchMaybeLease(rpc, leaseC)).exists).toBe(false)
  console.log('lease C cancelled: account closed, rent back to the financier, VIN free')

  console.log('\nSignatures:')
  for (const [l, s] of sigs) console.log(`${l}\n  ${s}\n  https://explorer.solana.com/tx/${s}?${explorerCluster}`)
})
