import {
  fetchAllMaybeRegisteredFinancier,
  fetchMaybeAllowedMint,
  fetchMaybeConfig,
  findAllowedMintPda,
  findConfigPda,
  findRegisteredFinancierPda,
} from '@project/anchor'
import type { Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'

// The program config, or null before init_config has run.
export function useConfigQuery() {
  const { chain, client } = useMobileWallet()

  return useQuery({
    queryKey: ['config', chain],
    queryFn: async () => {
      const config = await fetchMaybeConfig(client.rpc, (await findConfigPda())[0])
      return config.exists ? config.data : null
    },
  })
}

// Which of these addresses hold a RegisteredFinancier account, in one getMultipleAccounts call.
// ponytail: getMultipleAccounts caps at 100 keys; chunk the PDAs if a rider ever has more distinct lenders.
export function useRegisteredFinanciersQuery(financiers: Address[]) {
  const { chain, client } = useMobileWallet()
  const unique = [...new Set(financiers)].sort()

  return useQuery({
    enabled: unique.length > 0,
    queryKey: ['registered-financiers', chain, unique],
    queryFn: async () => {
      const pdas = await Promise.all(
        unique.map(async (financier) => (await findRegisteredFinancierPda({ financier }))[0]),
      )
      const accounts = await fetchAllMaybeRegisteredFinancier(client.rpc, pdas)
      return new Set(unique.filter((_, i) => accounts[i].exists))
    },
  })
}

// Whether the admin allowlisted this mint for new leases.
export function useAllowedMintQuery(mint?: Address) {
  const { chain, client } = useMobileWallet()

  return useQuery({
    enabled: !!mint,
    queryKey: ['allowed-mint', chain, mint],
    queryFn: async () =>
      (await fetchMaybeAllowedMint(client.rpc, (await findAllowedMintPda({ mint: mint! }))[0])).exists,
  })
}
