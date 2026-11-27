import {
  fetchMaybeLease,
  fetchRiderRecord,
  findRiderRecordPda,
  getLeaseDecoder,
  LEASE_DISCRIMINATOR,
  ZIPMOTOR_PROGRAM_ADDRESS,
  type Lease,
} from '@project/anchor'
import { getBase58Decoder, getBase64Encoder, type Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'

// One lease plus its rider's record. `lease` is null until the account exists.
export function useLeaseQuery(leaseAddress?: Address) {
  const { chain, client } = useMobileWallet()

  return useQuery({
    enabled: !!leaseAddress,
    queryKey: ['lease', chain, leaseAddress],
    queryFn: async () => {
      const lease = await fetchMaybeLease(client.rpc, leaseAddress!)
      if (!lease.exists) return null
      const [recordAddress] = await findRiderRecordPda({ rider: lease.data.rider })
      const record = await fetchRiderRecord(client.rpc, recordAddress)
      return { address: lease.address, lease: lease.data, recordAddress, record: record.data }
    },
  })
}

// Byte offset of `rider` in a Lease account: 8 discriminator + 32 vin_hash + 32 financier.
const RIDER_OFFSET = 72n

// Leases where lease.rider == the connected wallet, via getProgramAccounts.
export function useRiderLeasesQuery() {
  const { account, chain, client } = useMobileWallet()

  return useQuery({
    enabled: !!account,
    queryKey: ['leases', chain, account?.address],
    queryFn: async (): Promise<{ address: Address; lease: Lease }[]> => {
      const accounts = await client.rpc
        .getProgramAccounts(ZIPMOTOR_PROGRAM_ADDRESS, {
          encoding: 'base64',
          filters: [
            {
              memcmp: {
                offset: 0n,
                bytes: getBase58Decoder().decode(LEASE_DISCRIMINATOR) as never,
                encoding: 'base58',
              },
            },
            { memcmp: { offset: RIDER_OFFSET, bytes: account!.address as never, encoding: 'base58' } },
          ],
        })
        .send()
      const decoder = getLeaseDecoder()
      return accounts.map((a) => ({
        address: a.pubkey,
        lease: decoder.decode(getBase64Encoder().encode(a.account.data[0])),
      }))
    },
  })
}
