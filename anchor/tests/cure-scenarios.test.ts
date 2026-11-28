import { generateKeyPairSigner, type Address, type KeyPairSigner } from '@solana/kit'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  fetchLease,
  fetchRiderRecord,
  findLeasePda,
  findRiderRecordPda,
  getAcceptLeaseInstructionAsync,
  getCloseLeaseInstruction,
  getReclaimTitleInstructionAsync,
  getCreateLeaseInstructionAsync,
  getMarkDefaultInstruction,
  getPayInstallmentInstruction,
  getSetImmobilizedInstruction,
  LeaseStatus,
  parseTitleReclaimedEvent,
  ZIPMOTOR_ERROR__NOT_ACTIVE,
  ZIPMOTOR_ERROR__NOT_CLOSABLE,
  ZIPMOTOR_ERROR__NOT_LOCKABLE,
  ZIPMOTOR_ERROR__NOT_OFFERED,
  ZIPMOTOR_ERROR__NOT_PAST_DUE,
  ZIPMOTOR_ERROR__NOT_REPOSSESSABLE,
} from '../src'
import {
  createAllowedMint,
  createAta,
  ensureConfig,
  errorCode,
  eventData,
  findTitleVault,
  fund,
  registerFinancier,
  rpc,
  send,
  sh,
  sleep,
  tokenAccount,
} from './harness'

// How the program treats a rider who defaults and then pays again. A late payment re-anchors
// the due date to now, so one lapse is counted once and the rider can still finish the lease.
const PRICE = 3_000_000n
const INSTALLMENT = 1_000_000n
const PERIOD = 4n
const GRACE = 2n

