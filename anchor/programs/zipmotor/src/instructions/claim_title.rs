use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token_2022::Token2022,
    token_interface::{Mint, TokenAccount},
};

use crate::{constants::*, events::TitleClaimed, state::Lease, title::Title, transitions};

#[derive(Accounts)]
pub struct ClaimTitle<'info> {
    /// Anyone; pays for the rider's title token account if it does not exist yet. The token can
    /// only go to lease.rider, so calling this for someone else only helps them.
    #[account(mut)]
    pub caller: Signer<'info>,
    /// CHECK: must equal lease.rider; owner of the destination token account.
    pub rider: UncheckedAccount<'info>,
    /// CHECK: must equal lease.financier; receives the vault rent, since the financier paid it.
    #[account(mut)]
    pub financier: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [LEASE_SEED, lease.vin_hash.as_ref()],
        bump = lease.bump,
        has_one = rider,
        has_one = financier
    )]
    pub lease: Box<Account<'info, Lease>>,
    #[account(mut, address = lease.title_mint)]
    pub title_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        mut,
        associated_token::mint = title_mint,
        associated_token::authority = lease,
        associated_token::token_program = title_token_program
    )]
    pub title_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(
        init_if_needed,
        payer = caller,
        associated_token::mint = title_mint,
        associated_token::authority = rider,
        associated_token::token_program = title_token_program
    )]
    pub rider_title: Box<InterfaceAccount<'info, TokenAccount>>,
    pub title_token_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// After payoff, moves the title token from escrow to the rider and closes the vault.
pub fn handle_claim_title(ctx: Context<ClaimTitle>) -> Result<()> {
    transitions::claim_title(&mut ctx.accounts.lease)?;
    let a = &ctx.accounts;
    Title {
        lease: &a.lease,
        mint: &a.title_mint,
        vault: &a.title_vault,
        token_program: a.title_token_program.key(),
        rent_to: a.financier.to_account_info(),
    }
    .release(a.rider_title.to_account_info())?;
    emit!(TitleClaimed {
        lease: a.lease.key(),
        rider: a.lease.rider,
        financier: a.lease.financier,
        mint: a.lease.mint,
        title_mint: a.lease.title_mint,
        caller: a.caller.key(),
    });
    Ok(())
}
