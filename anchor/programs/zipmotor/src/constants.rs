use anchor_lang::prelude::*;

#[constant]
pub const LEASE_SEED: &[u8] = b"lease";
#[constant]
pub const RIDER_SEED: &[u8] = b"rider";
#[constant]
pub const CONFIG_SEED: &[u8] = b"config";
#[constant]
pub const FINANCIER_SEED: &[u8] = b"financier";
#[constant]
pub const ALLOWED_MINT_SEED: &[u8] = b"allowed_mint";
/// Upper bound for period_secs and grace_secs (10 years). Keeps due-date arithmetic
/// far from i64 overflow for any realistic number of payments.
#[constant]
pub const MAX_TERM_SECS: i64 = 10 * 366 * 24 * 60 * 60;
