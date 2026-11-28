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
    #[msg("Lease is not an open offer")]
    NotOffered,
    #[msg("Lease terms differ from what the rider accepted")]
    TermsMismatch,
    #[msg("Lease can only be immobilized when defaulted or past due and grace")]
    NotLockable,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("Lease can only be closed once the title has left escrow (claimed or reclaimed)")]
    NotClosable,
    #[msg("Mint has a Token-2022 extension that can block or alter payments")]
    UnsupportedMint,
    #[msg("Offer has not expired yet")]
    OfferNotExpired,
    #[msg("Signer is not the program upgrade authority")]
    NotUpgradeAuthority,
    #[msg("Title can only be claimed from a completed lease that still holds it")]
    TitleNotClaimable,
    #[msg("Title can only be reclaimed from a defaulted lease past the cure window")]
    NotRepossessable,
}
