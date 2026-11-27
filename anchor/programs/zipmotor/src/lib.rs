pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq");

#[program]
pub mod zipmotor {
    use super::*;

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

    pub fn pay_installment(ctx: Context<PayInstallment>) -> Result<()> {
        instructions::pay_installment::handle_pay_installment(ctx)
    }

    pub fn mark_default(ctx: Context<MarkDefault>) -> Result<()> {
        instructions::mark_default::handle_mark_default(ctx)
    }
}
