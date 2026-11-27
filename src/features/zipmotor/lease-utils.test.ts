import { describe, expect, it } from 'vitest'
import { formatCountdown, formatUnits, isPastGrace, parseUnits } from './lease-utils'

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
  it('formats countdowns', () => {
    expect(formatCountdown(45)).toBe('in 45s')
    expect(formatCountdown(-3700)).toBe('1h 1m overdue')
  })
})
