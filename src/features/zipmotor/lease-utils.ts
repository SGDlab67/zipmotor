// Pure helpers, no React Native imports so they can be unit tested in node.
// Relative import instead of @project/anchor: vitest runs without a config and does not read tsconfig paths.
import { LeaseStatus, MAX_TERM_SECS, type Config, type Lease } from '../../../anchor/src'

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

// The program's past-due rule: strictly after next_due_ts + grace_secs.
export function isPastGrace(nowSecs: number, nextDueTs: bigint, graceSecs: bigint): boolean {
  return BigInt(nowSecs) > nextDueTs + graceSecs
}

type Schedule = Pick<Lease, 'status' | 'nextDueTs' | 'graceSecs'>

// transitions::apply_default: Active and past due + grace.
export function canMarkDefault(lease: Schedule, nowSecs: number): boolean {
  return lease.status === LeaseStatus.Active && isPastGrace(nowSecs, lease.nextDueTs, lease.graceSecs)
}

// transitions::set_immobilized(true): Defaulted, or Active and past due + grace. Release is always allowed.
export function canSetImmobilized(lease: Schedule, nowSecs: number): boolean {
  return lease.status === LeaseStatus.Defaulted || canMarkDefault(lease, nowSecs)
}

type Titled = Pick<Lease, 'status' | 'titleInEscrow'>

// transitions::check_close: Completed or Repossessed with the title out of escrow. Defaulted must be
// repossessed (reclaim_title) first; Active and Offered never.
export function canCloseLease(lease: Titled): boolean {
  return (lease.status === LeaseStatus.Completed || lease.status === LeaseStatus.Repossessed) && !lease.titleInEscrow
}

// transitions::claim_title: Completed with the title still in escrow.
export function canClaimTitle(lease: Titled): boolean {
  return lease.status === LeaseStatus.Completed && lease.titleInEscrow
}

// transitions::repossess: Defaulted, title in escrow, and past the cure window (due + grace + one
// more period). The lock signal is ignored (the program clears it). BigInt cannot overflow, so the
// program's saturating add only differs for a clock past i64::MAX.
export function canReclaimTitle(lease: Titled & Schedule & Pick<Lease, 'periodSecs'>, nowSecs: number): boolean {
  return (
    lease.status === LeaseStatus.Defaulted &&
    lease.titleInEscrow &&
    BigInt(nowSecs) > lease.nextDueTs + lease.graceSecs + lease.periodSecs
  )
}

// Where the title token is, from the lease alone.
export function titleState(lease: Titled): string {
  if (lease.titleInEscrow) return 'In escrow with this lease'
  if (lease.status === LeaseStatus.Completed) return 'Held by the rider'
  if (lease.status === LeaseStatus.Repossessed) return 'Returned to the lender'
  return 'Not in escrow'
}

// transitions::check_expire: an Offered lease anyone may close once now > offered_at + ttl.
export function canExpireOffer(lease: Pick<Lease, 'status' | 'offeredAt'>, offerTtlSecs: bigint, nowSecs: number) {
  return lease.status === LeaseStatus.Offered && BigInt(nowSecs) > lease.offeredAt + offerTtlSecs
}

// transitions::check_terms, one specific message per rule, or null when create_lease would accept them.
export function checkTerms(
  config: Pick<Config, 'minPeriodSecs' | 'minGraceSecs' | 'maxInstallments'>,
  price: bigint,
  installment: bigint,
  periodSecs: bigint,
  graceSecs: bigint,
): string | null {
  const range = (min: bigint) => `${formatDuration(Number(min))} to ${formatDuration(Number(MAX_TERM_SECS))}`
  if (price <= 0n) return 'Price must be above 0.'
  if (installment <= 0n) return 'Installment must be above 0.'
  if (installment > price) return 'Installment cannot be more than the price.'
  const count = installmentCount(price, installment)
  if (count > BigInt(config.maxInstallments))
    return `These terms need ${count} payments; at most ${config.maxInstallments} are allowed. Raise the installment.`
  if (periodSecs < config.minPeriodSecs || periodSecs > MAX_TERM_SECS)
    return `Period must be ${range(config.minPeriodSecs)} (${config.minPeriodSecs}s minimum).`
  if (graceSecs < config.minGraceSecs || graceSecs > MAX_TERM_SECS)
    return `Grace must be ${range(config.minGraceSecs)} (${config.minGraceSecs}s minimum).`
  return null
}

// Why pay_installment would fail on token accounts, naming the missing one and who must act.
export function paymentAccountsProblem(p: {
  payerAccount: boolean
  financierAccount: boolean
  payerBalance: bigint
  amount: bigint
}): string | null {
  if (!p.payerAccount)
    return 'Your wallet has no token account for this mint, so it holds none of the token. Receive the token first.'
  if (!p.financierAccount)
    return 'The lender has no token account for this mint. The lender must create it before payments can land.'
  if (p.payerBalance < p.amount) return 'Your token balance is below this installment.'
  return null
}

// Payments needed to reach the price; the last one may be smaller.
export function installmentCount(price: bigint, installment: bigint): bigint {
  return installment > 0n ? (price + installment - 1n) / installment : 0n
}

export function formatDuration(secs: number): string {
  const abs = Math.abs(secs)
  const d = Math.floor(abs / 86400)
  const h = Math.floor((abs % 86400) / 3600)
  const m = Math.floor((abs % 3600) / 60)
  const s = abs % 60
  if (d) return h ? `${d}d ${h}h` : `${d}d`
  if (h) return m ? `${h}h ${m}m` : `${h}h`
  if (m) return s ? `${m}m ${s}s` : `${m}m`
  return `${s}s`
}

export function formatCountdown(secs: number): string {
  const text = formatDuration(secs)
  return secs < 0 ? `${text} overdue` : `in ${text}`
}
