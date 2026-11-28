import { describe, expect, it } from 'vitest'
import { countDistinct, onTimeRate, summarizeRecord } from './credit-utils'

const rec = (onTime: number, late: number, defaults = 0, leasesCompleted = 0) => ({
  onTime,
  late,
  defaults,
  leasesCompleted,
})

describe('credit-utils', () => {
  it('computes the on-time rate only when there are payments', () => {
    expect(onTimeRate(rec(0, 0))).toBeNull()
    expect(onTimeRate(rec(3, 1))).toBe(75)
    expect(onTimeRate(rec(0, 2))).toBe(0)
    expect(onTimeRate(rec(4, 0))).toBe(100)
    expect(onTimeRate(rec(199, 1))).toBe(99)
    expect(onTimeRate(rec(4_294_967_295, 1))).toBe(99)
  })
  it('summarizes in plain language', () => {
    expect(summarizeRecord(null)).toBe('No repayment history yet')
    expect(summarizeRecord(rec(0, 0))).toBe('No payments recorded yet')
    expect(summarizeRecord(rec(3, 1))).toBe('3 of 4 payments on time')
    expect(summarizeRecord(rec(1, 0, 1, 1))).toBe('1 of 1 payment on time, 1 default, 1 lease paid off')
    expect(summarizeRecord(rec(0, 0, 2))).toBe('No payments recorded yet, 2 defaults')
  })
  it('counts distinct financiers', () => {
    expect(countDistinct([])).toBe(0)
    expect(countDistinct(['f1', 'f2', 'f1'])).toBe(2)
  })
})
