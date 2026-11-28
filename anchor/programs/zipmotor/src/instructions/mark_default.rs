use anchor_lang::prelude::*;

use crate::{
    constants::*,
    events::LeaseDefaulted,
    state::{Lease, RiderRecord},
    transitions,
};

#[derive(Accounts)]
pub struct MarkDefault<'info> {
    /// Anyone may call this once the lease is past its grace window.
    pub caller: Signer<'info>,
    #[account(
        mut,
        seeds = [LEASE_SEED, lease.vin_hash.as_ref()],
        bump = lease.bump
    )]
    pub lease: Account<'info, Lease>,
    #[account(
        mut,
        seeds = [RIDER_SEED, lease.rider.as_ref()],
        bump
    )]
    pub rider_record: Account<'info, RiderRecord>,
}

pub fn handle_mark_default(ctx: Context<MarkDefault>) -> Result<()> {
    let lease = &mut ctx.accounts.lease;
    transitions::apply_default(lease, &mut ctx.accounts.rider_record, Clock::get()?.unix_timestamp)?;
    emit!(LeaseDefaulted {
        lease: lease.key(),
        rider: lease.rider,
        financier: lease.financier,
        mint: lease.mint,
        next_due_ts: lease.next_due_ts,
    });
    Ok(())
}
