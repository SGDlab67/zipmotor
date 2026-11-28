import { execSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  appendTransactionMessageInstruction,
  assertIsTransactionWithBlockhashLifetime,
  createDefaultRpcTransport,
  createKeyPairSignerFromBytes,
  createSolanaRpcFromTransport,
  createTransactionMessage,
  generateKeyPairSigner,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  isSolanaError,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  type Address,
  type Instruction,
  type KeyPairSigner,
  type RpcTransport,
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
  getCancelOfferInstructionAsync,
  getClaimTitleInstructionAsync,
  getCloseLeaseInstruction,
  getCreateLeaseInstructionAsync,
  getMarkDefaultInstruction,
  getPayInstallmentInstruction,
  getReclaimTitleInstructionAsync,
  getRegisterFinancierInstructionAsync,
  getSetImmobilizedInstruction,
  LeaseStatus,
} from '../src'

// Devnet dry-run of every instruction. Run: npm run demo:devnet (see DEMO.md).
// Needs the Solana CLI wallet (funds the demo keys) and spl-token on PATH.
const rpcUrl = process.env.ANCHOR_PROVIDER_URL ?? 'https://api.devnet.solana.com'
const keysDir = process.env.DEMO_KEYS_DIR ?? join(tmpdir(), 'zipmotor-demo-keys') // never inside the repo
const http = createDefaultRpcTransport({ url: rpcUrl })
// The public devnet RPC answers 429 in bursts. Back off and retry.
const retrying = (async (req) => {
  for (let attempt = 0; ; attempt++) {
    try {
      return await http(req)
    } catch (e) {
      const limited = isSolanaError(e, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR) && e.context.statusCode === 429
      if (!limited || attempt >= 6) throw e
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt))
    }
  }
}) as RpcTransport
const rpc = createSolanaRpcFromTransport(retrying)
const explorerCluster = rpcUrl.includes('devnet')
  ? 'cluster=devnet'
  : `cluster=custom&customUrl=${encodeURIComponent(rpcUrl)}`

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
  const sig = getSignatureFromTransaction(tx)
  const wire = getBase64EncodedWireTransaction(tx)
  await rpc.sendTransaction(wire, { encoding: 'base64', preflightCommitment: 'confirmed' }).send()
  // Confirm over HTTP, not websockets: the public devnet websocket can drop silently and hang forever.
  for (;;) {
    const {
      value: [status],
    } = await rpc.getSignatureStatuses([sig]).send()
    if (status?.err)
      throw new Error(
        `${label} failed: ${JSON.stringify(status.err, (_, x) => (typeof x === 'bigint' ? x.toString() : x))}`,
      )
    if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') break
    if ((await rpc.getBlockHeight().send()) > tx.lifetimeConstraint.lastValidBlockHeight)
      throw new Error(`${label} expired`)
    // Rebroadcast in case the first send was dropped; same signature, so it cannot land twice.
    await rpc
      .sendTransaction(wire, { encoding: 'base64', skipPreflight: true })
      .send()
      .catch(() => {})
    await new Promise((r) => setTimeout(r, 1000))
  }
  sigs.push([label, sig])
  console.log(`[tx] ${label}: https://explorer.solana.com/tx/${sig}?${explorerCluster}`)
  return sig
}

async function newKey(name: string) {
  const file = join(keysDir, `${name}.json`)
  execSync(`solana-keygen new --no-bip39-passphrase --silent --force --outfile ${file}`)
  return createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(file, 'utf8'))))
}

