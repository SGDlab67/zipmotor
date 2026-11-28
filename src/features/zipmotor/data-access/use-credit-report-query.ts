import { fetchMaybeRiderRecord, findRiderRecordPda, type RiderRecord } from '@project/anchor'
import type { Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { fetchLeasesBy, type LeaseEntry } from './use-lease-query'

export type CreditReport = { record: RiderRecord | null; leases: LeaseEntry[] }

// Any rider's repayment record plus every lease naming them as rider. Reads only, so no wallet
// is needed. `record` is null until the rider accepts their first lease (accept_lease inits the PDA).
export function useCreditReportQuery(rider?: Address) {
  const { chain, client } = useMobileWallet()

  return useQuery({
    enabled: !!rider,
    queryKey: ['credit-report', chain, rider],
    queryFn: async (): Promise<CreditReport> => {
      const [recordAddress] = await findRiderRecordPda({ rider: rider! })
      const [record, leases] = await Promise.all([
        fetchMaybeRiderRecord(client.rpc, recordAddress),
        fetchLeasesBy(client.rpc, 'rider', rider!),
      ])
      return { record: record.exists ? record.data : null, leases }
    },
  })
}
