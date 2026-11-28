import {
  fetchMaybeLease,
  fetchMaybeRiderRecord,
  findRiderRecordPda,
  getLeaseDecoder,
  getLeaseSize,
  getRiderRecordSize,
  LEASE_DISCRIMINATOR,
  ZIPMOTOR_PROGRAM_ADDRESS,
  type Lease,
} from '@project/anchor'
import { getBase58Decoder, getBase64Encoder, type Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'

// One lease plus its rider's record. `lease` is null until the account exists (or after an offer
// is cancelled); `record` is null until the rider accepts their first lease.
export function useLeaseQuery(leaseAddress?: Address) {
  const { chain, client } = useMobileWallet()

  return useQuery({
    enabled: !!leaseAddress,
    queryKey: ['lease', chain, leaseAddress],
    queryFn: async () => {
      const lease = await fetchMaybeLease(client.rpc, leaseAddress!)
      if (!lease.exists) return null
      const [recordAddress] = await findRiderRecordPda({ rider: lease.data.rider })
      const record = await fetchMaybeRiderRecord(client.rpc, recordAddress)
      return { address: lease.address, lease: lease.data, record: record.exists ? record.data : null }
    },
  })
}

// Byte offsets in a Lease account: 8 discriminator + 32 vin_hash, then financier, then rider.
const OFFSET = { financier: 40n, rider: 72n }

export type LeaseEntry = { address: Address; lease: Lease }

// Every lease naming `who` as financier or rider. The size filter skips accounts written by
// the earlier layout, which no longer decode.
export async function fetchLeasesBy(
  rpc: ReturnType<typeof useMobileWallet>['client']['rpc'],
  field: keyof typeof OFFSET,
  who: Address,
): Promise<LeaseEntry[]> {
  const accounts = await rpc
    .getProgramAccounts(ZIPMOTOR_PROGRAM_ADDRESS, {
      encoding: 'base64',
      filters: [
        { dataSize: BigInt(getLeaseSize()) },
        {
          memcmp: {
            offset: 0n,
            bytes: getBase58Decoder().decode(LEASE_DISCRIMINATOR) as never,
            encoding: 'base58',
          },
        },
        { memcmp: { offset: OFFSET[field], bytes: who as never, encoding: 'base58' } },
      ],
    })
    .send()
  const decoder = getLeaseDecoder()
  return accounts.map((a) => ({
    address: a.pubkey,
    lease: decoder.decode(getBase64Encoder().encode(a.account.data[0])),
  }))
}

// Leases where the connected wallet is the rider or the financier. Both keys sit under
// ['leases', chain] so a mutation refreshes them together.
export function useMyLeasesQuery(field: keyof typeof OFFSET) {
  const { account, chain, client } = useMobileWallet()

  return useQuery({
    enabled: !!account,
    queryKey: ['leases', chain, field, account?.address],
    queryFn: () => fetchLeasesBy(client.rpc, field, account!.address),
  })
}

// Rent-exempt minimum, in lamports, for an account of `size` bytes.
export function useRentQuery(size: number, enabled = true) {
  const { chain, client } = useMobileWallet()

  return useQuery({
    enabled,
    queryKey: ['rent', chain, size],
    queryFn: () => client.rpc.getMinimumBalanceForRentExemption(BigInt(size)).send(),
    staleTime: Infinity,
  })
}

// One-time rent the rider pays in accept_lease when their RiderRecord does not exist yet.
export const useRiderRecordRentQuery = (enabled: boolean) => useRentQuery(getRiderRecordSize(), enabled)

// Token-2022 sizes create_lease allocates for the title (not in the generated client): the mint with
// its extensions, and the vault token account.
export const TITLE_MINT_SIZE = 202
export const TITLE_VAULT_SIZE = 170

// Rent the lender pays per offer: lease account, title mint, title vault. Cancel, decline and expire
// refund all three; after claim or reclaim the mint stays open, so its rent stays locked.
export function useOfferRentQuery() {
  const lease = useRentQuery(getLeaseSize())
  const mint = useRentQuery(TITLE_MINT_SIZE)
  const vault = useRentQuery(TITLE_VAULT_SIZE)
  const ready = lease.data !== undefined && mint.data !== undefined && vault.data !== undefined
  return {
    total: ready ? lease.data! + mint.data! + vault.data! : undefined,
    titleMint: mint.data,
    isError: lease.isError || mint.isError || vault.isError,
  }
}
