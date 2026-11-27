use anchor_lang::prelude::*;
use anchor_spl::token_interface::Mint;

use crate::{
    constants::*,
    error::ErrorCode,
    state::{Lease, LeaseStatus, RiderRecord},
};

#[derive(Accounts)]
#[instruction(vin_hash: [u8; 32])]
pub struct CreateLease<'info> {
    #[account(mut)]
    pub financier: Signer<'info>,
    /// CHECK: only its address is stored; the rider need not sign to be offered a lease.
    pub rider: UncheckedAccount<'info>,
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(
        init,
        payer = financier,
        space = 8 + Lease::INIT_SPACE,
        seeds = [LEASE_SEED, vin_hash.as_ref()],
        bump
    )]
    pub lease: Account<'info, Lease>,
    #[account(
        init_if_needed,
        payer = financier,
        space = 8 + RiderRecord::INIT_SPACE,
        seeds = [RIDER_SEED, rider.key().as_ref()],
        bump
    )]
    pub rider_record: Account<'info, RiderRecord>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_lease(
    ctx: Context<CreateLease>,
    vin_hash: [u8; 32],
    price: u64,
    installment: u64,
    period_secs: i64,
    grace_secs: i64,
) -> Result<()> {
    require!(
        price > 0 && installment > 0 && installment <= price && period_secs > 0 && grace_secs >= 0,
        ErrorCode::InvalidTerms
    );
    let now = Clock::get()?.unix_timestamp;

    let lease = &mut ctx.accounts.lease;
    lease.vin_hash = vin_hash;
    lease.financier = ctx.accounts.financier.key();
    lease.rider = ctx.accounts.rider.key();
    lease.mint = ctx.accounts.mint.key();
    lease.price = price;
    lease.installment = installment;
    lease.period_secs = period_secs;
    lease.grace_secs = grace_secs;
    lease.paid = 0;
    lease.next_due_ts = now + period_secs;
    lease.status = LeaseStatus::Active;
    lease.bump = ctx.bumps.lease;

    ctx.accounts.rider_record.rider = ctx.accounts.rider.key();
    Ok(())
}
