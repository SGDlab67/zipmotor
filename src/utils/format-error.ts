// Relative import instead of @project/anchor: vitest runs without a config and does not read tsconfig paths.
import {
  ZIPMOTOR_ERROR__ALREADY_COMPLETED,
  ZIPMOTOR_ERROR__INVALID_TERMS,
  ZIPMOTOR_ERROR__NOT_ACTIVE,
  ZIPMOTOR_ERROR__NOT_CLOSABLE,
  ZIPMOTOR_ERROR__NOT_LOCKABLE,
  ZIPMOTOR_ERROR__NOT_OFFERED,
  ZIPMOTOR_ERROR__NOT_PAST_DUE,
  ZIPMOTOR_ERROR__NOT_REPOSSESSABLE,
  ZIPMOTOR_ERROR__NOT_UPGRADE_AUTHORITY,
  ZIPMOTOR_ERROR__OFFER_NOT_EXPIRED,
  ZIPMOTOR_ERROR__OVERFLOW,
  ZIPMOTOR_ERROR__TERMS_MISMATCH,
  ZIPMOTOR_ERROR__TITLE_NOT_CLAIMABLE,
  ZIPMOTOR_ERROR__UNSUPPORTED_MINT,
} from '../../anchor/src'

// Anchor's AccountNotInitialized. create_lease raises it when the config, the lender's registration
// or the mint's allowlist entry is missing; the log names which.
const ANCHOR_ACCOUNT_NOT_INITIALIZED = 3012

const PROGRAM_ERRORS: Record<number, string> = {
  [ZIPMOTOR_ERROR__INVALID_TERMS]:
    'Invalid terms: check the price, installment count, period and grace against the program limits, and that the rider is not you.',
  [ZIPMOTOR_ERROR__ALREADY_COMPLETED]: 'This lease is already paid off.',
  [ZIPMOTOR_ERROR__NOT_PAST_DUE]: 'Not past due plus grace yet.',
  [ZIPMOTOR_ERROR__NOT_ACTIVE]: 'This lease is not active: it is still an offer, or already defaulted.',
  [ZIPMOTOR_ERROR__NOT_OFFERED]: 'This offer is no longer open: it was accepted or cancelled.',
  [ZIPMOTOR_ERROR__TERMS_MISMATCH]: 'The offer changed since it was loaded. Refresh and review the terms.',
  [ZIPMOTOR_ERROR__NOT_LOCKABLE]: 'Only a defaulted lease, or one past due plus grace, can be immobilized.',
  [ZIPMOTOR_ERROR__NOT_CLOSABLE]:
    'The lease can be closed only once the title has left escrow: claimed after payoff, or reclaimed after default.',
  [ZIPMOTOR_ERROR__UNSUPPORTED_MINT]:
    'This mint is not supported: it has a transfer fee, transfer hook, pausable, non-transferable, permanent delegate, default account state or close authority extension.',
  [ZIPMOTOR_ERROR__OVERFLOW]: 'The terms are too large to compute. Use smaller amounts or periods.',
  [ZIPMOTOR_ERROR__TITLE_NOT_CLAIMABLE]: 'The title can be claimed only on a fully paid lease that still holds it.',
  [ZIPMOTOR_ERROR__NOT_REPOSSESSABLE]:
    'The title can be reclaimed only from a defaulted lease, one period after due plus grace.',
  [ZIPMOTOR_ERROR__OFFER_NOT_EXPIRED]: 'This offer has not expired yet.',
  [ZIPMOTOR_ERROR__NOT_UPGRADE_AUTHORITY]: 'Only the program upgrade authority can set up the program config.',
  [ANCHOR_ACCOUNT_NOT_INITIALIZED]: 'A required account does not exist yet.',
}

const MISSING_ACCOUNT: Record<string, string> = {
  config: 'The program is not configured yet.',
  registered_financier: 'This wallet is not a registered lender.',
  allowed_mint: 'This mint is not allowlisted.',
}

// The custom program error code, from a SolanaError context anywhere in the cause chain or from
// the wallet's simulation log text ("custom program error: 0x1775", "Error Number: 6005").
export function programErrorCode(error: unknown): number | null {
  for (let e = error, depth = 0; e && typeof e === 'object' && depth < 5; e = (e as Error).cause, depth++) {
    const code = (e as { context?: { code?: unknown } }).context?.code
    if (typeof code === 'number' && code in PROGRAM_ERRORS) return code
    const text = String((e as Error).message ?? '')
    const hex = /custom program error: 0x([0-9a-f]+)/i.exec(text)
    const dec = /Error Number: (\d+)|"Custom":\s*(\d+)/.exec(text)
    const found = hex ? parseInt(hex[1], 16) : dec ? Number(dec[1] ?? dec[2]) : null
    if (found !== null && found in PROGRAM_ERRORS) return found
  }
  return null
}

function errorText(error: unknown): string {
  let text = ''
  for (let e = error, depth = 0; e && typeof e === 'object' && depth < 5; e = (e as Error).cause, depth++)
    text += ` ${String((e as Error).message ?? '')}`
  return text
}

export function formatError(error: unknown) {
  const code = programErrorCode(error)
  if (code === ANCHOR_ACCOUNT_NOT_INITIALIZED) {
    const account = /caused by account: (\w+)/.exec(errorText(error))?.[1]
    return (account && MISSING_ACCOUNT[account]) ?? PROGRAM_ERRORS[code]
  }
  if (code !== null) {
    return PROGRAM_ERRORS[code]
  }
  if (error instanceof Error) {
    return error.message
  }
  if (error && typeof error === 'object' && 'message' in error) {
    return String(error.message)
  }
  if (typeof error === 'string' && error.trim().length > 0) {
    return error
  }
  return 'Unknown error occurred'
}
