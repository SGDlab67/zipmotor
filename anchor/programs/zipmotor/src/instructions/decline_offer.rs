use anchor_lang::prelude::*;
use anchor_spl::{
    token_2022::Token2022,
    token_interface::{Mint, TokenAccount},
};

use crate::{
    constants::*,
    error::ErrorCode,
    events::OfferDeclined,
    state::{Lease, LeaseStatus},
    title::Title,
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
    #[account(mut, address = lease.title_mint)]
    pub title_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        mut,
        associated_token::mint = title_mint,
        associated_token::authority = lease,
        associated_token::token_program = title_token_program
    )]
    pub title_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    pub title_token_program: Program<'info, Token2022>,
}

/// The rider rejects an offer they never accepted (spam or wrong terms). Burns the title token,
/// closes the vault, title mint and lease, returns all rent to the financier and frees the VIN.
pub fn handle_decline_offer(ctx: Context<DeclineOffer>) -> Result<()> {
    let lease = &ctx.accounts.lease;
    require!(lease.status == LeaseStatus::Offered, ErrorCode::NotOffered);
    Title {
        lease: &ctx.accounts.lease,
        mint: &ctx.accounts.title_mint,
        vault: &ctx.accounts.title_vault,
        token_program: ctx.accounts.title_token_program.key(),
        rent_to: ctx.accounts.financier.to_account_info(),
    }
    .burn_and_close()?;
    emit!(OfferDeclined { lease: lease.key(), rider: lease.rider, financier: lease.financier, mint: lease.mint });
    Ok(())
}
