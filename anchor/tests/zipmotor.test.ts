import { execSync } from 'node:child_process'
import {
  appendTransactionMessageInstruction,
  assertIsTransactionWithBlockhashLifetime,
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  generateKeyPairSigner,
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
import { beforeAll, describe, expect, it } from 'vitest'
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

// Runs against devnet by default (the program is deployed there). Signers are fresh per run.
const rpcUrl = process.env.ANCHOR_PROVIDER_URL ?? 'https://api.devnet.solana.com'
const rpc = createSolanaRpc(rpcUrl)
const rpcSubscriptions = createSolanaRpcSubscriptions(rpcUrl.replace('https', 'wss').replace('http', 'ws'))
const sendAndConfirm = sendAndConfirmTransactionFactory({ rpc, rpcSubscriptions })

const sh = (cmd: string) => execSync(`${cmd} --url ${rpcUrl}`, { encoding: 'utf8' })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function send(instruction: Instruction, payer: KeyPairSigner) {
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
  return getSignatureFromTransaction(tx)
}

const PRICE = 3_000_000n
const INSTALLMENT = 1_000_000n

describe('zipmotor', () => {
  let financier: KeyPairSigner
  let rival: KeyPairSigner
  let rider: KeyPairSigner
  let mint: Address
  let riderToken: Address
  let financierToken: Address
  let lease: Address
  let riderRecord: Address
  const vinHash = crypto.getRandomValues(new Uint8Array(32))

  beforeAll(async () => {
    ;[financier, rival, rider] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner(), generateKeyPairSigner()])
    for (const s of [financier, rival, rider]) sh(`solana transfer ${s.address} 0.05 --allow-unfunded-recipient`)
    mint = sh('spl-token create-token --decimals 6').match(/Address:\s+(\w+)/)![1] as Address
    const ata = (owner: Address) => sh(`spl-token create-account ${mint} --owner ${owner} --fee-payer ${process.env.HOME}/.config/solana/id.json`).match(/Creating account (\w+)/)![1] as Address
    riderToken = ata(rider.address)
    financierToken = ata(financier.address)
    sh(`spl-token mint ${mint} 10 ${riderToken}`)
    ;[lease] = await findLeasePda({ vinHash })
    ;[riderRecord] = await findRiderRecordPda({ rider: rider.address })
  }, 180_000)

  const pay = () =>
    send(
      getPayInstallmentInstruction({ payer: rider, lease, riderRecord, mint, payerToken: riderToken, financierToken }),
      rider,
    )

  it('creates a lease for a bike', async () => {
    await send(
      await getCreateLeaseInstructionAsync({
        financier, rider: rider.address, mint, vinHash, price: PRICE, installment: INSTALLMENT, periodSecs: 4n, graceSecs: 2n,
      }),
      financier,
    )
    const l = await fetchLease(rpc, lease)
    expect(l.data.status).toBe(LeaseStatus.Active)
    expect(l.data.financier).toBe(financier.address)
  }, 60_000)

  it('rejects a second lease on the same bike (the one-lease lock)', async () => {
    const ix = await getCreateLeaseInstructionAsync({
      financier: rival, rider: rider.address, mint, vinHash, price: PRICE, installment: INSTALLMENT, periodSecs: 4n, graceSecs: 2n,
    })
    await expect(send(ix, rival)).rejects.toThrow()
  }, 60_000)

  it('records an on-time payment', async () => {
    await pay()
    const [l, r] = await Promise.all([fetchLease(rpc, lease), fetchRiderRecord(rpc, riderRecord)])
    expect(l.data.paid).toBe(INSTALLMENT)
    expect(r.data.onTime).toBe(1)
  }, 60_000)

  it('marks default after the grace window, only once past due', async () => {
    const ix = getMarkDefaultInstruction({ caller: rival, lease, riderRecord })
    await expect(send(ix, rival)).rejects.toThrow() // not past due yet
    await sleep(15_000)
    await send(ix, rival)
    expect((await fetchLease(rpc, lease)).data.status).toBe(LeaseStatus.Defaulted)
    expect((await fetchRiderRecord(rpc, riderRecord)).data.defaults).toBe(1)
  }, 60_000)

  it('cures with a late payment, then completes and owns the bike', async () => {
    await pay()
    expect((await fetchLease(rpc, lease)).data.status).toBe(LeaseStatus.Active)
    await pay()
    const [l, r] = await Promise.all([fetchLease(rpc, lease), fetchRiderRecord(rpc, riderRecord)])
    expect(l.data.status).toBe(LeaseStatus.Completed)
    expect(l.data.paid).toBe(PRICE)
    expect(r.data).toMatchObject({ leasesCompleted: 1, onTime: 1, late: 2, defaults: 1 })
  }, 120_000)

  it('rejects payment on a completed lease', async () => {
    await expect(pay()).rejects.toThrow()
  }, 60_000)
})
