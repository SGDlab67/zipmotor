use anchor_lang::prelude::*;

use crate::{constants::*, error::ErrorCode, program::Zipmotor, state::Config, transitions};

#[derive(Accounts)]
pub struct InitConfig<'info> {
    /// Must be the program's upgrade authority; becomes config.admin.
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        init,
        payer = admin,
        space = 8 + Config::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, Config>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()))]
    pub program: Program<'info, Zipmotor>,
    #[account(
        constraint = program_data.upgrade_authority_address == Some(admin.key()) @ ErrorCode::NotUpgradeAuthority
    )]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

/// One-time setup. `init` on the fixed [config] PDA makes a second call fail, and only the
/// upgrade authority can make the first, so nobody can front-run it after deploy. A failed call
/// reverts the whole transaction, including the config account creation.
pub fn handle_init_config(
    ctx: Context<InitConfig>,
    min_period_secs: i64,
    min_grace_secs: i64,
    max_installments: u32,
    offer_ttl_secs: i64,
) -> Result<()> {
    transitions::check_config(min_period_secs, min_grace_secs, max_installments, offer_ttl_secs)?;
    ctx.accounts.config.set_inner(Config {
        admin: ctx.accounts.admin.key(),
        min_period_secs,
        min_grace_secs,
        max_installments,
        offer_ttl_secs,
        bump: ctx.bumps.config,
    });
    Ok(())
}
