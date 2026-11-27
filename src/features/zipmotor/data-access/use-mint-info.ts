import type { Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'

type MintInfo = { decimals: number; tokenProgram: Address }

// Decimals and owning token program (Token or Token-2022) of a mint.
export function useMintInfo(mint?: Address) {
  const { chain, client } = useMobileWallet()

  return useQuery({
    enabled: !!mint,
    queryKey: ['mint', chain, mint],
    queryFn: async (): Promise<MintInfo> => {
      const { value } = await client.rpc.getAccountInfo(mint!, { encoding: 'jsonParsed' }).send()
      const parsed = (value?.data as { parsed?: { info?: { decimals?: number } } } | undefined)?.parsed
      if (!value || typeof parsed?.info?.decimals !== 'number')
        throw new Error('Mint account not found on this network')
      return { decimals: parsed.info.decimals, tokenProgram: value.owner }
    },
  })
}
