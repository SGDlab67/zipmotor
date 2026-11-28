use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::ErrorCode,
    events::OfferCancelled,
    state::{Lease, LeaseStatus},
};

#[derive(Accounts)]
pub struct CancelOffer<'info> {
    #[account(mut)]
    pub financier: Signer<'info>,
    #[account(
        mut,
        seeds = [LEASE_SEED, lease.vin_hash.as_ref()],
        bump = lease.bump,
        has_one = financier,
        close = financier
    )]
    pub lease: Account<'info, Lease>,
}

/// Withdraws an offer the rider has not accepted. Closes the lease, refunds its rent to the
/// financier and frees the VIN for a new lease.
pub fn handle_cancel_offer(ctx: Context<CancelOffer>) -> Result<()> {
    let lease = &ctx.accounts.lease;
    require!(lease.status == LeaseStatus::Offered, ErrorCode::NotOffered);
    emit!(OfferCancelled { lease: lease.key(), rider: lease.rider, financier: lease.financier, mint: lease.mint });
    Ok(())
}
