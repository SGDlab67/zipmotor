use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token_2022::{spl_token_2022::instruction::AuthorityType, Token2022},
    token_interface::{mint_to, set_authority, Mint, MintTo, SetAuthority, TokenAccount},
};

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
    /// Payment mint (SPL Token or Token-2022). The allowlist applies to this one only.
    pub mint: Box<InterfaceAccount<'info, Mint>>,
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
    pub lease: Box<Account<'info, Lease>>,
    /// Fresh keypair from the client. Becomes the bike's title token: Token-2022, decimals 0,
    /// close authority = lease PDA. One token is minted to the vault, then the mint authority
    /// is removed, so supply is fixed at 1. No freeze authority.
    #[account(
        init,
        payer = financier,
        mint::decimals = 0,
        mint::authority = lease,
        mint::token_program = title_token_program,
        extensions::close_authority::authority = lease
    )]
    pub title_mint: Box<InterfaceAccount<'info, Mint>>,
    /// The lease PDA's associated token account for the title: the escrow.
    #[account(
        init,
        payer = financier,
        associated_token::mint = title_mint,
        associated_token::authority = lease,
        associated_token::token_program = title_token_program
    )]
    pub title_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    pub title_token_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// Opens an offer on a bike and mints its title token into escrow. The VIN is reserved until the
/// rider accepts or declines, the financier cancels, or anyone expires it after
/// config.offer_ttl_secs.
///
/// Not a VIN attestation: any registered financier can open a lease (and mint a title) for any
/// VIN hash. The title token proves custody under this program's rules, not legal ownership.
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
    lease.title_mint = ctx.accounts.title_mint.key();
    lease.title_in_escrow = true;

    let bump = [lease.bump];
    let seeds: &[&[&[u8]]] = &[&[LEASE_SEED, vin_hash.as_ref(), &bump]];
    let program = ctx.accounts.title_token_program.key();
    let accounts = MintTo {
        mint: ctx.accounts.title_mint.to_account_info(),
        to: ctx.accounts.title_vault.to_account_info(),
        authority: lease.to_account_info(),
    };
    mint_to(CpiContext::new_with_signer(program, accounts, seeds), 1)?;
    let accounts = SetAuthority {
        current_authority: lease.to_account_info(),
        account_or_mint: ctx.accounts.title_mint.to_account_info(),
    };
    set_authority(CpiContext::new_with_signer(program, accounts, seeds), AuthorityType::MintTokens, None)?;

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
        title_mint: lease.title_mint,
    });
    Ok(())
}

