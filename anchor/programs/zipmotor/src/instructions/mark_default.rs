use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::ErrorCode,
    state::{Lease, LeaseStatus, RiderRecord},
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
    require!(lease.status == LeaseStatus::Active, ErrorCode::NotActive);
    let now = Clock::get()?.unix_timestamp;
    require!(now > lease.next_due_ts.saturating_add(lease.grace_secs), ErrorCode::NotPastDue);

    lease.status = LeaseStatus::Defaulted;
    ctx.accounts.rider_record.defaults += 1;
    Ok(())
}
