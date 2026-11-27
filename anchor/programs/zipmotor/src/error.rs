use anchor_lang::prelude::*;

#[error_code]
pub enum ErrorCode {
    #[msg("Lease terms are invalid")]
    InvalidTerms,
    #[msg("Lease is already completed")]
    AlreadyCompleted,
    #[msg("Lease is not past due yet")]
    NotPastDue,
    #[msg("Lease is not active")]
    NotActive,
}
