use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::ErrorCode,
    events::LeaseAccepted,
    state::{Lease, RiderRecord},
    transitions,
};

#[derive(Accounts)]
pub struct AcceptLease<'info> {
    /// The rider named in the offer. Pays rent for their record on first accept.
    #[account(mut)]
    pub rider: Signer<'info>,
    /// CHECK: must equal lease.financier, so the rider signs for a specific counterparty.
    pub financier: UncheckedAccount<'info>,
    /// CHECK: must equal lease.mint, so the rider signs for a specific token.
    pub mint: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [LEASE_SEED, lease.vin_hash.as_ref()],
        bump = lease.bump,
        has_one = rider,
        has_one = financier,
        has_one = mint
    )]
    pub lease: Account<'info, Lease>,
    #[account(
        init_if_needed,
        payer = rider,
        space = 8 + RiderRecord::INIT_SPACE,
        seeds = [RIDER_SEED, rider.key().as_ref()],
        bump
    )]
    pub rider_record: Account<'info, RiderRecord>,
    pub system_program: Program<'info, System>,
}

/// The rider restates the terms they agreed to. Without this the financier could cancel and
/// re-offer the same VIN (same address) on worse terms between the rider's read and signature.
pub fn handle_accept_lease(
    ctx: Context<AcceptLease>,
    price: u64,
    installment: u64,
    period_secs: i64,
    grace_secs: i64,
) -> Result<()> {
    let lease = &mut ctx.accounts.lease;
    require!(
        lease.price == price
            && lease.installment == installment
            && lease.period_secs == period_secs
            && lease.grace_secs == grace_secs,
        ErrorCode::TermsMismatch
    );
    transitions::accept(lease, Clock::get()?.unix_timestamp)?;
    ctx.accounts.rider_record.rider = lease.rider;

    emit!(LeaseAccepted {
        lease: lease.key(),
        rider: lease.rider,
        financier: lease.financier,
        mint: lease.mint,
        next_due_ts: lease.next_due_ts,
    });
    Ok(())
}
