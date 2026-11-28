import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import {
  appendTransactionMessageInstruction,
  assertIsTransactionWithBlockhashLifetime,
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  generateKeyPairSigner,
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

// Compares how a program variant treats a rider who defaults and then pays again.
// VARIANT = baseline | block | reset (which program build is deployed to the target cluster).
const VARIANT = process.env.VARIANT ?? 'baseline'
const OUT = process.env.RESULTS_FILE
const rpcUrl = process.env.ANCHOR_PROVIDER_URL ?? 'http://127.0.0.1:8899'
const rpc = createSolanaRpc(rpcUrl)
const rpcSubscriptions = createSolanaRpcSubscriptions(rpcUrl.replace('https', 'wss').replace('http', 'ws').replace(':8899', ':8900'))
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
}
const ok = async (p: Promise<unknown>) => p.then(() => true, () => false)

const PRICE = 3_000_000n
const INSTALLMENT = 1_000_000n
const PERIOD = 4n
const GRACE = 2n

describe(`cure scenarios [${VARIANT}]`, () => {
  let financier: KeyPairSigner
  let caller: KeyPairSigner
  let mint: Address
  let financierToken: Address
  const results: Record<string, unknown> = { variant: VARIANT }
  const ata = (owner: Address) =>
    sh(`spl-token create-account ${mint} --owner ${owner} --fee-payer ${process.env.HOME}/.config/solana/id.json`).match(/Creating account (\w+)/)![1] as Address

  beforeAll(async () => {
    ;[financier, caller] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()])
    for (const s of [financier, caller]) sh(`solana transfer ${s.address} 0.05 --allow-unfunded-recipient`)
    mint = sh('spl-token create-token --decimals 6').match(/Address:\s+(\w+)/)![1] as Address
    financierToken = ata(financier.address)
  }, 180_000)

  // Opens a lease, lets it lapse well past due + grace, and has a third party mark it defaulted.
  async function lapsedLease(waitMs: number) {
    const rider = await generateKeyPairSigner()
    sh(`solana transfer ${rider.address} 0.05 --allow-unfunded-recipient`)
    const riderToken = ata(rider.address)
    sh(`spl-token mint ${mint} 10 ${riderToken}`)
    const vinHash = crypto.getRandomValues(new Uint8Array(32))
    const [lease] = await findLeasePda({ vinHash })
    const [riderRecord] = await findRiderRecordPda({ rider: rider.address })
    await send(
      await getCreateLeaseInstructionAsync({
        financier, rider: rider.address, mint, vinHash, price: PRICE, installment: INSTALLMENT, periodSecs: PERIOD, graceSecs: GRACE,
      }),
      financier,
    )
    await sleep(waitMs)
    const markDefault = () => send(getMarkDefaultInstruction({ caller, lease, riderRecord }), caller)
    await markDefault()
    const pay = () =>
      send(getPayInstallmentInstruction({ payer: rider, lease, riderRecord, mint, payerToken: riderToken, financierToken }), rider)
    const snap = async () => {
      const [l, r] = await Promise.all([fetchLease(rpc, lease), fetchRiderRecord(rpc, riderRecord)])
      return { status: LeaseStatus[l.data.status], paid: Number(l.data.paid), onTime: r.data.onTime, late: r.data.late, defaults: r.data.defaults, completed: r.data.leasesCompleted }
    }
    return { markDefault, pay, snap }
  }

  // S1: a rider 3+ periods behind defaults, pays once, then anyone calls mark_default again.
  it('S1 repeat-default: one lapse, how many defaults get recorded', async () => {
    const t = await lapsedLease(16_000)
    const afterDefault = await t.snap()
    const payAccepted = await ok(t.pay())
    const afterPay = await t.snap()
    const repeatDefaultAccepted = await ok(t.markDefault())
    const final = await t.snap()
    results.S1 = { afterDefault, payAccepted, afterPay, repeatDefaultAccepted, final }
    expect(afterDefault.defaults).toBe(1)
    expect(final.defaults).toBe(VARIANT === 'baseline' ? 2 : 1)
    expect(repeatDefaultAccepted).toBe(VARIANT === 'baseline')
    expect(payAccepted).toBe(VARIANT !== 'block')
  }, 120_000)

  // S2: after defaulting, the rider tries to pay off the whole lease right away.
  it('S2 recovery: can a defaulted rider still finish the lease, and what does the record say', async () => {
    const t = await lapsedLease(16_000)
    const payments: boolean[] = []
    for (let i = 0; i < 3; i++) payments.push(await ok(t.pay()))
    const final = await t.snap()
    results.S2 = { payments, final }
    if (VARIANT === 'block') {
      expect(payments).toEqual([false, false, false])
      expect(final.status).toBe('Defaulted')
    } else {
      expect(final.status).toBe('Completed')
      expect(final.defaults).toBe(1)
    }
    if (VARIANT === 'reset') expect([final.onTime, final.late]).toEqual([2, 1])
    if (VARIANT === 'baseline') expect([final.onTime, final.late]).toEqual([0, 3])
  }, 120_000)

  it('writes results', () => {
    if (OUT) writeFileSync(OUT, JSON.stringify(results, null, 2))
  })
})
