use anchor_lang::prelude::*;

/// Borsh stores this as a one-byte index, so variants are append-only:
/// Active = 0, Defaulted = 1, Completed = 2, Offered = 3, Repossessed = 4.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum LeaseStatus {
    Active,
    Defaulted,
    Completed,
    /// Created by the financier, waiting for the rider to sign `accept_lease`.
    Offered,
    /// Defaulted past the cure window; the financier took the title back. Only close remains.
    Repossessed,
}

/// One lease per bike. The PDA is seeded by the VIN hash, so a second
/// financier cannot open a lease on the same bike: `init` fails.
///
/// Layout change: `immobilized`, `offered_at`, `title_mint`, `title_in_escrow` were appended
/// (8 + 220 bytes, was 8 + 178).
/// Lease accounts written by the earlier program no longer deserialize.
#[account]
#[derive(Debug, InitSpace)]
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
    /// 0 while Offered; set on accept.
    pub next_due_ts: i64,
    pub status: LeaseStatus,
    pub bump: u8,
    /// Lock signal for an off-chain tracker on the bike. The program only records the
    /// financier's request; it enforces nothing on the vehicle.
    pub immobilized: bool,
    /// When create_lease ran; expire_offer may close an Offered lease after config.offer_ttl_secs.
    pub offered_at: i64,
    /// Token-2022 mint of the bike's title token: supply 1, decimals 0, no mint or freeze
    /// authority, close authority = this lease PDA. Created by create_lease.
    pub title_mint: Pubkey,
    /// True while the token sits in the lease's vault (ATA of the lease PDA for title_mint).
    /// Set false only by claim_title (to the rider) or reclaim_title (to the financier).
    pub title_in_escrow: bool,
}

/// Portable repayment history, readable by any financier. Only the rider creates it
/// (in `accept_lease`), so nobody can attach a history to an address that never signed.
#[account]
#[derive(Debug, InitSpace)]
pub struct RiderRecord {
    pub rider: Pubkey,
    pub leases_completed: u32,
    pub on_time: u32,
    pub late: u32,
    pub defaults: u32,
    /// Raw sum across all mints and decimals; weigh per mint via the events, not this.
    pub total_paid: u64,
}

pub fn is_on_time(now: i64, due: i64, grace: i64) -> bool {
    now <= due.saturating_add(grace)
}

/// Program-wide settings, one per program at [config]. Created once by the upgrade authority.
#[account]
#[derive(Debug, InitSpace)]
pub struct Config {
    /// Registers financiers and allowlists mints. Has no power over existing leases.
    pub admin: Pubkey,
    pub min_period_secs: i64,
    pub min_grace_secs: i64,
    /// Upper bound on ceil(price / installment), i.e. payments one lease can record.
    pub max_installments: u32,
    pub offer_ttl_secs: i64,
    pub bump: u8,
}

/// Exists while the admin lets this key open new leases, at [financier, key].
#[account]
#[derive(Debug, InitSpace)]
pub struct RegisteredFinancier {
    pub financier: Pubkey,
    pub bump: u8,
}

/// Exists while the admin lets new leases use this mint, at [allowed_mint, mint].
#[account]
#[derive(Debug, InitSpace)]
pub struct AllowedMint {
    pub mint: Pubkey,
    pub bump: u8,
}
