import { findLeasePda } from '@project/anchor'
import { address, getAddressEncoder, getProgramDerivedAddress, isAddress, type Address } from '@solana/kit'
import { createHash } from 'react-native-quick-crypto'

const ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL' as Address

// VIN text -> the 32-byte sha256 the program uses as the lease seed.
export function vinToHash(vin: string): Uint8Array {
  return new Uint8Array(createHash('sha256').update(vin.trim().toUpperCase()).digest())
}

export async function findLeaseAddress(vin: string) {
  return (await findLeasePda({ vinHash: vinToHash(vin) }))[0]
}

export function toAddress(value: string, what: string): Address {
  const v = value.trim()
  if (!isAddress(v)) throw new Error(`${what} is not a valid address`)
  return address(v)
}

// Associated token account for (owner, mint) under the mint's token program.
export async function findAta(owner: Address, mint: Address, tokenProgram: Address) {
  const enc = getAddressEncoder()
  const [ata] = await getProgramDerivedAddress({
    programAddress: ATA_PROGRAM,
    seeds: [enc.encode(owner), enc.encode(tokenProgram), enc.encode(mint)],
  })
  return ata
}
