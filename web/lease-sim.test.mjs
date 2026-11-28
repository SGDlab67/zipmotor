// Run: node web/lease-sim.test.mjs
import assert from 'node:assert/strict'
import { initial, step, advance, can, TERMS } from './lease-sim.js'
import { base58, decodeConfig, fromBase64 } from './chain.js'

const run = (s, ...actions) => {
  for (const a of actions) {
    const r = step(s, a)
    assert.ok(r.ok, `${a} should be allowed at t=${s.now}, got ${r.error}`)
    s = r.state
  }
  return s
}
const fails = (s, action, code) => {
  const r = step(s, action)
  assert.equal(r.ok, false, `${action} should fail at t=${s.now}`)
  assert.equal(r.error, code)
}
const active = () => run(initial(), 'create_lease', 'accept_lease') // due t=10, on time to 15, cure window to 25
const pays = TERMS.price / TERMS.installment

// pay to completion, then claim moves the title to the rider, then close frees the VIN
{
  let s = active()
  for (let i = 0; i < pays; i++) s = run(s, 'pay_installment')
  assert.equal(s.status, 'Completed')
  assert.deepEqual(s.record, { onTime: pays, late: 0, defaults: 0, leasesCompleted: 1, totalPaid: TERMS.price })
  fails(s, 'pay_installment', 'AlreadyCompleted')
  s = run(s, 'claim_title')
  assert.equal(s.title, 'rider')
  fails(s, 'claim_title', 'TitleNotClaimable')
  s = run(s, 'close_lease')
  assert.deepEqual([s.status, s.vinLocked, s.title], ['Closed', false, 'rider'])
  assert.equal(s.record.leasesCompleted, 1, 'close leaves the rider record alone')
}

// default, lock, then a late payment cures: Active again, lock cleared, schedule re-anchored
{
  let s = active()
  s = advance(s, 15)
  fails(s, 'mark_default', 'NotPastDue') // inside grace
  fails(s, 'set_immobilized_on', 'NotLockable')
  s = advance(s, 1)
  s = run(s, 'mark_default', 'set_immobilized_on')
  assert.deepEqual([s.status, s.record.defaults, s.immobilized], ['Defaulted', 1, true])
  fails(s, 'mark_default', 'NotActive') // once per lapse
  s = run(s, 'pay_installment')
  assert.deepEqual([s.status, s.record.late, s.immobilized, s.nextDue], ['Active', 1, false, 16 + TERMS.period])
  assert.equal(s.record.defaults, 1, 'the default stays in the record')
}

// reclaim only after due + grace + period on a Defaulted lease; then only close remains
{
  let s = advance(active(), 16)
  fails(s, 'reclaim_title', 'NotRepossessable') // Active, even though past due
  s = run(s, 'mark_default')
  s = advance(s, 9) // t=25 is the last instant of the cure window
  fails(s, 'reclaim_title', 'NotRepossessable')
  s = advance(s, 1)
  s = run(s, 'set_immobilized_on', 'reclaim_title')
  assert.deepEqual([s.status, s.title, s.immobilized], ['Repossessed', 'financier', false])
  fails(s, 'pay_installment', 'NotActive')
  fails(s, 'set_immobilized_off', 'NotActive')
  s = run(s, 'close_lease')
  assert.equal(s.vinLocked, false)
}

// close only after the title left escrow
{
  let s = active()
  fails(s, 'close_lease', 'NotClosable') // Active
  for (let i = 0; i < pays; i++) s = run(s, 'pay_installment')
  fails(s, 'close_lease', 'NotClosable') // Completed, title still in escrow
  assert.equal(can(run(s, 'claim_title'), 'close_lease').ok, true)
}

// cancel, decline and expire burn the title and free the VIN; an accepted lease cannot unwind
{
  for (const a of ['cancel_offer', 'decline_offer']) {
    const s = run(initial(), 'create_lease', a)
    assert.deepEqual([s.status, s.title, s.vinLocked], ['Closed', 'burned', false])
  }
  let s = run(initial(), 'create_lease')
  fails(s, 'create_lease', 'VinOccupied')
  s = advance(s, TERMS.ttl)
  fails(s, 'expire_offer', 'OfferNotExpired') // the TTL boundary is exclusive
  s = run(advance(s, 1), 'expire_offer')
  assert.deepEqual([s.status, s.title, s.vinLocked], ['Closed', 'burned', false])
  s = run(s, 'create_lease') // the VIN can be leased again
  assert.equal(s.title, 'escrow')
  s = run(s, 'accept_lease')
  for (const a of ['cancel_offer', 'decline_offer', 'expire_offer']) fails(s, a, 'NotOffered')
}

// devnet Config decoding: the account read from devnet on 2026-11-28, and base58 edge cases
{
  const bytes = fromBase64(
    'mwyq4B76zII91c2BocxGSDrGsvcJybYcNuUkV/1TtZqPUiECoeLCiAoAAAAAAAAAAAAAAAAAAAAIAgAAgFEBAAAAAAD/',
  )
  assert.deepEqual(decodeConfig(bytes), {
    admin: '5ANxZ4kkKCdNfe2KUAV8ESrgo3D37PWDZ7NE61hKxap7',
    minPeriodSecs: 10n,
    minGraceSecs: 0n,
    maxInstallments: 520,
    offerTtlSecs: 86400n,
    bump: 255,
  })
  assert.equal(base58(new Uint8Array(32)), '1'.repeat(32))
  assert.equal(base58(Uint8Array.of(0, 0, 1)), '112')
  assert.throws(() => decodeConfig(bytes.subarray(0, 68)))
}

console.log('lease-sim.test.mjs: all checks passed')
