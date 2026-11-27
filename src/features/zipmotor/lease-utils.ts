// Pure helpers, no React Native imports so they can be unit tested in node.

export function parseUnits(value: string, decimals: number): bigint {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim())
  if (!match) throw new Error(`Invalid amount: "${value}"`)
  const [, whole, frac = ''] = match
  if (frac.length > decimals) throw new Error(`At most ${decimals} decimals`)
  return BigInt(whole + frac.padEnd(decimals, '0'))
}

export function formatUnits(value: bigint, decimals: number): string {
  const s = value.toString().padStart(decimals + 1, '0')
  const whole = s.slice(0, s.length - decimals)
  const frac = s.slice(s.length - decimals).replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : whole
}

// The program's mark_default rule: strictly after next_due_ts + grace_secs.
export function isPastGrace(nowSecs: number, nextDueTs: bigint, graceSecs: bigint): boolean {
  return BigInt(nowSecs) > nextDueTs + graceSecs
}

export function formatCountdown(secs: number): string {
  const abs = Math.abs(secs)
  const d = Math.floor(abs / 86400)
  const h = Math.floor((abs % 86400) / 3600)
  const m = Math.floor((abs % 3600) / 60)
  const s = abs % 60
  const text = d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : m ? `${m}m ${s}s` : `${s}s`
  return secs < 0 ? `${text} overdue` : `in ${text}`
}
