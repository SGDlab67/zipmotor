// Pure model of the lease rules in anchor/programs/zipmotor/src/transitions.rs.
// It simulates the rules only. It reads no chain state and sends no transactions.

// Simulated terms. period, grace and ttl are in simulated seconds.
export const TERMS = { price: 3, installment: 1, period: 10, grace: 5, ttl: 60 }

export const ERRORS = {
  NoLease: 'there is no lease account to act on',
  VinOccupied: 'a lease already exists for this VIN hash, so init fails',
  NotOffered: 'the lease is not in Offered',
  NotActive: 'the lease is not Active or Defaulted (or it is Repossessed)',
  AlreadyCompleted: 'the lease is already paid in full',
  NotPastDue: 'the lease is not Active and past due plus grace yet',
  NotLockable: 'lock needs Defaulted, or Active and past due plus grace',
  OfferNotExpired: 'the offer TTL has not passed yet',
  TitleNotClaimable: 'needs Completed with the title still in escrow',
  NotRepossessable: 'needs Defaulted, title in escrow, and now past due + grace + period',
  NotClosable: 'needs Completed or Repossessed, and the title already out of escrow',
}

export function initial() {
  return {
    now: 0,
    status: 'None', // None | Offered | Active | Defaulted | Completed | Repossessed | Closed
    paid: 0,
    nextDue: 0,
    offeredAt: 0,
    immobilized: false,
    title: null, // null | escrow | rider | financier | burned
    vinLocked: false,
    recordExists: false,
    record: { onTime: 0, late: 0, defaults: 0, leasesCompleted: 0, totalPaid: 0 },
    log: [],
  }
}

const hasLease = (s) => s.status !== 'None' && s.status !== 'Closed'
const pastDue = (s) => s.now > s.nextDue + TERMS.grace
const cureWindowPassed = (s) => s.now > s.nextDue + TERMS.grace + TERMS.period

const unwind = (s) => {
  s.status = 'Closed'
  s.title = 'burned'
  s.vinLocked = false
}

// Each rule mutates a draft and returns { err } or { note }. Checks come before writes.
const RULES = {
  create_lease: (s) => {
    if (s.vinLocked) return { err: 'VinOccupied' }
    Object.assign(s, {
      status: 'Offered',
      offeredAt: s.now,
      nextDue: 0,
      paid: 0,
      immobilized: false,
      title: 'escrow',
      vinLocked: true,
    })
    return { note: 'title token minted into the escrow vault, VIN locked' }
  },
  accept_lease: (s) => {
    if (s.status !== 'Offered') return { err: 'NotOffered' }
    s.status = 'Active'
    s.nextDue = s.now + TERMS.period
    s.recordExists = true
    return { note: `first installment due at t=${s.nextDue}s` }
  },
  cancel_offer: (s) => {
    if (s.status !== 'Offered') return { err: 'NotOffered' }
    unwind(s)
    return { note: 'title burned, rent refunded, VIN freed' }
  },
  decline_offer: (s) => RULES.cancel_offer(s),
  expire_offer: (s) => {
    if (s.status !== 'Offered') return { err: 'NotOffered' }
    if (!(s.now > s.offeredAt + TERMS.ttl)) return { err: 'OfferNotExpired' }
    unwind(s)
    return { note: 'title burned, rent refunded, VIN freed' }
  },
  pay_installment: (s) => {
    if (s.status === 'Completed') return { err: 'AlreadyCompleted' }
    if (s.status === 'Offered' || s.status === 'Repossessed') return { err: 'NotActive' }
    const onTime = s.status === 'Active' && !pastDue(s)
    const base = onTime ? s.nextDue : Math.max(s.now, s.nextDue)
    const amount = Math.min(TERMS.installment, TERMS.price - s.paid)
    s.nextDue = base + TERMS.period
    s.paid += amount
    s.record[onTime ? 'onTime' : 'late'] += 1
    s.record.totalPaid += amount
    s.immobilized = false
    if (s.paid === TERMS.price) {
      s.status = 'Completed'
      s.record.leasesCompleted += 1
    } else {
      s.status = 'Active'
    }
    return { note: `${amount} paid straight to the financier, ${onTime ? 'on time' : 'late (cures a default)'}` }
  },
  mark_default: (s) => {
    if (s.status !== 'Active') return { err: 'NotActive' }
    if (!pastDue(s)) return { err: 'NotPastDue' }
    s.status = 'Defaulted'
    s.record.defaults += 1
    return { note: 'defaults + 1' }
  },
  set_immobilized_on: (s) => {
    if (s.status === 'Repossessed') return { err: 'NotActive' }
    if (!(s.status === 'Defaulted' || (s.status === 'Active' && pastDue(s)))) return { err: 'NotLockable' }
    s.immobilized = true
    return { note: 'advisory flag set for an off-chain tracker' }
  },
  set_immobilized_off: (s) => {
    if (s.status === 'Repossessed') return { err: 'NotActive' }
    s.immobilized = false
    return { note: 'advisory flag cleared' }
  },
  claim_title: (s) => {
    if (!(s.status === 'Completed' && s.title === 'escrow')) return { err: 'TitleNotClaimable' }
    s.title = 'rider'
    return { note: 'title token moved to the rider' }
  },
  reclaim_title: (s) => {
    if (!(s.status === 'Defaulted' && s.title === 'escrow' && cureWindowPassed(s))) return { err: 'NotRepossessable' }
    s.status = 'Repossessed'
    s.title = 'financier'
    s.immobilized = false
    return { note: 'title token moved to the financier, flag cleared' }
  },
  close_lease: (s) => {
    const done = s.status === 'Completed' || s.status === 'Repossessed'
    if (!(done && s.title !== 'escrow')) return { err: 'NotClosable' }
    s.status = 'Closed'
    s.vinLocked = false
    return { note: 'lease rent refunded, VIN freed, rider record untouched' }
  },
}

