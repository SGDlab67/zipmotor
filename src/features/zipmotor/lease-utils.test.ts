import { describe, expect, it } from 'vitest'
import { LeaseStatus } from '../../../anchor/src'
import {
  canExpireOffer,
  checkTerms,
  paymentAccountsProblem,
  canCloseLease,
  canMarkDefault,
  canSetImmobilized,
  formatCountdown,
  formatDuration,
  formatUnits,
  installmentCount,
  isPastGrace,
  parseUnits,
} from './lease-utils'

// due 10, grace 5: on time through 15, past due from 16 (mirrors transitions.rs lock_rules)
const at = (status: LeaseStatus) => ({ status, nextDueTs: 10n, graceSecs: 5n })

describe('lease-utils', () => {
  it('parses and formats token amounts', () => {
    expect(parseUnits('3', 6)).toBe(3_000_000n)
    expect(parseUnits('1.5', 6)).toBe(1_500_000n)
    expect(() => parseUnits('1.1234567', 6)).toThrow()
    expect(() => parseUnits('abc', 6)).toThrow()
    expect(formatUnits(1_500_000n, 6)).toBe('1.5')
    expect(formatUnits(3_000_000n, 6)).toBe('3')
    expect(formatUnits(5n, 6)).toBe('0.000005')
    expect(formatUnits(7n, 0)).toBe('7')
  })
  it('matches the on-chain grace rule', () => {
    expect(isPastGrace(110, 100n, 10n)).toBe(false)
    expect(isPastGrace(111, 100n, 10n)).toBe(true)
  })
  it('mirrors apply_default', () => {
    expect(canMarkDefault(at(LeaseStatus.Active), 15)).toBe(false)
    expect(canMarkDefault(at(LeaseStatus.Active), 16)).toBe(true)
    for (const s of [LeaseStatus.Offered, LeaseStatus.Defaulted, LeaseStatus.Completed])
      expect(canMarkDefault(at(s), 1_000)).toBe(false)
  })
  it('mirrors set_immobilized(true)', () => {
    expect(canSetImmobilized(at(LeaseStatus.Active), 15)).toBe(false)
    expect(canSetImmobilized(at(LeaseStatus.Active), 16)).toBe(true)
    // defaulted is lockable even if the clock reads earlier
    expect(canSetImmobilized(at(LeaseStatus.Defaulted), 0)).toBe(true)
    // an offer has next_due_ts 0, so it is "past due" by the clock but still not lockable
    expect(canSetImmobilized({ status: LeaseStatus.Offered, nextDueTs: 0n, graceSecs: 0n }, 1_000)).toBe(false)
    expect(canSetImmobilized(at(LeaseStatus.Completed), 1_000)).toBe(false)
  })
  it('mirrors check_close', () => {
    // due 10, grace 5, period 10: cure window ends at 25 (mirrors transitions.rs close_rules)
    const l = (status: LeaseStatus, immobilized = false) => ({ ...at(status), periodSecs: 10n, immobilized })
    expect(canCloseLease(l(LeaseStatus.Completed), 0)).toBe(true)
    expect(canCloseLease(l(LeaseStatus.Defaulted), 25)).toBe(false)
    expect(canCloseLease(l(LeaseStatus.Defaulted), 26)).toBe(true)
    expect(canCloseLease(l(LeaseStatus.Defaulted, true), 26)).toBe(false)
    expect(canCloseLease(l(LeaseStatus.Defaulted, true), 1_000_000)).toBe(false)
    expect(canCloseLease(l(LeaseStatus.Active), 1_000_000)).toBe(false)
    expect(canCloseLease({ ...l(LeaseStatus.Offered), nextDueTs: 0n }, 1_000_000)).toBe(false)
  })
  it('counts installments', () => {
    expect(installmentCount(30n, 10n)).toBe(3n)
    expect(installmentCount(31n, 10n)).toBe(4n)
    expect(installmentCount(5n, 10n)).toBe(1n)
  })
  it('formats durations and countdowns', () => {
    expect(formatDuration(604800)).toBe('7d')
    expect(formatDuration(86400 + 3600)).toBe('1d 1h')
    expect(formatDuration(5400)).toBe('1h 30m')
    expect(formatDuration(0)).toBe('0s')
    expect(formatCountdown(45)).toBe('in 45s')
    expect(formatCountdown(-3700)).toBe('1h 1m overdue')
  })
  it('mirrors check_expire', () => {
    const offer = { status: LeaseStatus.Offered, offeredAt: 100n }
    expect(canExpireOffer(offer, 50n, 150)).toBe(false)
    expect(canExpireOffer(offer, 50n, 151)).toBe(true)
    expect(canExpireOffer({ ...offer, status: LeaseStatus.Active }, 50n, 1_000_000)).toBe(false)
    expect(canExpireOffer({ ...offer, status: LeaseStatus.Defaulted }, 0n, 1_000_000)).toBe(false)
  })
  it('mirrors check_terms with a message per rule', () => {
    const config = { minPeriodSecs: 86400n, minGraceSecs: 3600n, maxInstallments: 3 }
    const ok = [30n, 10n, 86400n, 3600n] as const
    expect(checkTerms(config, ...ok)).toBeNull()
    expect(checkTerms(config, 0n, 10n, 86400n, 3600n)).toMatch(/Price/)
    expect(checkTerms(config, 30n, 0n, 86400n, 3600n)).toMatch(/Installment must/)
    expect(checkTerms(config, 30n, 31n, 86400n, 3600n)).toMatch(/more than the price/)
    // ceil(31 / 10) = 4 > 3, ceil(30 / 10) = 3 is the boundary
    expect(checkTerms(config, 31n, 10n, 86400n, 3600n)).toMatch(/need 4 payments; at most 3/)
    expect(checkTerms(config, 30n, 10n, 86399n, 3600n)).toMatch(/Period must be 1d to 3660d/)
    expect(checkTerms(config, 30n, 10n, 316224001n, 3600n)).toMatch(/Period/)
    expect(checkTerms(config, 30n, 10n, 316224000n, 316224000n)).toBeNull()
    expect(checkTerms(config, 30n, 10n, 86400n, 3599n)).toMatch(/Grace must be 1h to 3660d/)
    expect(checkTerms({ ...config, minGraceSecs: 0n }, 30n, 10n, 86400n, 0n)).toBeNull()
  })
  it('names the missing token account', () => {
    const base = { payerAccount: true, financierAccount: true, payerBalance: 10n, amount: 10n }
    expect(paymentAccountsProblem(base)).toBeNull()
    expect(paymentAccountsProblem({ ...base, payerAccount: false, financierAccount: false })).toMatch(/Your wallet/)
    expect(paymentAccountsProblem({ ...base, financierAccount: false })).toMatch(/lender must create/)
    expect(paymentAccountsProblem({ ...base, payerBalance: 9n })).toMatch(/balance/)
  })
})
