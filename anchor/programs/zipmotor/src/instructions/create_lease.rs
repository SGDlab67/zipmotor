use anchor_lang::prelude::*;
use anchor_spl::token_interface::Mint;

use crate::{
    constants::*,
    error::ErrorCode,
    events::LeaseOffered,
    instructions::mint_allowlist::require_payable_mint,
    state::{AllowedMint, Config, Lease, LeaseStatus, RegisteredFinancier},
    transitions,
};

#[derive(Accounts)]
#[instruction(vin_hash: [u8; 32])]
pub struct CreateLease<'info> {
    #[account(mut)]
    pub financier: Signer<'info>,
    /// CHECK: only its address is stored; nothing is written for the rider until they sign accept_lease.
    pub rider: UncheckedAccount<'info>,
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// Only registered financiers may open offers (bounds VIN squatting and record farming).
    #[account(seeds = [FINANCIER_SEED, financier.key().as_ref()], bump = registered_financier.bump)]
    pub registered_financier: Account<'info, RegisteredFinancier>,
    #[account(seeds = [ALLOWED_MINT_SEED, mint.key().as_ref()], bump = allowed_mint.bump)]
    pub allowed_mint: Account<'info, AllowedMint>,
    #[account(
        init,
        payer = financier,
        space = 8 + Lease::INIT_SPACE,
        seeds = [LEASE_SEED, vin_hash.as_ref()],
        bump
    )]
    pub lease: Account<'info, Lease>,
    pub system_program: Program<'info, System>,
}

/// Opens an offer on a bike. The VIN is reserved until the rider accepts or declines, the
/// financier cancels, or anyone expires it after config.offer_ttl_secs.
pub fn handle_create_lease(
    ctx: Context<CreateLease>,
    vin_hash: [u8; 32],
    price: u64,
    installment: u64,
    period_secs: i64,
    grace_secs: i64,
) -> Result<()> {
    transitions::check_terms(&ctx.accounts.config, price, installment, period_secs, grace_secs)?;
    require!(ctx.accounts.rider.key() != ctx.accounts.financier.key(), ErrorCode::InvalidTerms);
    // Defense in depth: the mint was checked at allow_mint, and the blocked list includes
    // MintCloseAuthority, so it cannot have been closed and re-created since.
    require_payable_mint(&ctx.accounts.mint.to_account_info())?;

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
    lease.next_due_ts = 0;
    lease.status = LeaseStatus::Offered;
    lease.bump = ctx.bumps.lease;
    lease.immobilized = false;
    lease.offered_at = Clock::get()?.unix_timestamp;

    emit!(LeaseOffered {
        lease: lease.key(),
        vin_hash,
        financier: lease.financier,
        rider: lease.rider,
        mint: lease.mint,
        price,
        installment,
        period_secs,
        grace_secs,
    });
    Ok(())
}

