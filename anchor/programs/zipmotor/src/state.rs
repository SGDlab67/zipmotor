use anchor_lang::prelude::*;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum LeaseStatus {
    Active,
    Defaulted,
    Completed,
}

/// One lease per bike. The PDA is seeded by the VIN hash, so a second
/// financier cannot open a lease on the same bike: `init` fails.
#[account]
#[derive(InitSpace)]
pub struct Lease {
    pub vin_hash: [u8; 32],
    pub financier: Pubkey,
    pub rider: Pubkey,
    pub mint: Pubkey,
    pub price: u64,
    pub installment: u64,
    pub period_secs: i64,
    pub grace_secs: i64,
    pub paid: u64,
    pub next_due_ts: i64,
    pub status: LeaseStatus,
    pub bump: u8,
}

/// Portable repayment history, readable by any financier.
#[account]
#[derive(InitSpace)]
pub struct RiderRecord {
    pub rider: Pubkey,
    pub leases_completed: u32,
    pub on_time: u32,
    pub late: u32,
    pub defaults: u32,
    pub total_paid: u64,
}

pub fn is_on_time(now: i64, due: i64, grace: i64) -> bool {
    now <= due.saturating_add(grace)
}

#[cfg(test)]
mod tests {
    use super::is_on_time;

    #[test]
    fn grace_window_is_inclusive() {
        assert!(is_on_time(100, 100, 0));
        assert!(is_on_time(110, 100, 10));
        assert!(!is_on_time(111, 100, 10));
        assert!(!is_on_time(i64::MAX, 100, 10));
    }
}
