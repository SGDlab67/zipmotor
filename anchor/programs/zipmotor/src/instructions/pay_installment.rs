use anchor_lang::prelude::*;
use anchor_spl::token_interface::{transfer_checked, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::{
    constants::*,
    error::ErrorCode,
    state::{is_on_time, Lease, LeaseStatus, RiderRecord},
};

#[derive(Accounts)]
pub struct PayInstallment<'info> {
    /// Usually the rider; anyone (e.g. family) may pay on their behalf.
    pub payer: Signer<'info>,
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
    #[account(address = lease.mint)]
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(mut, token::mint = mint, token::authority = payer)]
    pub payer_token: InterfaceAccount<'info, TokenAccount>,
    #[account(mut, token::mint = mint, token::authority = lease.financier)]
    pub financier_token: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
}

pub fn handle_pay_installment(ctx: Context<PayInstallment>) -> Result<()> {
    let lease = &mut ctx.accounts.lease;
    require!(lease.status != LeaseStatus::Completed, ErrorCode::AlreadyCompleted);

    let amount = lease.installment.min(lease.price - lease.paid);
    transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.payer_token.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.financier_token.to_account_info(),
                authority: ctx.accounts.payer.to_account_info(),
            },
        ),
        amount,
        ctx.accounts.mint.decimals,
    )?;

    let now = Clock::get()?.unix_timestamp;
    let on_time = lease.status == LeaseStatus::Active && is_on_time(now, lease.next_due_ts, lease.grace_secs);
    let record = &mut ctx.accounts.rider_record;
    if on_time {
        record.on_time += 1;
    } else {
        record.late += 1;
    }
    record.total_paid += amount;

    lease.paid += amount;
    // A late payment re-anchors the schedule to now. Advancing by one period only would leave a
    // rider who was several periods behind still past due, and mark_default could count it again.
    lease.next_due_ts = if on_time { lease.next_due_ts + lease.period_secs } else { now + lease.period_secs };
    lease.status = if lease.paid >= lease.price {
        record.leases_completed += 1;
        LeaseStatus::Completed
    } else {
        LeaseStatus::Active
    };
    Ok(())
}
