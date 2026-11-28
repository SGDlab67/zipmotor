use anchor_lang::prelude::*;
use anchor_spl::{
    token_2022::spl_token_2022::{
        extension::{BaseStateWithExtensions, ExtensionType, StateWithExtensions},
        state::Mint as MintState,
    },
    token_interface::Mint,
};

use crate::{
    constants::*,
    error::ErrorCode,
    state::{AllowedMint, Config},
};

/// Token-2022 extensions that let the mint authority block or alter payments (pushing a rider
/// into default), take tokens from the rider, or close and re-create the mint with new rules.
/// Legacy SPL Token mints have no extensions. Freeze authority is not checked (USDC has one):
/// allowlisting a mint is the admin trusting its authority not to freeze riders.
const BLOCKED_EXTENSIONS: [ExtensionType; 7] = [
    ExtensionType::TransferFeeConfig,
    ExtensionType::TransferHook,
    ExtensionType::Pausable,
    ExtensionType::NonTransferable,
    ExtensionType::PermanentDelegate,
    ExtensionType::DefaultAccountState,
    ExtensionType::MintCloseAuthority,
];

pub fn require_payable_mint(mint: &AccountInfo) -> Result<()> {
    let data = mint.try_borrow_data()?;
    let state = StateWithExtensions::<MintState>::unpack(&data)?;
    let blocked = state.get_extension_types()?.iter().any(|e| BLOCKED_EXTENSIONS.contains(e));
    require!(!blocked, ErrorCode::UnsupportedMint);
    Ok(())
}

#[derive(Accounts)]
pub struct AllowMint<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(
        init,
        payer = admin,
        space = 8 + AllowedMint::INIT_SPACE,
        seeds = [ALLOWED_MINT_SEED, mint.key().as_ref()],
        bump
    )]
    pub allowed_mint: Account<'info, AllowedMint>,
    pub system_program: Program<'info, System>,
}

pub fn handle_allow_mint(ctx: Context<AllowMint>) -> Result<()> {
    require_payable_mint(&ctx.accounts.mint.to_account_info())?;
    ctx.accounts.allowed_mint.set_inner(AllowedMint { mint: ctx.accounts.mint.key(), bump: ctx.bumps.allowed_mint });
    Ok(())
}

/// Stops new leases in this mint. Existing leases keep paying in it.
#[derive(Accounts)]
pub struct DisallowMint<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
    /// CHECK: only used to derive the allowlist PDA; works even if the mint is gone.
    pub mint: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [ALLOWED_MINT_SEED, mint.key().as_ref()],
        bump = allowed_mint.bump,
        close = admin
    )]
    pub allowed_mint: Account<'info, AllowedMint>,
}

pub fn handle_disallow_mint(_ctx: Context<DisallowMint>) -> Result<()> {
    Ok(())
}