it('devnet demo: offer with title, pay off, claim title; default, cure; repossess; cancel an offer', async () => {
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
      await getCreateLeaseInstructionAsync({
        titleMint: await generateKeyPairSigner(),
        financier,
        rider: rider.address,
        mint,
        vinHash,
        ...terms,
      }),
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

  const titleOf = async (lease: Address) => (await fetchLease(rpc, lease)).data.titleMint
  // How many title tokens `owner` holds for this title mint (0 or 1).
  const titles = async (owner: Address, titleMint: Address) => {
    const { value } = await rpc
      .getTokenAccountsByOwner(owner, { mint: titleMint }, { commitment: 'confirmed', encoding: 'jsonParsed' })
      .send()
    return value.reduce((n, a) => n + Number(a.account.data.parsed.info.tokenAmount.amount), 0)
  }

  // 1. lease A: offered (title token minted into the lease's escrow vault; rider record not
  //    created), accepted by the rider, paid off, title claimed by the rider, lease closed
  const leaseA = await offer('A')
  const titleA = await titleOf(leaseA)
  console.log('lease A offered', show((await fetchLease(rpc, leaseA)).data))
  console.log(
    `title token ${titleA}: lease escrow holds ${await titles(leaseA, titleA)}, rider holds ${await titles(rider.address, titleA)}`,
  )
  await accept('A', leaseA)
  console.log('lease A accepted', show((await fetchLease(rpc, leaseA)).data), 'rider record', await record())
  for (const n of [1, 2, 3]) {
    await pay(`pay_installment A #${n}`, leaseA)
    console.log(`after payment ${n}: lease`, show((await fetchLease(rpc, leaseA)).data), 'rider record', await record())
  }
  expect((await fetchLease(rpc, leaseA)).data.status).toBe(LeaseStatus.Completed)
  await send(
    'claim_title A',
    await getClaimTitleInstructionAsync({
      caller: rider,
      rider: rider.address,
      financier: financier.address,
      lease: leaseA,
      titleMint: titleA,
    }),
    rider,
  )
  console.log(
    `title claimed: lease escrow holds ${await titles(leaseA, titleA)}, rider holds ${await titles(rider.address, titleA)}`,
  )
  expect(await titles(rider.address, titleA)).toBe(1)
  await send('close_lease A', getCloseLeaseInstruction({ financier, lease: leaseA }), financier)
  console.log('lease A closed: VIN free, the rider keeps the title token')

  // 2. leases B and D: accepted, never paid. mark_default is rejected until due + grace passes
  const leaseB = await offer('B')
  await accept('B', leaseB)
  const leaseD = await offer('D')
  await accept('D', leaseD)
  const acceptedD = Date.now()
  const mark = getMarkDefaultInstruction({ caller, lease: leaseB, riderRecord })
  await expect(send('mark_default B (too early, should fail)', mark, caller)).rejects.toThrow()
  console.log('mark_default before due+grace: rejected as expected')
  const wait = Number(PERIOD + GRACE) + 8
  console.log(`waiting ${wait}s for leases B and D to pass due + grace...`)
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

  // 3. the rider cures B with a late payment: Active again, lock signal cleared, title stays in escrow
  await pay('pay_installment B (late, cures)', leaseB)
  b = (await fetchLease(rpc, leaseB)).data
  console.log('lease B cured', show(b), 'rider record', await record())
  expect(b.status).toBe(LeaseStatus.Active)
  expect(b.immobilized).toBe(false)

  // 4. lease D is never cured: defaulted, then after the cure window (one more period) the
  //    financier repossesses: the title token goes back to the financier, the lease is closed
  await send('mark_default D', getMarkDefaultInstruction({ caller, lease: leaseD, riderRecord }), caller)
  const cureEnd = acceptedD + Number(PERIOD + GRACE + PERIOD) * 1000 + 8000
  const left = Math.max(0, Math.ceil((cureEnd - Date.now()) / 1000))
  console.log(`waiting ${left}s for lease D's cure window to pass...`)
  await sleep(left * 1000)
  const titleD = await titleOf(leaseD)
  await send(
    'reclaim_title D',
    await getReclaimTitleInstructionAsync({ financier, lease: leaseD, titleMint: titleD }),
    financier,
  )
  const d = (await fetchLease(rpc, leaseD)).data
  console.log('lease D repossessed', show(d), `financier holds ${await titles(financier.address, titleD)} title token`)
  expect(d.status).toBe(LeaseStatus.Repossessed)
  expect(await titles(financier.address, titleD)).toBe(1)
  await send('close_lease D', getCloseLeaseInstruction({ financier, lease: leaseD }), financier)
  const r = (await fetchRiderRecord(rpc, riderRecord)).data
  console.log('rider record', show(r))
  expect(r).toMatchObject({ onTime: 3, late: 1, defaults: 2, leasesCompleted: 1 })

  // 5. lease C: offered, then withdrawn by the financier before the rider accepts
  const leaseC = await offer('C')
  const titleC = await titleOf(leaseC)
  await send(
    'cancel_offer C',
    await getCancelOfferInstructionAsync({ financier, lease: leaseC, titleMint: titleC }),
    financier,
  )
  expect((await fetchMaybeLease(rpc, leaseC)).exists).toBe(false)
  expect((await rpc.getAccountInfo(titleC).send()).value).toBeNull()
  console.log(
    'lease C cancelled: title burned; lease, vault and title mint closed; all rent back to the financier; VIN free',
  )

  console.log('\nSignatures:')
  for (const [l, s] of sigs) console.log(`${l}\n  ${s}\n  https://explorer.solana.com/tx/${s}?${explorerCluster}`)
})
