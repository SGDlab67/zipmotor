//! State transitions as plain functions over the account structs: no Clock, no CPI, no
//! account loading. Handlers fetch `now`, call one of these, then do any token transfer.
//! A failing transfer reverts the whole transaction, so the order does not matter.

use anchor_lang::prelude::*;

use crate::{
    error::ErrorCode,
    constants::MAX_TERM_SECS,
    state::{is_on_time, Config, Lease, LeaseStatus, RiderRecord},
};

/// Bounds for init_config. min_grace may be 0; the rest must be positive.
pub fn check_config(min_period_secs: i64, min_grace_secs: i64, max_installments: u32, offer_ttl_secs: i64) -> Result<()> {
    require!(
        (1..=MAX_TERM_SECS).contains(&min_period_secs)
            && (0..=MAX_TERM_SECS).contains(&min_grace_secs)
            && max_installments >= 1
            && (1..=MAX_TERM_SECS).contains(&offer_ttl_secs),
        ErrorCode::InvalidTerms
    );
    Ok(())
}

/// Terms for a new offer. ceil(price / installment) is the number of payments the lease will
/// record, so capping it caps how much repayment history one lease can produce.
pub fn check_terms(config: &Config, price: u64, installment: u64, period_secs: i64, grace_secs: i64) -> Result<()> {
    require!(
        price > 0
            && installment > 0
            && installment <= price
            && price.div_ceil(installment) <= u64::from(config.max_installments)
            && (config.min_period_secs..=MAX_TERM_SECS).contains(&period_secs)
            && (config.min_grace_secs..=MAX_TERM_SECS).contains(&grace_secs),
        ErrorCode::InvalidTerms
    );
    Ok(())
}

/// An unaccepted offer may be closed by anyone once offered_at + ttl has passed.
pub fn check_expire(lease: &Lease, offer_ttl_secs: i64, now: i64) -> Result<()> {
    require!(lease.status == LeaseStatus::Offered, ErrorCode::NotOffered);
    require!(now > lease.offered_at.saturating_add(offer_ttl_secs), ErrorCode::OfferNotExpired);
    Ok(())
}

fn past_due(lease: &Lease, now: i64) -> bool {
    !is_on_time(now, lease.next_due_ts, lease.grace_secs)
}

