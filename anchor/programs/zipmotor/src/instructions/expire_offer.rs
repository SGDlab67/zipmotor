use anchor_lang::prelude::*;
use anchor_spl::{
    token_2022::Token2022,
    token_interface::{Mint, TokenAccount},
};

use crate::{
    constants::*,
    events::OfferExpired,
    state::{Config, Lease},
    title::Title,
    transitions,
};

#[derive(Accounts)]
pub struct ExpireOffer<'info> {
    /// Anyone. Gains nothing but the freed VIN; rent goes to the financier who paid it.
    pub caller: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// CHECK: must equal lease.financier; receives the lease rent.
    #[account(mut)]
    pub financier: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [LEASE_SEED, lease.vin_hash.as_ref()],
        bump = lease.bump,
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

/// Closes an offer nobody accepted within config.offer_ttl_secs, so a VIN cannot be held by an
/// offer forever. Burns the title and returns all rent (vault, mint, lease) to the financier. Uses the current ttl, not the one in force when the offer was made.
pub fn handle_expire_offer(ctx: Context<ExpireOffer>) -> Result<()> {
    let lease = &ctx.accounts.lease;
    transitions::check_expire(lease, ctx.accounts.config.offer_ttl_secs, Clock::get()?.unix_timestamp)?;
    Title {
        lease: &ctx.accounts.lease,
        mint: &ctx.accounts.title_mint,
        vault: &ctx.accounts.title_vault,
        token_program: ctx.accounts.title_token_program.key(),
        rent_to: ctx.accounts.financier.to_account_info(),
    }
    .burn_and_close()?;
    emit!(OfferExpired {
        lease: lease.key(),
        rider: lease.rider,
        financier: lease.financier,
        mint: lease.mint,
        caller: ctx.accounts.caller.key(),
    });
    Ok(())
}