describe('cure scenarios', () => {
  let financier: KeyPairSigner
  let caller: KeyPairSigner
  let mint: Address
  let financierToken: Address

  beforeAll(async () => {
    ;[financier, caller] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()])
    fund(financier, caller)
    await ensureConfig()
    await registerFinancier(financier.address)
    mint = await createAllowedMint()
    financierToken = createAta(mint, financier.address)
  }, 180_000)

  // Offers and accepts a lease, lets it lapse well past due + grace, has a third party mark it
  // defaulted and the financier raise the lock signal.
  async function lapsedLease(waitMs: number, periodSecs = PERIOD, graceSecs = GRACE) {
    const rider = await generateKeyPairSigner()
    fund(rider)
    const riderToken = createAta(mint, rider.address)
    sh(`spl-token mint ${mint} 10 ${riderToken}`)
    const vinHash = crypto.getRandomValues(new Uint8Array(32))
    const [lease] = await findLeasePda({ vinHash })
    const [riderRecord] = await findRiderRecordPda({ rider: rider.address })
    const terms = { price: PRICE, installment: INSTALLMENT, periodSecs, graceSecs }
    await send(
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
    await send(
      await getAcceptLeaseInstructionAsync({ rider, financier: financier.address, mint, lease, ...terms }),
      rider,
    )
    await sleep(waitMs)
    const markDefault = () => send(getMarkDefaultInstruction({ caller, lease, riderRecord }), caller)
    await markDefault()
    await send(getSetImmobilizedInstruction({ financier, lease, value: true }), financier)
    const pay = () =>
      send(
        getPayInstallmentInstruction({
          payer: rider,
          lease,
          riderRecord,
          mint,
          payerToken: riderToken,
          financierToken,
        }),
        rider,
      )
    const snap = async () => {
      const [l, r] = await Promise.all([fetchLease(rpc, lease), fetchRiderRecord(rpc, riderRecord)])
      return {
        status: LeaseStatus[l.data.status],
        immobilized: l.data.immobilized,
        paid: Number(l.data.paid),
        onTime: r.data.onTime,
        late: r.data.late,
        defaults: r.data.defaults,
        completed: r.data.leasesCompleted,
      }
    }
    const lock = () => send(getSetImmobilizedInstruction({ financier, lease, value: true }), financier)
    const unlock = () => send(getSetImmobilizedInstruction({ financier, lease, value: false }), financier)
    const close = () => send(getCloseLeaseInstruction({ financier, lease }), financier)
    const titleMint = (await fetchLease(rpc, lease)).data.titleMint
    const reclaim = async (by = financier) =>
      send(await getReclaimTitleInstructionAsync({ financier: by, lease, titleMint }), by)
    const accept = async () =>
      send(await getAcceptLeaseInstructionAsync({ rider, financier: financier.address, mint, lease, ...terms }), rider)
    return { markDefault, pay, snap, lock, unlock, close, reclaim, accept, riderRecord, lease, titleMint }
  }

  // S1: a rider 3+ periods behind defaults, pays once, then anyone calls mark_default again.
  it('S1 repeat-default: one lapse records one default, and the cure clears the lock', async () => {
    const t = await lapsedLease(16_000)
    expect(await t.snap()).toMatchObject({ status: 'Defaulted', immobilized: true, defaults: 1 })
    await t.pay()
    expect(await t.snap()).toMatchObject({ status: 'Active', immobilized: false, late: 1, defaults: 1 })
    expect(await errorCode(t.markDefault())).toBe(ZIPMOTOR_ERROR__NOT_PAST_DUE)
    expect(await errorCode(t.lock())).toBe(ZIPMOTOR_ERROR__NOT_LOCKABLE)
    expect((await t.snap()).defaults).toBe(1)
  }, 120_000)

  // S2: after defaulting, the rider pays off the whole lease right away.
  it('S2 recovery: a defaulted rider can still finish the lease', async () => {
    const t = await lapsedLease(16_000)
    for (let i = 0; i < 3; i++) await t.pay()
    expect(await t.snap()).toEqual({
      status: 'Completed',
      immobilized: false,
      paid: Number(PRICE),
      onTime: 2,
      late: 1,
      defaults: 1,
      completed: 1,
    })
  }, 120_000)

  // S3: repossession. Needs a full period past due + grace, so the rider keeps a cure window.
  // The lock may stay engaged; reclaim clears it. Then the title goes back to the financier and only close remains.
  it('S3 repossess: reclaim_title only by the financier, after the cure window, while locked', async () => {
    // period 10s, grace 0: due at accept + 10, cure window ends at accept + 20. Reclaim at ~ +14.
    const early = await lapsedLease(12_000, 10n, 0n)
    expect(await errorCode(early.reclaim())).toBe(ZIPMOTOR_ERROR__NOT_REPOSSESSABLE)

    const t = await lapsedLease(16_000)
    expect((await t.snap()).immobilized).toBe(true)
    expect(await errorCode(t.close())).toBe(ZIPMOTOR_ERROR__NOT_CLOSABLE) // title still in escrow
    expect(await errorCode(t.reclaim(caller))).toBe(2001) // ConstraintHasOne: not the financier

    const [vault] = await findTitleVault(t.lease, t.titleMint)
    const [financierTitle] = await findTitleVault(financier.address, t.titleMint)
    const before = await t.snap()
    const sig = await t.reclaim()
    expect(await tokenAccount(financierTitle)).toEqual({ owner: financier.address, mint: t.titleMint, amount: 1n })
    expect(await tokenAccount(vault)).toBeNull()
    expect((await fetchLease(rpc, t.lease)).data).toMatchObject({
      status: LeaseStatus.Repossessed,
      titleInEscrow: false,
      immobilized: false, // reclaimed while locked: the lock is cleared
    })
    expect(parseTitleReclaimedEvent((await eventData(sig))[0])).toMatchObject({
      lease: t.lease,
      financier: financier.address,
      titleMint: t.titleMint,
    })

    // Repossessed accepts nothing but close
    expect(await errorCode(t.pay())).toBe(ZIPMOTOR_ERROR__NOT_ACTIVE)
    expect(await errorCode(t.markDefault())).toBe(ZIPMOTOR_ERROR__NOT_ACTIVE)
    expect(await errorCode(t.lock())).toBe(ZIPMOTOR_ERROR__NOT_ACTIVE)
    expect(await errorCode(t.unlock())).toBe(ZIPMOTOR_ERROR__NOT_ACTIVE)
    expect(await errorCode(t.accept())).toBe(ZIPMOTOR_ERROR__NOT_OFFERED)
    expect(await errorCode(t.reclaim())).toBe(3012) // vault gone
    const r = await fetchRiderRecord(rpc, t.riderRecord)
    expect([r.data.defaults, r.data.late, r.data.onTime]).toEqual([before.defaults, before.late, before.onTime])
    expect(r.data.defaults).toBe(1)

    await t.close()
    expect((await tokenAccount(financierTitle))?.amount).toBe(1n)
  }, 120_000)
})
