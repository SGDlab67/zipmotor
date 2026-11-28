use anchor_lang::prelude::*;

use crate::{constants::*, events::ImmobilizedSet, state::Lease, transitions};

#[derive(Accounts)]
pub struct SetImmobilized<'info> {
    pub financier: Signer<'info>,
    #[account(
        mut,
        seeds = [LEASE_SEED, lease.vin_hash.as_ref()],
        bump = lease.bump,
        has_one = financier
    )]
    pub lease: Account<'info, Lease>,
}

/// Records the financier's lock request for an external tracker to act on. This is a signal,
/// not enforcement: nothing on chain can stop the bike, and a tracker may ignore or lag it.
/// true needs a Defaulted lease or an Active one past due + grace; false is always allowed.
/// Any accepted payment clears it.
pub fn handle_set_immobilized(ctx: Context<SetImmobilized>, value: bool) -> Result<()> {
    let lease = &mut ctx.accounts.lease;
    transitions::set_immobilized(lease, value, Clock::get()?.unix_timestamp)?;
    emit!(ImmobilizedSet { lease: lease.key(), rider: lease.rider, financier: lease.financier, mint: lease.mint, value });
    Ok(())
}
