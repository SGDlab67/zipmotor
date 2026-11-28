use anchor_lang::prelude::*;

use crate::{
    constants::*,
    events::OfferExpired,
    state::{Config, Lease},
    transitions,
};

#[derive(Accounts)]
pub struct ExpireOffer<'info> {
    /// Anyone. Gains nothing but the freed VIN; rent goes to the financier who paid it.
    pub caller: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// CHECK: must equal lease.financier; receives the lease rent.
    #[account(mut)]
    pub financier: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [LEASE_SEED, lease.vin_hash.as_ref()],
        bump = lease.bump,
        has_one = financier,
        close = financier
    )]
    pub lease: Account<'info, Lease>,
}

/// Closes an offer nobody accepted within config.offer_ttl_secs, so a VIN cannot be held by an
/// offer forever. Uses the current ttl, not the one in force when the offer was made.
pub fn handle_expire_offer(ctx: Context<ExpireOffer>) -> Result<()> {
    let lease = &ctx.accounts.lease;
    transitions::check_expire(lease, ctx.accounts.config.offer_ttl_secs, Clock::get()?.unix_timestamp)?;
    emit!(OfferExpired {
        lease: lease.key(),
        rider: lease.rider,
        financier: lease.financier,
        mint: lease.mint,
        caller: ctx.accounts.caller.key(),
    });
    Ok(())
}
