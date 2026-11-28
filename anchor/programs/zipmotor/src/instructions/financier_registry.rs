use anchor_lang::prelude::*;

use crate::{
    constants::*,
    state::{Config, RegisteredFinancier},
};

// Registration only gates create_lease. Revoking never touches existing leases: their
// accept, pay, mark_default, set_immobilized, cancel and close paths do not read it.

#[derive(Accounts)]
pub struct RegisterFinancier<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
    /// CHECK: only its address is recorded.
    pub financier: UncheckedAccount<'info>,
    #[account(
        init,
        payer = admin,
        space = 8 + RegisteredFinancier::INIT_SPACE,
        seeds = [FINANCIER_SEED, financier.key().as_ref()],
        bump
    )]
    pub registered_financier: Account<'info, RegisteredFinancier>,
    pub system_program: Program<'info, System>,
}

pub fn handle_register_financier(ctx: Context<RegisterFinancier>) -> Result<()> {
    ctx.accounts.registered_financier.set_inner(RegisteredFinancier {
        financier: ctx.accounts.financier.key(),
        bump: ctx.bumps.registered_financier,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct RevokeFinancier<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
    /// CHECK: only used to derive the registration PDA.
    pub financier: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [FINANCIER_SEED, financier.key().as_ref()],
        bump = registered_financier.bump,
        close = admin
    )]
    pub registered_financier: Account<'info, RegisteredFinancier>,
}

pub fn handle_revoke_financier(_ctx: Context<RevokeFinancier>) -> Result<()> {
    Ok(())
}
