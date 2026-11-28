import { SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM, SolanaError } from '@solana/kit'
import { describe, expect, it } from 'vitest'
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
import * as Errors from '../../anchor/src/client/js/generated/errors/zipmotor'
import { formatError, programErrorCode } from './format-error'

const ALL = [
  ZIPMOTOR_ERROR__INVALID_TERMS,
  ZIPMOTOR_ERROR__ALREADY_COMPLETED,
  ZIPMOTOR_ERROR__NOT_PAST_DUE,
  ZIPMOTOR_ERROR__NOT_ACTIVE,
  ZIPMOTOR_ERROR__NOT_OFFERED,
  ZIPMOTOR_ERROR__TERMS_MISMATCH,
  ZIPMOTOR_ERROR__NOT_LOCKABLE,
  ZIPMOTOR_ERROR__OVERFLOW,
  ZIPMOTOR_ERROR__NOT_CLOSABLE,
  ZIPMOTOR_ERROR__UNSUPPORTED_MINT,
  ZIPMOTOR_ERROR__OFFER_NOT_EXPIRED,
  ZIPMOTOR_ERROR__NOT_UPGRADE_AUTHORITY,
  ZIPMOTOR_ERROR__TITLE_NOT_CLAIMABLE,
  ZIPMOTOR_ERROR__NOT_REPOSSESSABLE,
]

describe('format-error', () => {
  it('maps every program error code to a distinct message', () => {
    const messages = ALL.map((code) =>
      formatError(new SolanaError(SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM, { code, index: 0 })),
    )
    expect(new Set(messages).size).toBe(ALL.length)
    expect(messages.every((m) => !m.includes('custom program error'))).toBe(true)
  })
  it('finds the code in a cause chain or in wallet log text', () => {
    const inner = new SolanaError(SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM, { code: 6005, index: 0 })
    expect(programErrorCode(new Error('Transaction failed', { cause: inner }))).toBe(ZIPMOTOR_ERROR__TERMS_MISMATCH)
    expect(
      programErrorCode(new Error('Simulation failed: Error processing Instruction 0: custom program error: 0x1774')),
    ).toBe(ZIPMOTOR_ERROR__NOT_OFFERED)
    expect(programErrorCode(new Error('AnchorError ... Error Number: 6006. Error Message: ...'))).toBe(
      ZIPMOTOR_ERROR__NOT_LOCKABLE,
    )
    expect(programErrorCode({ message: '{"InstructionError":[0,{"Custom":6002}]}' })).toBe(ZIPMOTOR_ERROR__NOT_PAST_DUE)
  })
  it('names the cause of an unsupported mint and of a refused close', () => {
    expect(programErrorCode(new Error('custom program error: 0x1779'))).toBe(ZIPMOTOR_ERROR__UNSUPPORTED_MINT)
    const mint = formatError(new Error('custom program error: 0x1779'))
    for (const cause of ['transfer fee', 'transfer hook', 'pausable', 'non-transferable', 'permanent delegate'])
      expect(mint).toContain(cause)
    expect(programErrorCode(new Error('Error Number: 6008.'))).toBe(ZIPMOTOR_ERROR__NOT_CLOSABLE)
  })
  it('covers every generated error code', () => {
    // 6000 + n for each variant in errors/zipmotor.ts; a new variant without a message fails here.
    const generated = Object.entries(Errors)
      .filter(([k]) => k.startsWith('ZIPMOTOR_ERROR__'))
      .map(([, v]) => v as number)
    expect(generated.sort()).toEqual([...ALL].sort())
    for (const code of generated)
      expect(programErrorCode(new SolanaError(SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM, { code, index: 0 }))).toBe(code)
  })
  it('names the missing account when create_lease lacks config, registration or allowlist', () => {
    const log = (account: string) =>
      new Error(`AnchorError caused by account: ${account}. Error Code: AccountNotInitialized. Error Number: 3012.`)
    expect(formatError(log('registered_financier'))).toBe('This wallet is not a registered lender.')
    expect(formatError(log('allowed_mint'))).toBe('This mint is not allowlisted.')
    expect(formatError(log('config'))).toBe('The program is not configured yet.')
    expect(formatError(log('rider_record'))).toBe('A required account does not exist yet.')
    expect(formatError(new Error('custom program error: 0xbc4'))).toBe('A required account does not exist yet.')
  })
  it('leaves other errors alone', () => {
    // token program insufficient funds, not one of ours
    expect(programErrorCode(new Error('custom program error: 0x1'))).toBeNull()
    expect(formatError(new Error('User rejected'))).toBe('User rejected')
    expect(formatError({ message: 'plain object' })).toBe('plain object')
    expect(formatError('text')).toBe('text')
    expect(formatError(undefined)).toBe('Unknown error occurred')
  })
})
