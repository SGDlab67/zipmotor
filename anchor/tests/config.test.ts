import { generateKeyPairSigner, type Address, type KeyPairSigner } from '@solana/kit'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  fetchConfig,
  fetchMaybeConfig,
  fetchMaybeLease,
  fetchMaybeRegisteredFinancier,
  fetchLease,
  findAllowedMintPda,
  findConfigPda,
  findLeasePda,
  findRegisteredFinancierPda,
  findRiderRecordPda,
  getAcceptLeaseInstructionAsync,
  getAllowMintInstructionAsync,
  getCreateLeaseInstructionAsync,
  getDisallowMintInstructionAsync,
  getExpireOfferInstructionAsync,
  getInitConfigInstructionAsync,
  getPayInstallmentInstruction,
  getRegisterFinancierInstructionAsync,
  getRevokeFinancierInstructionAsync,
  LeaseStatus,
  parseOfferExpiredEvent,
  ZIPMOTOR_ERROR__INVALID_TERMS,
  ZIPMOTOR_ERROR__NOT_OFFERED,
  ZIPMOTOR_ERROR__NOT_UPGRADE_AUTHORITY,
  ZIPMOTOR_ERROR__OFFER_NOT_EXPIRED,
  ZIPMOTOR_ERROR__UNSUPPORTED_MINT,
} from '../src'
import {
  admin,
  allowMint,
  balances,
  createAllowedMint,
  createAta,
  createMint,
  createMint2022,
  ensureConfig,
  errorCode,
  eventData,
  findTitleVault,
  fund,
  initConfigInstruction,
  programDataAddress,
  registerFinancier,
  rpc,
  send,
  sh,
  sleep,
  TEST_CONFIG,
} from './harness'

// Access control: config, financier registry, mint allowlist, offer expiry.
// npm run test:local runs this file first on a fresh ledger, so the config does not exist yet.
const CONSTRAINT_HAS_ONE = 2001
const ACCOUNT_NOT_INITIALIZED = 3012
const vin = () => crypto.getRandomValues(new Uint8Array(32))
const TERMS = { price: 3n, installment: 1n, periodSecs: 4n, graceSecs: 2n }
const [configPda] = await findConfigPda()
const freshLedger = !(await fetchMaybeConfig(rpc, configPda)).exists