/// Offered -> Active. The first installment falls due one period after acceptance.
pub fn accept(lease: &mut Lease, now: i64) -> Result<()> {
    require!(lease.status == LeaseStatus::Offered, ErrorCode::NotOffered);
    lease.next_due_ts = now.checked_add(lease.period_secs).ok_or(ErrorCode::Overflow)?;
    lease.status = LeaseStatus::Active;
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Payment {
    pub amount: u64,
    pub on_time: bool,
}

/// One installment (or the smaller remainder). Accepted on Active and Defaulted leases;
/// a payment on a Defaulted lease, or after due + grace, counts as late and cures it.
pub fn apply_payment(lease: &mut Lease, record: &mut RiderRecord, now: i64) -> Result<Payment> {
    require!(lease.status != LeaseStatus::Completed, ErrorCode::AlreadyCompleted);
    require!(
        lease.status != LeaseStatus::Offered && lease.status != LeaseStatus::Repossessed,
        ErrorCode::NotActive
    );

    let remaining = lease.price.checked_sub(lease.paid).ok_or(ErrorCode::Overflow)?;
    let amount = lease.installment.min(remaining);
    require!(amount > 0, ErrorCode::AlreadyCompleted);

    let on_time = lease.status == LeaseStatus::Active && !past_due(lease, now);
    // A late payment re-anchors the schedule to now. Advancing by one period only would leave a
    // rider who was several periods behind still past due, and mark_default could count it again.
    // max() keeps the due date from moving backwards even if `now` is behind it.
    let base = if on_time { lease.next_due_ts } else { now.max(lease.next_due_ts) };
    let next_due_ts = base.checked_add(lease.period_secs).ok_or(ErrorCode::Overflow)?;
    let paid = lease.paid.checked_add(amount).ok_or(ErrorCode::Overflow)?;
    let total_paid = record.total_paid.checked_add(amount).ok_or(ErrorCode::Overflow)?;
    let (on_time_n, late_n) = if on_time {
        (record.on_time.checked_add(1).ok_or(ErrorCode::Overflow)?, record.late)
    } else {
        (record.on_time, record.late.checked_add(1).ok_or(ErrorCode::Overflow)?)
    };
    let completed = paid == lease.price;
    let leases_completed = if completed {
        record.leases_completed.checked_add(1).ok_or(ErrorCode::Overflow)?
    } else {
        record.leases_completed
    };

    // Everything is computed; nothing is written unless all of it succeeded.
    record.on_time = on_time_n;
    record.late = late_n;
    record.total_paid = total_paid;
    record.leases_completed = leases_completed;
    lease.paid = paid;
    lease.next_due_ts = next_due_ts;
    lease.status = if completed { LeaseStatus::Completed } else { LeaseStatus::Active };
    // Any accepted payment leaves the lease current, so the lock request no longer applies.
    lease.immobilized = false;
    Ok(Payment { amount, on_time })
}

/// Active and past due + grace -> Defaulted. Counted once per lapse: the next payment moves
/// the due date a full period past `now` and sets Active again.
pub fn apply_default(lease: &mut Lease, record: &mut RiderRecord, now: i64) -> Result<()> {
    require!(lease.status == LeaseStatus::Active, ErrorCode::NotActive);
    require!(past_due(lease, now), ErrorCode::NotPastDue);
    lease.status = LeaseStatus::Defaulted;
    record.defaults = record.defaults.checked_add(1).ok_or(ErrorCode::Overflow)?;
    Ok(())
}

/// Lock rules: true only when Defaulted, or Active and past due + grace. false always, except
/// on a Repossessed lease, which is over and accepts nothing but close.
pub fn set_immobilized(lease: &mut Lease, value: bool, now: i64) -> Result<()> {
    require!(lease.status != LeaseStatus::Repossessed, ErrorCode::NotActive);
    if value {
        let lockable = lease.status == LeaseStatus::Defaulted
            || (lease.status == LeaseStatus::Active && past_due(lease, now));
        require!(lockable, ErrorCode::NotLockable);
    }
    lease.immobilized = value;
    Ok(())
}

/// A Defaulted lease's cure window: one full extra period after due + grace. Until it passes
/// the rider can still pay and cure; after it the financier may repossess.
fn cure_window_passed(lease: &Lease, now: i64) -> bool {
    now > lease.next_due_ts.saturating_add(lease.grace_secs).saturating_add(lease.period_secs)
}

/// Completed with the title in escrow -> title released (to lease.rider, enforced by the handler).
pub fn claim_title(lease: &mut Lease) -> Result<()> {
    require!(lease.status == LeaseStatus::Completed && lease.title_in_escrow, ErrorCode::TitleNotClaimable);
    lease.title_in_escrow = false;
    Ok(())
}

/// Defaulted -> Repossessed, title released to the financier, once the cure window has passed.
/// The lock signal is ignored (repossession normally happens with it engaged) and cleared, so the
/// tracker's last signal for a lease that is over is an unlock. The rider record keeps the
/// default; nothing else about the rider changes.
pub fn repossess(lease: &mut Lease, now: i64) -> Result<()> {
    require!(
        lease.status == LeaseStatus::Defaulted && lease.title_in_escrow && cure_window_passed(lease, now),
        ErrorCode::NotRepossessable
    );
    lease.status = LeaseStatus::Repossessed;
    lease.title_in_escrow = false;
    lease.immobilized = false;
    Ok(())
}

/// close_lease frees the VIN. Only once the title has left escrow, i.e. after claim_title on a
/// Completed lease or reclaim_title (Repossessed): the vault's owner is the lease PDA, so closing
/// earlier could strand the token. Offered leases unwind via cancel/decline/expire instead.
pub fn check_close(lease: &Lease) -> Result<()> {
    let ok = match lease.status {
        LeaseStatus::Completed | LeaseStatus::Repossessed => !lease.title_in_escrow,
        LeaseStatus::Active | LeaseStatus::Defaulted | LeaseStatus::Offered => false,
    };
    require!(ok, ErrorCode::NotClosable);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::constants::MAX_TERM_SECS;
    use proptest::prelude::*;

    fn lease(price: u64, installment: u64, period: i64, grace: i64) -> Lease {
        Lease {
            vin_hash: [0; 32],
            financier: Pubkey::new_unique(),
            rider: Pubkey::new_unique(),
            mint: Pubkey::new_unique(),
            price,
            installment,
            period_secs: period,
            grace_secs: grace,
            paid: 0,
            next_due_ts: 0,
            status: LeaseStatus::Offered,
            bump: 255,
            immobilized: false,
            offered_at: 0,
            title_mint: Pubkey::new_unique(),
            title_in_escrow: true,
        }
    }

    fn record() -> RiderRecord {
        RiderRecord { rider: Pubkey::new_unique(), leases_completed: 0, on_time: 0, late: 0, defaults: 0, total_paid: 0 }
    }

    #[test]
    fn grace_window_is_inclusive() {
        assert!(is_on_time(100, 100, 0));
        assert!(is_on_time(110, 100, 10));
        assert!(!is_on_time(111, 100, 10));
        assert!(!is_on_time(i64::MAX, 100, 10));
        assert!(is_on_time(i64::MAX, i64::MAX, i64::MAX)); // saturates instead of wrapping
    }

    #[test]
    fn offered_lease_rejects_pay_default_and_lock() {
        let mut l = lease(3, 1, 10, 5);
        let mut r = record();
        assert!(apply_payment(&mut l, &mut r, 1_000).is_err());
        assert!(apply_default(&mut l, &mut r, 1_000).is_err());
        assert!(set_immobilized(&mut l, true, 1_000).is_err());
        assert!(set_immobilized(&mut l, false, 1_000).is_ok());
        assert_eq!((r.on_time, r.late, r.defaults, l.paid), (0, 0, 0, 0));
        accept(&mut l, 1_000).unwrap();
        assert_eq!((l.status, l.next_due_ts), (LeaseStatus::Active, 1_010));
        assert!(accept(&mut l, 1_000).is_err(), "double accept");
    }

    #[test]
    fn lock_rules() {
        let mut l = lease(3, 1, 10, 5);
        let mut r = record();
        accept(&mut l, 0).unwrap(); // due 10, grace to 15
        assert!(set_immobilized(&mut l, true, 15).is_err(), "inside grace");
        set_immobilized(&mut l, true, 16).unwrap();
        assert!(l.immobilized);
        set_immobilized(&mut l, false, 16).unwrap();
        assert!(!l.immobilized);
        set_immobilized(&mut l, true, 16).unwrap();
        // the curing payment clears it, and the lease is current so it cannot be set again
        let p = apply_payment(&mut l, &mut r, 16).unwrap();
        assert!(!p.on_time && !l.immobilized);
        assert!(set_immobilized(&mut l, true, 16).is_err());
        // defaulted: lockable even if the clock reads earlier
        l.next_due_ts = 0;
        apply_default(&mut l, &mut r, 6).unwrap();
        set_immobilized(&mut l, true, 6).unwrap();
        apply_payment(&mut l, &mut r, 6).unwrap();
        assert!(!l.immobilized);
        apply_payment(&mut l, &mut r, 6).unwrap();
        assert_eq!(l.status, LeaseStatus::Completed);
        assert!(set_immobilized(&mut l, true, i64::MAX).is_err(), "completed");
        assert!(set_immobilized(&mut l, false, 0).is_ok());
    }

    fn config() -> Config {
        Config { admin: Pubkey::new_unique(), min_period_secs: 10, min_grace_secs: 5, max_installments: 50, offer_ttl_secs: 6, bump: 255 }
    }

    #[test]
    fn term_bounds() {
        let c = config();
        assert!(check_terms(&c, 50, 1, 10, 5).is_ok(), "exactly max_installments");
        assert!(check_terms(&c, 51, 1, 10, 5).is_err(), "max_installments + 1");
        assert!(check_terms(&c, 100, 2, 10, 5).is_ok());
        assert!(check_terms(&c, 101, 2, 10, 5).is_err(), "ceil rounds the remainder up");
        assert!(check_terms(&c, 1000, 1, 10, 5).is_err(), "farming PoC");
        assert!(check_terms(&c, u64::MAX, u64::MAX, 10, 5).is_ok());
        assert!(check_terms(&c, u64::MAX, 1, 10, 5).is_err());
        assert!(check_terms(&c, 3, 1, 9, 5).is_err(), "period below min");
        assert!(check_terms(&c, 3, 1, 10, 4).is_err(), "grace below min");
        assert!(check_terms(&c, 3, 1, MAX_TERM_SECS, MAX_TERM_SECS).is_ok());
        assert!(check_terms(&c, 3, 1, MAX_TERM_SECS + 1, 5).is_err());
        assert!(check_terms(&c, 3, 1, 10, MAX_TERM_SECS + 1).is_err());
        assert!(check_terms(&c, 0, 0, 10, 5).is_err());
        assert!(check_terms(&c, 3, 4, 10, 5).is_err());
    }

    #[test]
    fn config_bounds() {
        assert!(check_config(1, 0, 1, 1).is_ok());
        assert!(check_config(MAX_TERM_SECS, MAX_TERM_SECS, u32::MAX, MAX_TERM_SECS).is_ok());
        assert!(check_config(0, 0, 1, 1).is_err());
        assert!(check_config(1, -1, 1, 1).is_err());
        assert!(check_config(1, 0, 0, 1).is_err());
        assert!(check_config(1, 0, 1, 0).is_err());
        assert!(check_config(MAX_TERM_SECS + 1, 0, 1, 1).is_err());
        assert!(check_config(1, 0, 1, MAX_TERM_SECS + 1).is_err());
    }

    #[test]
    fn expire_rules() {
        let mut l = lease(3, 1, 10, 5);
        l.offered_at = 100;
        assert!(check_expire(&l, 6, 106).is_err(), "ttl boundary is inclusive for the rider");
        assert!(check_expire(&l, 6, 107).is_ok());
        l.offered_at = i64::MAX - 1;
        assert!(check_expire(&l, MAX_TERM_SECS, i64::MAX).is_err(), "saturates, never wraps");
        l.offered_at = 0;
        accept(&mut l, 0).unwrap();
        assert!(check_expire(&l, 6, i64::MAX).is_err(), "accepted leases never expire");
    }

    #[test]
    fn title_and_close_rules() {
        let mut l = lease(3, 1, 10, 5);
        let mut r = record();
        assert!(check_close(&l).is_err(), "offered");
        assert!(claim_title(&mut l).is_err());
        assert!(repossess(&mut l, i64::MAX).is_err());
        accept(&mut l, 0).unwrap(); // due 10, grace to 15, cure window to 25
        assert!(check_close(&l).is_err(), "active");
        assert!(repossess(&mut l, i64::MAX).is_err(), "active, even long past due");
        apply_default(&mut l, &mut r, 16).unwrap();
        assert!(check_close(&l).is_err(), "defaulted, title in escrow");
        assert!(repossess(&mut l, 25).is_err(), "inside cure window");
        set_immobilized(&mut l, true, 26).unwrap();
        // the rider cures before the financier repossesses: Active again, title stays in escrow
        let mut cured = l.clone();
        apply_payment(&mut cured, &mut r.clone(), 26).unwrap();
        assert!(repossess(&mut cured, 26).is_err());
        // repossession while locked succeeds and clears the lock; then only close remains
        repossess(&mut l, 26).unwrap();
        assert_eq!((l.status, l.title_in_escrow, l.immobilized), (LeaseStatus::Repossessed, false, false));
        assert!(apply_payment(&mut l, &mut r, 26).is_err());
        assert!(apply_default(&mut l, &mut r, i64::MAX).is_err());
        assert!(set_immobilized(&mut l, false, 26).is_err());
        assert!(set_immobilized(&mut l, true, 26).is_err());
        assert!(accept(&mut l, 26).is_err());
        assert!(claim_title(&mut l).is_err());
        assert!(repossess(&mut l, i64::MAX).is_err());
        assert!(check_close(&l).is_ok());
        assert_eq!(r.defaults, 1, "the record keeps the default");
        // completed: close only after the title is claimed, and claim only once
        for _ in 0..3 { apply_payment(&mut cured, &mut r, 26).ok(); }
        assert_eq!(cured.status, LeaseStatus::Completed);
        assert!(check_close(&cured).is_err(), "title still in escrow");
        claim_title(&mut cured).unwrap();
        assert!(claim_title(&mut cured).is_err());
        assert!(check_close(&cured).is_ok());
        // saturates instead of wrapping near i64::MAX
        let mut l = lease(3, 1, MAX_TERM_SECS, MAX_TERM_SECS);
        l.status = LeaseStatus::Defaulted;
        l.next_due_ts = i64::MAX - 1;
        assert!(repossess(&mut l, i64::MAX).is_err());
    }

    #[test]
    fn max_terms_do_not_overflow() {
        // A clock far in the future and the largest allowed terms, through a full lease.
        let now = 4_000_000_000i64;
        let mut l = lease(2, 1, MAX_TERM_SECS, MAX_TERM_SECS);
        let mut r = record();
        accept(&mut l, now).unwrap();
        assert_eq!(l.next_due_ts, now + MAX_TERM_SECS);
        let late = now + 3 * MAX_TERM_SECS;
        apply_default(&mut l, &mut r, late).unwrap();
        set_immobilized(&mut l, true, late).unwrap();
        assert!(!apply_payment(&mut l, &mut r, late).unwrap().on_time);
        assert!(apply_payment(&mut l, &mut r, late).unwrap().on_time);
        assert_eq!(l.status, LeaseStatus::Completed);
        assert_eq!(l.next_due_ts, late + 2 * MAX_TERM_SECS);
    }

    #[test]
    fn overflowing_due_date_is_an_error_not_a_wrap() {
        let mut l = lease(3, 1, i64::MAX, 0);
        assert!(accept(&mut l, 1).is_err());
        let mut l = lease(3, 1, 10, 0);
        accept(&mut l, i64::MAX - 10).unwrap();
        let before = format!("{l:?}");
        assert!(apply_payment(&mut l, &mut record(), 0).is_err());
        assert_eq!(format!("{l:?}"), before, "failed payment writes nothing");
    }

    #[derive(Debug, Clone)]
    enum Op {
        Pay,
        Default,
        Lock(bool),
        Claim,
        Repossess,
    }

    fn op() -> impl Strategy<Value = (Op, i64)> {
        (prop_oneof![
            3 => Just(Op::Pay),
            2 => Just(Op::Default),
            2 => any::<bool>().prop_map(Op::Lock),
            1 => Just(Op::Claim),
            1 => Just(Op::Repossess),
        ], 0i64..1_000)
    }

    proptest! {
        // Random sequences of pay / mark_default / lock / claim / repossess with a clock that only moves forward,
        // as on chain. Invariants are checked after every step.
        #[test]
        fn lease_invariants(
            price in 1u64..50,
            installment_frac in 1u64..=50,
            period in 1i64..200,
            grace in 0i64..100,
            start in 0i64..1_000_000,
            ops in proptest::collection::vec(op(), 0..60),
        ) {
            let installment = installment_frac.min(price);
            let mut l = lease(price, installment, period, grace);
            let mut r = record();
            let mut now = start;
            accept(&mut l, now).unwrap();
            let mut payments = 0u32;
            for (o, dt) in ops {
                now += dt;
                let before = l.clone();
                let defaults_before = r.defaults;
                match o {
                    Op::Pay => {
                        let res = apply_payment(&mut l, &mut r, now);
                        if matches!(before.status, LeaseStatus::Completed | LeaseStatus::Repossessed) {
                            prop_assert!(res.is_err());
                        } else {
                            let p = res.unwrap();
                            payments += 1;
                            prop_assert_eq!(p.on_time, before.status == LeaseStatus::Active && is_on_time(now, before.next_due_ts, grace));
                            // A late payment puts the due date a full period ahead. An on-time one only
                            // advances it a period from the old due date, which can still be <= now
                            // inside grace, but the lease is never past due right after a payment.
                            if !p.on_time { prop_assert!(l.next_due_ts > now); }
                            prop_assert!(is_on_time(now, l.next_due_ts, grace));
                            prop_assert!(!l.immobilized);
                        }
                    }
                    Op::Default => {
                        let res = apply_default(&mut l, &mut r, now);
                        let fires = before.status == LeaseStatus::Active && now > before.next_due_ts + grace;
                        prop_assert_eq!(res.is_ok(), fires);
                        // a second mark_default for the same lapse never fires
                        prop_assert!(apply_default(&mut l, &mut r, now).is_err());
                    }
                    Op::Lock(v) => {
                        let res = set_immobilized(&mut l, v, now);
                        let lockable = before.status == LeaseStatus::Defaulted
                            || (before.status == LeaseStatus::Active && now > before.next_due_ts + grace);
                        prop_assert_eq!(res.is_ok(), before.status != LeaseStatus::Repossessed && (!v || lockable));
                    }
                    Op::Claim => {
                        let res = claim_title(&mut l);
                        prop_assert_eq!(res.is_ok(), before.status == LeaseStatus::Completed && before.title_in_escrow);
                    }
                    Op::Repossess => {
                        let res = repossess(&mut l, now);
                        let ok = before.status == LeaseStatus::Defaulted
                            && before.title_in_escrow
                            && now > before.next_due_ts + grace + period;
                        prop_assert_eq!(res.is_ok(), ok);
                    }
                }
                // title custody: escrow only ever goes true -> false, and only on claim or repossess
                prop_assert!(before.title_in_escrow || !l.title_in_escrow);
                // so a Completed lease without its title in escrow must have been claimed
                if !l.title_in_escrow { prop_assert!(matches!(l.status, LeaseStatus::Completed | LeaseStatus::Repossessed)); }
                if l.status == LeaseStatus::Repossessed { prop_assert!(!l.title_in_escrow && !l.immobilized); }
                if before.status == LeaseStatus::Repossessed { prop_assert_eq!(format!("{l:?}"), format!("{before:?}")); }
                prop_assert_eq!(
                    check_close(&l).is_ok(),
                    matches!(l.status, LeaseStatus::Completed | LeaseStatus::Repossessed) && !l.title_in_escrow
                );
                prop_assert!(l.paid <= l.price);
                prop_assert!(l.paid >= before.paid);
                prop_assert!(l.next_due_ts >= before.next_due_ts);
                prop_assert!(r.defaults >= defaults_before && r.defaults <= defaults_before + 1);
                prop_assert_eq!(r.on_time + r.late, payments);
                prop_assert_eq!(r.total_paid, l.paid);
                prop_assert_eq!(l.status == LeaseStatus::Completed, l.paid == l.price);
                prop_assert_eq!(r.leases_completed, u32::from(l.status == LeaseStatus::Completed));
                if l.status == LeaseStatus::Completed { prop_assert!(!l.immobilized); }
            }
        }

        // Arbitrary i64 clock and terms: a payment either succeeds with a due date that did not
        // move backwards, or errors and changes nothing. It never panics or wraps.
        #[test]
        fn payment_never_overflows(
            next_due in any::<i64>(),
            period in 1i64..=i64::MAX,
            grace in 0i64..=i64::MAX,
            now in any::<i64>(),
            defaulted in any::<bool>(),
            paid in any::<u64>(),
            price in 1u64..=u64::MAX,
            installment in 1u64..=u64::MAX,
            total_paid in any::<u64>(),
        ) {
            let mut l = lease(price, installment.min(price), period, grace);
            l.paid = paid.min(price - 1);
            l.next_due_ts = next_due;
            l.status = if defaulted { LeaseStatus::Defaulted } else { LeaseStatus::Active };
            let mut r = record();
            r.total_paid = total_paid;
            let (lb, rb) = (format!("{l:?}"), format!("{r:?}"));
            let (due_before, paid_before) = (l.next_due_ts, l.paid);
            match apply_payment(&mut l, &mut r, now) {
                Ok(p) => {
                    prop_assert!(l.next_due_ts >= due_before);
                    prop_assert!(l.paid <= l.price && l.paid == paid_before + p.amount);
                    prop_assert!(p.amount > 0);
                }
                Err(_) => prop_assert_eq!((format!("{l:?}"), format!("{r:?}")), (lb, rb)),
            }
        }

        #[test]
        fn on_time_boundary_inclusive(due in any::<i64>(), grace in 0i64..=i64::MAX) {
            let edge = due.saturating_add(grace);
            prop_assert!(is_on_time(edge, due, grace));
            if edge < i64::MAX { prop_assert!(!is_on_time(edge + 1, due, grace)); }
        }
    }
}
