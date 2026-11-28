use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token_2022::Token2022,
    token_interface::{Mint, TokenAccount},
};

use crate::{constants::*, events::TitleReclaimed, state::Lease, title::Title, transitions};

#[derive(Accounts)]
pub struct ReclaimTitle<'info> {
    #[account(mut)]
    pub financier: Signer<'info>,
    #[account(
        mut,
        seeds = [LEASE_SEED, lease.vin_hash.as_ref()],
        bump = lease.bump,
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
        payer = financier,
        associated_token::mint = title_mint,
        associated_token::authority = financier,
        associated_token::token_program = title_token_program
    )]
    pub financier_title: Box<InterfaceAccount<'info, TokenAccount>>,
    pub title_token_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// Repossession: a Defaulted lease past its cure window (locked or not; the lock is cleared) becomes
/// Repossessed and the title token goes back to the financier. The rider keeps the default on
/// their record; the lease then accepts only close_lease.
pub fn handle_reclaim_title(ctx: Context<ReclaimTitle>) -> Result<()> {
    transitions::repossess(&mut ctx.accounts.lease, Clock::get()?.unix_timestamp)?;
    let a = &ctx.accounts;
    Title {
        lease: &a.lease,
        mint: &a.title_mint,
        vault: &a.title_vault,
        token_program: a.title_token_program.key(),
        rent_to: a.financier.to_account_info(),
    }
    .release(a.financier_title.to_account_info())?;
    emit!(TitleReclaimed {
        lease: a.lease.key(),
        rider: a.lease.rider,
        financier: a.lease.financier,
        mint: a.lease.mint,
        title_mint: a.lease.title_mint,
    });
    Ok(())
}
