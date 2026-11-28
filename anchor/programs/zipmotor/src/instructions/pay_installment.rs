use anchor_lang::prelude::*;
use anchor_spl::token_interface::{transfer_checked, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::{
    constants::*,
    events::{InstallmentPaid, LeaseCompleted},
    state::{Lease, LeaseStatus, RiderRecord},
    transitions,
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
    let p = transitions::apply_payment(lease, &mut ctx.accounts.rider_record, Clock::get()?.unix_timestamp)?;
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
        p.amount,
        ctx.accounts.mint.decimals,
    )?;

    emit!(InstallmentPaid {
        lease: lease.key(),
        rider: lease.rider,
        financier: lease.financier,
        mint: lease.mint,
        amount: p.amount,
        on_time: p.on_time,
        paid: lease.paid,
        next_due_ts: lease.next_due_ts,
    });
    if lease.status == LeaseStatus::Completed {
        emit!(LeaseCompleted { lease: lease.key(), rider: lease.rider, financier: lease.financier, mint: lease.mint, paid: lease.paid });
    }
    Ok(())
}
