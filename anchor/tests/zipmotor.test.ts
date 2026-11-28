import { generateKeyPairSigner, type Address, type KeyPairSigner } from '@solana/kit'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  fetchLease,
  fetchMaybeLease,
  fetchMaybeRiderRecord,
  fetchRiderRecord,
  findLeasePda,
  findRiderRecordPda,
  getAcceptLeaseInstructionAsync,
  getCancelOfferInstruction,
  getCloseLeaseInstruction,
  getCreateLeaseInstructionAsync,
  getDeclineOfferInstruction,
  getMarkDefaultInstruction,
  getPayInstallmentInstruction,
  getRiderRecordSize,
  getSetImmobilizedInstruction,
  LeaseStatus,
  MAX_TERM_SECS,
  parseInstallmentPaidEvent,
  parseLeaseClosedEvent,
  parseLeaseCompletedEvent,
  parseLeaseOfferedEvent,
  parseOfferCancelledEvent,
  parseOfferDeclinedEvent,
  ZIPMOTOR_ERROR__ALREADY_COMPLETED,
  ZIPMOTOR_ERROR__INVALID_TERMS,
  ZIPMOTOR_ERROR__NOT_ACTIVE,
  ZIPMOTOR_ERROR__NOT_CLOSABLE,
  ZIPMOTOR_ERROR__NOT_LOCKABLE,
  ZIPMOTOR_ERROR__NOT_OFFERED,
  ZIPMOTOR_ERROR__NOT_PAST_DUE,
  ZIPMOTOR_ERROR__TERMS_MISMATCH,
} from '../src'
import {
  allowMint,
  createAllowedMint,
  createAta,
  createMint,
  createMint2022,
  ensureConfig,
  errorCode,
  eventData,
  fund,
  registerFinancier,
  rpc,
  send,
  sh,
  sleep,
} from './harness'

// Anchor framework error codes.
const CONSTRAINT_HAS_ONE = 2001
const ACCOUNT_NOT_INITIALIZED = 3012
const CONSTRAINT_SEEDS = 2006

const PRICE = 3_000_000n
const INSTALLMENT = 1_000_000n
const PERIOD = 4n
const GRACE = 2n
const TERMS = { price: PRICE, installment: INSTALLMENT, periodSecs: PERIOD, graceSecs: GRACE }
const vin = () => crypto.getRandomValues(new Uint8Array(32))