describe('config and access control', () => {
  let financier: KeyPairSigner
  let stranger: KeyPairSigner
  let rider: KeyPairSigner
  let mint: Address

  beforeAll(async () => {
    ;[financier, stranger, rider] = await Promise.all([
      generateKeyPairSigner(),
      generateKeyPairSigner(),
      generateKeyPairSigner(),
    ])
    fund(financier, stranger, rider)
  }, 180_000)

  const offer = async (by: KeyPairSigner, m: Address, terms = TERMS, vinHash = vin()) =>
    send(
      await getCreateLeaseInstructionAsync({
        titleMint: await generateKeyPairSigner(),
        financier: by,
        rider: rider.address,
        mint: m,
        vinHash,
        ...terms,
      }),
      by,
    )

  it.skipIf(!freshLedger)(
    'config init by wrong signer rejected',
    async () => {
      expect(await errorCode(send(await initConfigInstruction(stranger), stranger))).toBe(
        ZIPMOTOR_ERROR__NOT_UPGRADE_AUTHORITY,
      )
      // a ProgramData account that is not this program's is rejected too
      const fake = await getInitConfigInstructionAsync({ admin, programData: configPda, ...TEST_CONFIG })
      expect(await errorCode(send(fake, admin))).toBeDefined()
      expect((await fetchMaybeConfig(rpc, configPda)).exists).toBe(false)
    },
    60_000,
  )

  it.skipIf(!freshLedger)(
    'init_config with out-of-bounds values fails and leaves nothing',
    async () => {
      for (const bad of [
        { ...TEST_CONFIG, minPeriodSecs: 0n },
        { ...TEST_CONFIG, minGraceSecs: -1n },
        { ...TEST_CONFIG, maxInstallments: 0 },
        { ...TEST_CONFIG, offerTtlSecs: 0n },
      ])
        expect(await errorCode(send(await initConfigInstruction(admin, bad), admin))).toBe(
          ZIPMOTOR_ERROR__INVALID_TERMS,
        )
      expect((await fetchMaybeConfig(rpc, configPda)).exists).toBe(false)
    },
    60_000,
  )

  it('init_config by the upgrade authority succeeds once; a second call is rejected', async () => {
    await ensureConfig()
    const c = (await fetchConfig(rpc, configPda)).data
    expect(c).toMatchObject({ admin: admin.address, ...TEST_CONFIG })
    await expect(send(await initConfigInstruction(admin), admin)).rejects.toThrow()
    await expect(send(await initConfigInstruction(stranger), stranger)).rejects.toThrow()
    expect((await fetchConfig(rpc, configPda)).data).toEqual(c)
    expect(await programDataAddress()).toBeDefined()
  }, 60_000)

  it('non-admin cannot register, revoke, allow or disallow', async () => {
    const m = createMint()
    expect(
      await errorCode(
        send(await getRegisterFinancierInstructionAsync({ admin: stranger, financier: stranger.address }), stranger),
      ),
    ).toBe(CONSTRAINT_HAS_ONE)
    expect(await errorCode(send(await getAllowMintInstructionAsync({ admin: stranger, mint: m }), stranger))).toBe(
      CONSTRAINT_HAS_ONE,
    )
    await registerFinancier(financier.address)
    await allowMint(m)
    expect(
      await errorCode(
        send(await getRevokeFinancierInstructionAsync({ admin: stranger, financier: financier.address }), stranger),
      ),
    ).toBe(CONSTRAINT_HAS_ONE)
    expect(await errorCode(send(await getDisallowMintInstructionAsync({ admin: stranger, mint: m }), stranger))).toBe(
      CONSTRAINT_HAS_ONE,
    )
    mint = m
  }, 60_000)

  it('unregistered financier rejected', async () => {
    expect(await errorCode(offer(stranger, mint))).toBe(ACCOUNT_NOT_INITIALIZED)
  }, 60_000)

  it('non-allowlisted mint rejected', async () => {
    expect(await errorCode(offer(financier, createMint()))).toBe(ACCOUNT_NOT_INITIALIZED)
    // disallowing stops new offers in that mint, rent goes back to the admin
    const m = await createAllowedMint()
    await offer(financier, m)
    const [pda] = await findAllowedMintPda({ mint: m })
    const rent = (await rpc.getBalance(pda).send()).value
    const before = (await rpc.getBalance(admin.address).send()).value
    await send(await getDisallowMintInstructionAsync({ admin, mint: m }), admin)
    expect((await rpc.getBalance(admin.address).send()).value - before).toBe(rent - 5000n)
    expect(await errorCode(offer(financier, m))).toBe(ACCOUNT_NOT_INITIALIZED)
  }, 60_000)

  it('each blocked Token-2022 extension is rejected at allow_mint; plain mints are allowed', async () => {
    const flags = [
      '--transfer-fee-basis-points 100 --transfer-fee-maximum-fee 1000',
      '--transfer-hook 11111111111111111111111111111111',
      '--enable-pause',
      '--enable-non-transferable',
      '--enable-permanent-delegate',
      '--enable-freeze --default-account-state frozen',
      '--enable-close',
    ]
    for (const f of flags) {
      const m = createMint2022(f)
      expect([f, await errorCode(send(await getAllowMintInstructionAsync({ admin, mint: m }), admin))]).toEqual([
        f,
        ZIPMOTOR_ERROR__UNSUPPORTED_MINT,
      ])
    }
    await allowMint(createMint2022())
    await allowMint(createMint2022('--enable-freeze')) // freeze authority alone is the admin's trust call
  }, 120_000)

  it('max_installments boundary: exact is accepted, +1 and the farming PoC are rejected', async () => {
    const max = BigInt(TEST_CONFIG.maxInstallments)
    await offer(financier, mint, { ...TERMS, price: max, installment: 1n })
    await offer(financier, mint, { ...TERMS, price: max * 2n, installment: 2n })
    expect(await errorCode(offer(financier, mint, { ...TERMS, price: max + 1n, installment: 1n }))).toBe(
      ZIPMOTOR_ERROR__INVALID_TERMS,
    )
    expect(await errorCode(offer(financier, mint, { ...TERMS, price: max * 2n + 1n, installment: 2n }))).toBe(
      ZIPMOTOR_ERROR__INVALID_TERMS,
    )
    // PoC regression: price 1000, installment 1 would record 1000 on-time payments
    expect(await errorCode(offer(financier, mint, { ...TERMS, price: 1000n, installment: 1n }))).toBe(
      ZIPMOTOR_ERROR__INVALID_TERMS,
    )
  }, 60_000)

  it('min_period / min_grace boundary', async () => {
    const { minPeriodSecs, minGraceSecs } = TEST_CONFIG
    await offer(financier, mint, { ...TERMS, periodSecs: minPeriodSecs, graceSecs: minGraceSecs })
    expect(await errorCode(offer(financier, mint, { ...TERMS, periodSecs: minPeriodSecs - 1n }))).toBe(
      ZIPMOTOR_ERROR__INVALID_TERMS,
    )
    expect(await errorCode(offer(financier, mint, { ...TERMS, graceSecs: minGraceSecs - 1n }))).toBe(
      ZIPMOTOR_ERROR__INVALID_TERMS,
    )
  }, 60_000)

  it('revoked financier rejected for new offers but old lease still payable', async () => {
    const f = await generateKeyPairSigner()
    fund(f)
    await registerFinancier(f.address)
    const riderToken = createAta(mint, rider.address)
    const fToken = createAta(mint, f.address)
    sh(`spl-token mint ${mint} 10 ${riderToken}`)
    const vinHash = vin()
    const [lease] = await findLeasePda({ vinHash })
    await offer(f, mint, TERMS, vinHash)
    await send(await getAcceptLeaseInstructionAsync({ rider, financier: f.address, mint, lease, ...TERMS }), rider)

    const [reg] = await findRegisteredFinancierPda({ financier: f.address })
    await send(await getRevokeFinancierInstructionAsync({ admin, financier: f.address }), admin)
    expect((await fetchMaybeRegisteredFinancier(rpc, reg)).exists).toBe(false)
    expect(await errorCode(offer(f, mint))).toBe(ACCOUNT_NOT_INITIALIZED)

    const [riderRecord] = await findRiderRecordPda({ rider: rider.address })
    await send(
      getPayInstallmentInstruction({
        payer: rider,
        lease,
        riderRecord,
        mint,
        payerToken: riderToken,
        financierToken: fToken,
      }),
      rider,
    )
    expect((await fetchLease(rpc, lease)).data).toMatchObject({ status: LeaseStatus.Active, paid: 1n })
  }, 60_000)

  it('expire_offer: rejected before ttl, then permissionless, rent to financier, VIN reusable', async () => {
    const vinHash = vin()
    const [lease] = await findLeasePda({ vinHash })
    await offer(financier, mint, TERMS, vinHash)
    const titleMint = (await fetchLease(rpc, lease)).data.titleMint
    const expire = async (f = financier.address) =>
      send(await getExpireOfferInstructionAsync({ caller: stranger, financier: f, lease, titleMint }), stranger)
    expect(await errorCode(expire())).toBe(ZIPMOTOR_ERROR__OFFER_NOT_EXPIRED)
    await sleep(Number(TEST_CONFIG.offerTtlSecs) * 1000 + 2500)
    expect(await errorCode(expire(stranger.address))).toBe(CONSTRAINT_HAS_ONE) // rent cannot be redirected
    const [vault] = await findTitleVault(lease, titleMint)
    const rent = await balances(lease, titleMint, vault)
    const before = await balances(financier.address)
    const sig = await expire()
    expect((await fetchMaybeLease(rpc, lease)).exists).toBe(false)
    // lease, title vault and title mint all closed; every lamport goes to the financier
    expect(await balances(lease, titleMint, vault)).toBe(0n)
    expect((await balances(financier.address)) - before).toBe(rent)
    expect(parseOfferExpiredEvent((await eventData(sig))[0])).toMatchObject({
      lease,
      financier: financier.address,
      caller: stranger.address,
    })
    await offer(financier, mint, TERMS, vinHash)
    expect((await fetchLease(rpc, lease)).data.status).toBe(LeaseStatus.Offered)
  }, 60_000)

  it('expire_offer never closes an accepted lease', async () => {
    const vinHash = vin()
    const [lease] = await findLeasePda({ vinHash })
    await offer(financier, mint, TERMS, vinHash)
    await send(
      await getAcceptLeaseInstructionAsync({ rider, financier: financier.address, mint, lease, ...TERMS }),
      rider,
    )
    await sleep(Number(TEST_CONFIG.offerTtlSecs) * 1000 + 2500)
    expect(
      await errorCode(
        send(
          await getExpireOfferInstructionAsync({
            caller: stranger,
            financier: financier.address,
            lease,
            titleMint: (await fetchLease(rpc, lease)).data.titleMint,
          }),
          stranger,
        ),
      ),
    ).toBe(ZIPMOTOR_ERROR__NOT_OFFERED)
  }, 60_000)
})
