import '../global.css'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Slot } from 'expo-router'
import { AppIdentity, createSolanaDevnet, MobileWalletProvider } from '@wallet-ui/react-native-kit'
import { NetworkProvider } from '../features/network/network-provider'

// The program is deployed on devnet only.
const networks = [createSolanaDevnet()]
export const identity: AppIdentity = { name: 'Zipmotor' }
const queryClient = new QueryClient()

export default function Layout() {
  return (
    <QueryClientProvider client={queryClient}>
      <NetworkProvider
        networks={networks}
        render={({ selectedNetwork }) => (
          <MobileWalletProvider cluster={selectedNetwork} identity={identity}>
            <Slot />
          </MobileWalletProvider>
        )}
      />
    </QueryClientProvider>
  )
}