// ix is the on-chain instruction name, signer is who must sign it.
export const ACTIONS = {
  create_lease: { ix: 'create_lease', signer: 'financier' },
  accept_lease: { ix: 'accept_lease', signer: 'rider' },
  decline_offer: { ix: 'decline_offer', signer: 'rider' },
  cancel_offer: { ix: 'cancel_offer', signer: 'financier' },
  expire_offer: { ix: 'expire_offer', signer: 'anyone' },
  pay_installment: { ix: 'pay_installment', signer: 'payer (anyone)' },
  mark_default: { ix: 'mark_default', signer: 'anyone' },
  set_immobilized_on: { ix: 'set_immobilized(true)', signer: 'financier' },
  set_immobilized_off: { ix: 'set_immobilized(false)', signer: 'financier' },
  claim_title: { ix: 'claim_title', signer: 'anyone' },
  reclaim_title: { ix: 'reclaim_title', signer: 'financier' },
  close_lease: { ix: 'close_lease', signer: 'financier' },
}

const entry = (s, text, ok, a) => ({ t: s.now, ok, signer: a.signer, ix: a.ix, text })

// Returns { ok, error?, state }. On failure the state only gains a "rejected" log line.
export function step(state, action) {
  const a = ACTIONS[action]
  const s = { ...state, record: { ...state.record } }
  const res = action !== 'create_lease' && !hasLease(s) ? { err: 'NoLease' } : RULES[action](s)
  if (res.err) {
    const text = `${res.err}: ${ERRORS[res.err]}`
    return { ok: false, error: res.err, state: { ...state, log: [...state.log, entry(state, text, false, a)] } }
  }
  s.log = [...state.log, entry(s, res.note, true, a)]
  return { ok: true, state: s }
}

export function can(state, action) {
  const r = step(state, action)
  return r.ok ? { ok: true } : { ok: false, error: r.error, reason: ERRORS[r.error] }
}

export function advance(state, secs) {
  const now = state.now + secs
  const log = [
    ...state.log,
    { t: now, ok: true, signer: 'clock', ix: `+${secs}s`, text: `simulated time is now t=${now}s` },
  ]
  return { ...state, now, log }
}

// Time thresholds that gate actions, for display. The action needs now > t.
export function deadlines(s) {
  if (s.status === 'Offered') return [{ label: 'expire_offer allowed after', t: s.offeredAt + TERMS.ttl }]
  if (s.status === 'Active')
    return [{ label: 'On time until, then mark_default and lock allowed after', t: s.nextDue + TERMS.grace }]
  if (s.status === 'Defaulted')
    return [
      { label: 'Rider can cure until, then reclaim_title allowed after', t: s.nextDue + TERMS.grace + TERMS.period },
    ]
  return []
}
