pub mod constants;
pub mod error;
pub mod events;
pub mod instructions;
pub mod state;
pub mod title;
pub mod transitions;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq");

#[program]
pub mod zipmotor {
    use super::*;

    pub fn init_config(
        ctx: Context<InitConfig>,
        min_period_secs: i64,
        min_grace_secs: i64,
        max_installments: u32,
        offer_ttl_secs: i64,
    ) -> Result<()> {
        instructions::init_config::handle_init_config(ctx, min_period_secs, min_grace_secs, max_installments, offer_ttl_secs)
    }

    pub fn register_financier(ctx: Context<RegisterFinancier>) -> Result<()> {
        instructions::financier_registry::handle_register_financier(ctx)
    }

    pub fn revoke_financier(ctx: Context<RevokeFinancier>) -> Result<()> {
        instructions::financier_registry::handle_revoke_financier(ctx)
    }

    pub fn allow_mint(ctx: Context<AllowMint>) -> Result<()> {
        instructions::mint_allowlist::handle_allow_mint(ctx)
    }

    pub fn disallow_mint(ctx: Context<DisallowMint>) -> Result<()> {
        instructions::mint_allowlist::handle_disallow_mint(ctx)
    }

    pub fn create_lease(
        ctx: Context<CreateLease>,
        vin_hash: [u8; 32],
        price: u64,
        installment: u64,
        period_secs: i64,
        grace_secs: i64,
    ) -> Result<()> {
        instructions::create_lease::handle_create_lease(ctx, vin_hash, price, installment, period_secs, grace_secs)
    }

    pub fn accept_lease(
        ctx: Context<AcceptLease>,
        price: u64,
        installment: u64,
        period_secs: i64,
        grace_secs: i64,
    ) -> Result<()> {
        instructions::accept_lease::handle_accept_lease(ctx, price, installment, period_secs, grace_secs)
    }

    pub fn cancel_offer(ctx: Context<CancelOffer>) -> Result<()> {
        instructions::cancel_offer::handle_cancel_offer(ctx)
    }

    pub fn decline_offer(ctx: Context<DeclineOffer>) -> Result<()> {
        instructions::decline_offer::handle_decline_offer(ctx)
    }

    pub fn close_lease(ctx: Context<CloseLease>) -> Result<()> {
        instructions::close_lease::handle_close_lease(ctx)
    }

    pub fn expire_offer(ctx: Context<ExpireOffer>) -> Result<()> {
        instructions::expire_offer::handle_expire_offer(ctx)
    }

    pub fn claim_title(ctx: Context<ClaimTitle>) -> Result<()> {
        instructions::claim_title::handle_claim_title(ctx)
    }

    pub fn reclaim_title(ctx: Context<ReclaimTitle>) -> Result<()> {
        instructions::reclaim_title::handle_reclaim_title(ctx)
    }

    pub fn pay_installment(ctx: Context<PayInstallment>) -> Result<()> {
        instructions::pay_installment::handle_pay_installment(ctx)
    }

    pub fn mark_default(ctx: Context<MarkDefault>) -> Result<()> {
        instructions::mark_default::handle_mark_default(ctx)
    }

    pub fn set_immobilized(ctx: Context<SetImmobilized>, value: bool) -> Result<()> {
        instructions::set_immobilized::handle_set_immobilized(ctx, value)
    }
}
