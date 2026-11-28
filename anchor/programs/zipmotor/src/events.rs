use anchor_lang::prelude::*;

use crate::state::LeaseStatus;

// Every event names the financier and mint, so an indexer can weigh a rider's
// repayment history per financier and per token instead of trusting raw sums.

#[event]
pub struct LeaseOffered {
    pub lease: Pubkey,
    pub vin_hash: [u8; 32],
    pub financier: Pubkey,
    pub rider: Pubkey,
    pub mint: Pubkey,
    pub price: u64,
    pub installment: u64,
    pub period_secs: i64,
    pub grace_secs: i64,
    pub title_mint: Pubkey,
}

#[event]
pub struct LeaseAccepted {
    pub lease: Pubkey,
    pub rider: Pubkey,
    pub financier: Pubkey,
    pub mint: Pubkey,
    pub next_due_ts: i64,
}

#[event]
pub struct OfferCancelled {
    pub lease: Pubkey,
    pub rider: Pubkey,
    pub financier: Pubkey,
    pub mint: Pubkey,
}

#[event]
pub struct OfferDeclined {
    pub lease: Pubkey,
    pub rider: Pubkey,
    pub financier: Pubkey,
    pub mint: Pubkey,
}

/// `status` is the status at close: Completed (title claimed) or Repossessed.
#[event]
pub struct LeaseClosed {
    pub lease: Pubkey,
    pub rider: Pubkey,
    pub financier: Pubkey,
    pub mint: Pubkey,
    pub status: LeaseStatus,
    pub paid: u64,
}

#[event]
pub struct OfferExpired {
    pub lease: Pubkey,
    pub rider: Pubkey,
    pub financier: Pubkey,
    pub mint: Pubkey,
    pub caller: Pubkey,
}

#[event]
pub struct InstallmentPaid {
    pub lease: Pubkey,
    pub rider: Pubkey,
    pub financier: Pubkey,
    pub mint: Pubkey,
    pub amount: u64,
    pub on_time: bool,
    pub paid: u64,
    pub next_due_ts: i64,
}

#[event]
pub struct LeaseDefaulted {
    pub lease: Pubkey,
    pub rider: Pubkey,
    pub financier: Pubkey,
    pub mint: Pubkey,
    pub next_due_ts: i64,
}

#[event]
pub struct LeaseCompleted {
    pub lease: Pubkey,
    pub rider: Pubkey,
    pub financier: Pubkey,
    pub mint: Pubkey,
    pub paid: u64,
}

/// Signal for an external tracker. Not enforcement: the program cannot stop a bike.
#[event]
pub struct ImmobilizedSet {
    pub lease: Pubkey,
    pub rider: Pubkey,
    pub financier: Pubkey,
    pub mint: Pubkey,
    pub value: bool,
}


/// The title token left escrow for lease.rider's associated token account.
#[event]
pub struct TitleClaimed {
    pub lease: Pubkey,
    pub rider: Pubkey,
    pub financier: Pubkey,
    pub mint: Pubkey,
    pub title_mint: Pubkey,
    pub caller: Pubkey,
}

/// The title token went back to the financier on repossession.
#[event]
pub struct TitleReclaimed {
    pub lease: Pubkey,
    pub rider: Pubkey,
    pub financier: Pubkey,
    pub mint: Pubkey,
    pub title_mint: Pubkey,
}
