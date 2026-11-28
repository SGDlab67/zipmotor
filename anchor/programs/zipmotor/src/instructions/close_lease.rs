use anchor_lang::prelude::*;

use crate::{constants::*, events::LeaseClosed, state::Lease, transitions};

#[derive(Accounts)]
pub struct CloseLease<'info> {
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

/// Ends a lease whose title has left escrow (claimed after payoff, or reclaimed on repossession)
/// so the VIN can be leased again; rent goes back to the financier. The rider record is not
/// touched: completions and defaults stay counted.
/// See transitions::check_close for when this is allowed.
pub fn handle_close_lease(ctx: Context<CloseLease>) -> Result<()> {
    let lease = &ctx.accounts.lease;
    transitions::check_close(lease)?;
    emit!(LeaseClosed {
        lease: lease.key(),
        rider: lease.rider,
        financier: lease.financier,
        mint: lease.mint,
        status: lease.status,
        paid: lease.paid,
    });
    Ok(())
}
