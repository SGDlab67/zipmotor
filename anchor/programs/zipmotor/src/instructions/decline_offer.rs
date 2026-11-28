use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::ErrorCode,
    events::OfferDeclined,
    state::{Lease, LeaseStatus},
};

#[derive(Accounts)]
pub struct DeclineOffer<'info> {
    pub rider: Signer<'info>,
    /// CHECK: must equal lease.financier; receives the lease rent, since the financier paid it.
    #[account(mut)]
    pub financier: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [LEASE_SEED, lease.vin_hash.as_ref()],
        bump = lease.bump,
        has_one = rider,
        has_one = financier,
        close = financier
    )]
    pub lease: Account<'info, Lease>,
}

/// The rider rejects an offer they never accepted (spam or wrong terms). Closes the lease,
/// returns its rent to the financier and frees the VIN.
pub fn handle_decline_offer(ctx: Context<DeclineOffer>) -> Result<()> {
    let lease = &ctx.accounts.lease;
    require!(lease.status == LeaseStatus::Offered, ErrorCode::NotOffered);
    emit!(OfferDeclined { lease: lease.key(), rider: lease.rider, financier: lease.financier, mint: lease.mint });
    Ok(())
}
