//! Title token custody CPIs. The lease PDA owns the vault and is the title mint's close
//! authority, so every move signs with [lease, vin_hash, bump] from the stored bump.
//!
//! The title mint has supply 1 and no mint authority, so the vault can never hold more than the
//! one token: nobody can donate title tokens to it. Donated SOL goes to the financier when the
//! vault or mint is closed (close moves all lamports), so it cannot block an unwind either.

use anchor_lang::prelude::*;
use anchor_spl::token_interface::{
    burn, close_account, transfer_checked, Burn, CloseAccount, Mint, TokenAccount, TransferChecked,
};

use crate::{constants::LEASE_SEED, state::Lease};

/// The title accounts every custody instruction carries.
pub struct Title<'a, 'info> {
    pub lease: &'a Account<'info, Lease>,
    pub mint: &'a InterfaceAccount<'info, Mint>,
    pub vault: &'a InterfaceAccount<'info, TokenAccount>,
    pub token_program: Pubkey,
    /// Receives the vault (and on unwind, mint) rent: the financier, who paid it.
    pub rent_to: AccountInfo<'info>,
}

impl<'info> Title<'_, 'info> {
    fn close(&self, account: AccountInfo<'info>, seeds: &[&[&[u8]]]) -> Result<()> {
        let accounts = CloseAccount {
            account,
            destination: self.rent_to.clone(),
            authority: self.lease.to_account_info(),
        };
        close_account(CpiContext::new_with_signer(self.token_program, accounts, seeds))
    }

    /// Offered unwind: burn the token, close the vault, close the mint. All rent to the financier.
    pub fn burn_and_close(&self) -> Result<()> {
        let bump = [self.lease.bump];
        let seeds: &[&[&[u8]]] = &[&[LEASE_SEED, self.lease.vin_hash.as_ref(), &bump]];
        let accounts = Burn {
            mint: self.mint.to_account_info(),
            from: self.vault.to_account_info(),
            authority: self.lease.to_account_info(),
        };
        burn(CpiContext::new_with_signer(self.token_program, accounts, seeds), 1)?;
        self.close(self.vault.to_account_info(), seeds)?;
        self.close(self.mint.to_account_info(), seeds)
    }

    /// Payoff or repossession: move the token to `to` (an ATA the handler has checked), close
    /// the vault. The mint stays open: its one token now lives with the new holder.
    pub fn release(&self, to: AccountInfo<'info>) -> Result<()> {
        let bump = [self.lease.bump];
        let seeds: &[&[&[u8]]] = &[&[LEASE_SEED, self.lease.vin_hash.as_ref(), &bump]];
        let accounts = TransferChecked {
            from: self.vault.to_account_info(),
            mint: self.mint.to_account_info(),
            to,
            authority: self.lease.to_account_info(),
        };
        transfer_checked(CpiContext::new_with_signer(self.token_program, accounts, seeds), 1, 0)?;
        self.close(self.vault.to_account_info(), seeds)
    }
}