describe('zipmotor', () => {
  let financier: KeyPairSigner
  let rival: KeyPairSigner
  let rider: KeyPairSigner
  let mint: Address
  let riderToken: Address
  let financierToken: Address
  let riderRecord: Address
  const vinA = vin()
  let leaseA: Address

  beforeAll(async () => {
    ;[financier, rival, rider] = await Promise.all([
      generateKeyPairSigner(),
      generateKeyPairSigner(),
      generateKeyPairSigner(),
    ])
    fund(financier, rival, rider)
    await ensureConfig()
    await registerFinancier(financier.address, rival.address)
    mint = await createAllowedMint()
    riderToken = createAta(mint, rider.address)
    financierToken = createAta(mint, financier.address)
    sh(`spl-token mint ${mint} 10 ${riderToken}`)
    ;[leaseA] = await findLeasePda({ vinHash: vinA })
    ;[riderRecord] = await findRiderRecordPda({ rider: rider.address })
  }, 180_000)

  const offer = async (vinHash: Uint8Array, to: Address = rider.address, by = financier, terms = TERMS) =>
    send(await getCreateLeaseInstructionAsync({ financier: by, rider: to, mint, vinHash, ...terms }), by)
  const accept = async (
    lease: Address,
    opts: { signer?: KeyPairSigner; mint?: Address; terms?: typeof TERMS } = {},
  ) => {
    const signer = opts.signer ?? rider
    return send(
      await getAcceptLeaseInstructionAsync({
        rider: signer,
        financier: financier.address,
        mint: opts.mint ?? mint,
        lease,
        ...(opts.terms ?? TERMS),
      }),
      signer,
    )
  }
  const pay = (lease: Address) =>
    send(
      getPayInstallmentInstruction({ payer: rider, lease, riderRecord, mint, payerToken: riderToken, financierToken }),
      rider,
    )
  const lock = (lease: Address, value: boolean, by = financier) =>
    send(getSetImmobilizedInstruction({ financier: by, lease, value }), by)

  it('offers a lease without writing anything for the rider', async () => {
    const sig = await offer(vinA)
    const l = await fetchLease(rpc, leaseA)
    expect(l.data).toMatchObject({
      status: LeaseStatus.Offered,
      financier: financier.address,
      rider: rider.address,
      paid: 0n,
      nextDueTs: 0n,
      immobilized: false,
    })
    expect((await fetchMaybeRiderRecord(rpc, riderRecord)).exists).toBe(false)
    const ev = parseLeaseOfferedEvent((await eventData(sig))[0])
    expect(ev).toMatchObject({ lease: leaseA, financier: financier.address, rider: rider.address, mint, price: PRICE })
  }, 60_000)

  it('rejects bad terms: self-lease and terms past the cap', async () => {
    expect(await errorCode(offer(vin(), financier.address))).toBe(ZIPMOTOR_ERROR__INVALID_TERMS)
    expect(await errorCode(offer(vin(), rider.address, financier, { ...TERMS, periodSecs: MAX_TERM_SECS + 1n }))).toBe(
      ZIPMOTOR_ERROR__INVALID_TERMS,
    )
    expect(await errorCode(offer(vin(), rider.address, financier, { ...TERMS, graceSecs: -1n }))).toBe(
      ZIPMOTOR_ERROR__INVALID_TERMS,
    )
  }, 60_000)

  it('rejects a second lease on the same bike (the one-lease lock)', async () => {
    await expect(offer(vinA, rider.address, rival)).rejects.toThrow()
  }, 60_000)

  it('cannot pay, default or lock an offer nobody accepted (no record exists yet)', async () => {
    expect(await errorCode(pay(leaseA))).toBe(ACCOUNT_NOT_INITIALIZED)
    expect(await errorCode(send(getMarkDefaultInstruction({ caller: rival, lease: leaseA, riderRecord }), rival))).toBe(
      ACCOUNT_NOT_INITIALIZED,
    )
    expect(await errorCode(lock(leaseA, true))).toBe(ZIPMOTOR_ERROR__NOT_LOCKABLE)
  }, 60_000)

  it('only the named rider can accept, and only on the offered terms and mint', async () => {
    expect(await errorCode(accept(leaseA, { signer: rival }))).toBe(CONSTRAINT_HAS_ONE)
    expect(await errorCode(accept(leaseA, { signer: financier }))).toBe(CONSTRAINT_HAS_ONE)
    expect(await errorCode(accept(leaseA, { mint: createMint() }))).toBe(CONSTRAINT_HAS_ONE)
    expect(await errorCode(accept(leaseA, { terms: { ...TERMS, price: PRICE - 1n } }))).toBe(
      ZIPMOTOR_ERROR__TERMS_MISMATCH,
    )
    expect(await errorCode(accept(leaseA, { terms: { ...TERMS, graceSecs: GRACE + 1n } }))).toBe(
      ZIPMOTOR_ERROR__TERMS_MISMATCH,
    )
    expect((await fetchLease(rpc, leaseA)).data.status).toBe(LeaseStatus.Offered)
  }, 60_000)

  it('the rider accepts: lease goes Active, record is created and paid for by the rider', async () => {
    const before = (await rpc.getBalance(rider.address).send()).value
    await accept(leaseA)
    const l = (await fetchLease(rpc, leaseA)).data
    const now = BigInt(Math.floor(Date.now() / 1000))
    expect(l.status).toBe(LeaseStatus.Active)
    expect(l.nextDueTs - now).toBeGreaterThanOrEqual(PERIOD - 3n)
    expect(l.nextDueTs - now).toBeLessThanOrEqual(PERIOD + 3n)
    const r = (await fetchRiderRecord(rpc, riderRecord)).data
    expect(r).toMatchObject({
      rider: rider.address,
      onTime: 0,
      late: 0,
      defaults: 0,
      leasesCompleted: 0,
      totalPaid: 0n,
    })
    const rent = await rpc.getMinimumBalanceForRentExemption(BigInt(getRiderRecordSize())).send()
    expect(before - (await rpc.getBalance(rider.address).send()).value).toBeGreaterThanOrEqual(rent)
  }, 60_000)

  it('records an on-time payment and emits InstallmentPaid with financier and mint', async () => {
    const due = (await fetchLease(rpc, leaseA)).data.nextDueTs
    const sig = await pay(leaseA)
    const [l, r] = await Promise.all([fetchLease(rpc, leaseA), fetchRiderRecord(rpc, riderRecord)])
    expect(l.data.paid).toBe(INSTALLMENT)
    expect(l.data.nextDueTs).toBe(due + PERIOD)
    expect(r.data.onTime).toBe(1)
    expect(parseInstallmentPaidEvent((await eventData(sig))[0])).toMatchObject({
      lease: leaseA,
      rider: rider.address,
      financier: financier.address,
      mint,
      amount: INSTALLMENT,
      onTime: true,
      paid: INSTALLMENT,
      nextDueTs: due + PERIOD,
    })
  }, 60_000)

  it('set_immobilized: financier only, true only once past due + grace, false always', async () => {
    expect(await errorCode(lock(leaseA, true, rival))).toBe(CONSTRAINT_HAS_ONE)
    expect(await errorCode(lock(leaseA, true))).toBe(ZIPMOTOR_ERROR__NOT_LOCKABLE)
    await lock(leaseA, false)
    expect((await fetchLease(rpc, leaseA)).data.immobilized).toBe(false)
    expect(await errorCode(send(getMarkDefaultInstruction({ caller: rival, lease: leaseA, riderRecord }), rival))).toBe(
      ZIPMOTOR_ERROR__NOT_PAST_DUE,
    )
  }, 60_000)

  it('rejects a double accept and cancelling an accepted lease', async () => {
    expect(await errorCode(accept(leaseA))).toBe(ZIPMOTOR_ERROR__NOT_OFFERED)
    expect(await errorCode(send(getCancelOfferInstruction({ financier, lease: leaseA }), financier))).toBe(
      ZIPMOTOR_ERROR__NOT_OFFERED,
    )
  }, 60_000)

  it('rejects pay, mark_default and lock on an Offered lease once the record exists', async () => {
    const vinC = vin()
    await offer(vinC)
    const [leaseC] = await findLeasePda({ vinHash: vinC })
    expect(await errorCode(pay(leaseC))).toBe(ZIPMOTOR_ERROR__NOT_ACTIVE)
    expect(await errorCode(send(getMarkDefaultInstruction({ caller: rival, lease: leaseC, riderRecord }), rival))).toBe(
      ZIPMOTOR_ERROR__NOT_ACTIVE,
    )
    expect(await errorCode(lock(leaseC, true))).toBe(ZIPMOTOR_ERROR__NOT_LOCKABLE)
    await send(getCancelOfferInstruction({ financier, lease: leaseC }), financier)
  }, 60_000)

  it('cancel_offer: only the financier, closes the account, refunds rent, frees the VIN', async () => {
    const vinD = vin()
    await offer(vinD)
    const [leaseD] = await findLeasePda({ vinHash: vinD })
    expect(await errorCode(send(getCancelOfferInstruction({ financier: rival, lease: leaseD }), rival))).toBe(
      CONSTRAINT_HAS_ONE,
    )
    const leaseRent = (await rpc.getBalance(leaseD).send()).value
    const before = (await rpc.getBalance(financier.address).send()).value
    const sig = await send(getCancelOfferInstruction({ financier, lease: leaseD }), financier)
    expect((await fetchMaybeLease(rpc, leaseD)).exists).toBe(false)
    expect((await rpc.getBalance(financier.address).send()).value - before).toBe(leaseRent - 5000n)
    expect(parseOfferCancelledEvent((await eventData(sig))[0])).toMatchObject({
      lease: leaseD,
      financier: financier.address,
      mint,
    })
    // the VIN is free again, even for another financier
    await offer(vinD, rider.address, rival)
    expect((await fetchLease(rpc, leaseD)).data.financier).toBe(rival.address)
  }, 60_000)

  it('past due: lock allowed while Active, then default once, then still lockable', async () => {
    const markDefault = getMarkDefaultInstruction({ caller: rival, lease: leaseA, riderRecord })
    await sleep(15_000)
    await lock(leaseA, true)
    expect((await fetchLease(rpc, leaseA)).data).toMatchObject({ status: LeaseStatus.Active, immobilized: true })
    await lock(leaseA, false)
    await send(markDefault, rival)
    expect(await errorCode(send(markDefault, rival))).toBe(ZIPMOTOR_ERROR__NOT_ACTIVE)
    await lock(leaseA, true)
    expect((await fetchLease(rpc, leaseA)).data).toMatchObject({ status: LeaseStatus.Defaulted, immobilized: true })
    expect((await fetchRiderRecord(rpc, riderRecord)).data.defaults).toBe(1)
  }, 60_000)

  it('a curing payment clears the lock and re-anchors the schedule; mark_default cannot re-fire', async () => {
    await pay(leaseA)
    const l = (await fetchLease(rpc, leaseA)).data
    expect(l).toMatchObject({ status: LeaseStatus.Active, immobilized: false })
    expect(await errorCode(send(getMarkDefaultInstruction({ caller: rival, lease: leaseA, riderRecord }), rival))).toBe(
      ZIPMOTOR_ERROR__NOT_PAST_DUE,
    )
    expect(await errorCode(lock(leaseA, true))).toBe(ZIPMOTOR_ERROR__NOT_LOCKABLE)
  }, 60_000)

  it('completes, emits LeaseCompleted, and then rejects payment and lock', async () => {
    const sig = await pay(leaseA)
    const [l, r] = await Promise.all([fetchLease(rpc, leaseA), fetchRiderRecord(rpc, riderRecord)])
    expect(l.data).toMatchObject({ status: LeaseStatus.Completed, paid: PRICE, immobilized: false })
    expect(r.data).toMatchObject({ leasesCompleted: 1, onTime: 2, late: 1, defaults: 1, totalPaid: PRICE })
    const events = await eventData(sig)
    expect(events).toHaveLength(2)
    expect(parseLeaseCompletedEvent(events[1])).toMatchObject({
      lease: leaseA,
      financier: financier.address,
      mint,
      paid: PRICE,
    })
    expect(await errorCode(pay(leaseA))).toBe(ZIPMOTOR_ERROR__ALREADY_COMPLETED)
    expect(await errorCode(lock(leaseA, true))).toBe(ZIPMOTOR_ERROR__NOT_LOCKABLE)
  }, 60_000)

  it('a stranger offered a lease gets no record and cannot be defaulted', async () => {
    const stranger = await generateKeyPairSigner()
    const vinS = vin()
    await offer(vinS, stranger.address)
    const [leaseS] = await findLeasePda({ vinHash: vinS })
    const [strangerRecord] = await findRiderRecordPda({ rider: stranger.address })
    expect(
      await errorCode(
        send(getMarkDefaultInstruction({ caller: rival, lease: leaseS, riderRecord: strangerRecord }), rival),
      ),
    ).toBe(ACCOUNT_NOT_INITIALIZED)
    // passing someone else's existing record does not work either: the PDA is derived from lease.rider
    expect(await errorCode(send(getMarkDefaultInstruction({ caller: rival, lease: leaseS, riderRecord }), rival))).toBe(
      CONSTRAINT_SEEDS,
    )
    expect((await fetchMaybeRiderRecord(rpc, strangerRecord)).exists).toBe(false)
  }, 60_000)

  it('close_lease: financier only, Active rejected, Completed closes and refunds rent', async () => {
    // an Active lease (fresh offer, accepted) cannot be closed, by anyone
    const vinE = vin()
    await offer(vinE)
    const [leaseE] = await findLeasePda({ vinHash: vinE })
    await accept(leaseE)
    expect(await errorCode(send(getCloseLeaseInstruction({ financier, lease: leaseE }), financier))).toBe(
      ZIPMOTOR_ERROR__NOT_CLOSABLE,
    )
    // decline after accept is rejected too
    expect(
      await errorCode(send(getDeclineOfferInstruction({ rider, financier: financier.address, lease: leaseE }), rider)),
    ).toBe(ZIPMOTOR_ERROR__NOT_OFFERED)

    expect(await errorCode(send(getCloseLeaseInstruction({ financier: rival, lease: leaseA }), rival))).toBe(
      CONSTRAINT_HAS_ONE,
    )
    const leaseRent = (await rpc.getBalance(leaseA).send()).value
    const before = (await rpc.getBalance(financier.address).send()).value
    const sig = await send(getCloseLeaseInstruction({ financier, lease: leaseA }), financier)
    expect((await fetchMaybeLease(rpc, leaseA)).exists).toBe(false)
    expect((await rpc.getBalance(financier.address).send()).value - before).toBe(leaseRent - 5000n)
    expect(parseLeaseClosedEvent((await eventData(sig))[0])).toMatchObject({
      lease: leaseA,
      financier: financier.address,
      mint,
      status: LeaseStatus.Completed,
      paid: PRICE,
    })
  }, 60_000)

  it('a closed lease fails cleanly for pay, mark_default and lock', async () => {
    expect(await errorCode(pay(leaseA))).toBe(ACCOUNT_NOT_INITIALIZED)
    expect(await errorCode(send(getMarkDefaultInstruction({ caller: rival, lease: leaseA, riderRecord }), rival))).toBe(
      ACCOUNT_NOT_INITIALIZED,
    )
    expect(await errorCode(lock(leaseA, false))).toBe(ACCOUNT_NOT_INITIALIZED)
    expect(await errorCode(send(getCloseLeaseInstruction({ financier, lease: leaseA }), financier))).toBe(
      ACCOUNT_NOT_INITIALIZED,
    )
  }, 60_000)

  it('re-offer on a closed VIN starts fresh and leaves the old rider record untouched', async () => {
    const recordBefore = (await fetchRiderRecord(rpc, riderRecord)).data
    await offer(vinA, rider.address, rival, { ...TERMS, price: PRICE * 2n })
    const l = (await fetchLease(rpc, leaseA)).data
    expect(l).toMatchObject({
      status: LeaseStatus.Offered,
      financier: rival.address,
      price: PRICE * 2n,
      paid: 0n,
      nextDueTs: 0n,
      immobilized: false,
    })
    expect((await fetchRiderRecord(rpc, riderRecord)).data).toEqual(recordBefore)
  }, 60_000)

  it('decline_offer: rider only, rent back to the financier, VIN freed', async () => {
    const vinF = vin()
    await offer(vinF)
    const [leaseF] = await findLeasePda({ vinHash: vinF })
    expect(
      await errorCode(
        send(getDeclineOfferInstruction({ rider: rival, financier: financier.address, lease: leaseF }), rival),
      ),
    ).toBe(CONSTRAINT_HAS_ONE)
    expect(
      await errorCode(
        send(getDeclineOfferInstruction({ rider: financier, financier: financier.address, lease: leaseF }), financier),
      ),
    ).toBe(CONSTRAINT_HAS_ONE)
    // rent cannot be redirected: financier must be lease.financier
    expect(
      await errorCode(send(getDeclineOfferInstruction({ rider, financier: rival.address, lease: leaseF }), rider)),
    ).toBe(CONSTRAINT_HAS_ONE)
    const leaseRent = (await rpc.getBalance(leaseF).send()).value
    const before = (await rpc.getBalance(financier.address).send()).value
    const sig = await send(getDeclineOfferInstruction({ rider, financier: financier.address, lease: leaseF }), rider)
    expect((await fetchMaybeLease(rpc, leaseF)).exists).toBe(false)
    expect((await rpc.getBalance(financier.address).send()).value - before).toBe(leaseRent)
    expect(parseOfferDeclinedEvent((await eventData(sig))[0])).toMatchObject({
      lease: leaseF,
      rider: rider.address,
      financier: financier.address,
    })
    expect(
      await errorCode(send(getDeclineOfferInstruction({ rider, financier: financier.address, lease: leaseF }), rider)),
    ).toBe(ACCOUNT_NOT_INITIALIZED)
    await offer(vinF)
  }, 60_000)

  it('cancel and re-offer the same VIN in one transaction gives a fresh account', async () => {
    const vinG = vin()
    await offer(vinG)
    const [leaseG] = await findLeasePda({ vinHash: vinG })
    await send(
      [
        getCancelOfferInstruction({ financier, lease: leaseG }),
        await getCreateLeaseInstructionAsync({
          financier,
          rider: rider.address,
          mint,
          vinHash: vinG,
          ...TERMS,
          price: 7n,
          installment: 7n,
        }),
      ],
      financier,
    )
    expect((await fetchLease(rpc, leaseG)).data).toMatchObject({ status: LeaseStatus.Offered, price: 7n, paid: 0n })
  }, 60_000)

  it('pre-funded lease and rider record PDAs do not block create or accept', async () => {
    const rider2 = await generateKeyPairSigner()
    fund(rider2)
    const vinH = vin()
    const [leaseH] = await findLeasePda({ vinHash: vinH })
    const [record2] = await findRiderRecordPda({ rider: rider2.address })
    for (const a of [leaseH, record2]) sh(`solana transfer ${a} 0.001 --allow-unfunded-recipient`)
    await offer(vinH, rider2.address)
    await send(
      await getAcceptLeaseInstructionAsync({
        rider: rider2,
        financier: financier.address,
        mint,
        lease: leaseH,
        ...TERMS,
      }),
      rider2,
    )
    expect((await fetchLease(rpc, leaseH)).data.status).toBe(LeaseStatus.Active)
    expect((await fetchRiderRecord(rpc, record2)).data.rider).toBe(rider2.address)
  }, 60_000)

  it('terms at MAX_TERM_SECS are accepted end to end (inclusive cap, no overflow)', async () => {
    const vinM = vin()
    const terms = { ...TERMS, periodSecs: MAX_TERM_SECS, graceSecs: MAX_TERM_SECS }
    await offer(vinM, rider.address, financier, terms)
    const [leaseM] = await findLeasePda({ vinHash: vinM })
    await accept(leaseM, { terms })
    await pay(leaseM)
    const l = (await fetchLease(rpc, leaseM)).data
    expect(l.status).toBe(LeaseStatus.Active)
    const now = BigInt(Math.floor(Date.now() / 1000))
    expect(l.nextDueTs - now).toBeGreaterThan(2n * MAX_TERM_SECS - 10n)
  }, 60_000)

  it('Token-2022: an allowlisted plain Token-2022 mint works for create', async () => {
    const m = await allowMint(createMint2022())
    await send(
      await getCreateLeaseInstructionAsync({ financier, rider: rider.address, mint: m, vinHash: vin(), ...TERMS }),
      financier,
    )
  }, 60_000)
})
