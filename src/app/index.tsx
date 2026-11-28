import { StatusBar } from 'expo-status-bar'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { ZIPMOTOR_PROGRAM_ADDRESS } from '@project/anchor'
import { AppAddressLink } from '../components/app-address-link'
import { CreditReportView } from '../features/zipmotor/credit-report-view'
import { FinancierView } from '../features/zipmotor/financier-view'
import { RiderView } from '../features/zipmotor/rider-view'
import { formatError } from '../utils/format-error'
import { identity } from './_layout'

type Role = 'financier' | 'rider' | 'credit'

export default function App() {
  const insets = useSafeAreaInsets()
  const { account, connect, disconnect } = useMobileWallet()
  const [role, setRole] = useState<Role>('rider')
  const walletMutation = useMutation({ mutationFn: (action: () => Promise<unknown>) => action() })
  const isBusy = walletMutation.isPending
  const queryClient = useQueryClient()
  const [refreshing, setRefreshing] = useState(false)

  async function refresh() {
    setRefreshing(true)
    await queryClient.refetchQueries({ queryKey: ['credit-report'] }).finally(() => setRefreshing(false))
  }

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerClassName="items-center px-6"
      contentContainerStyle={{ paddingBottom: insets.bottom + 32, paddingTop: insets.top + 48 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        role === 'credit' ? <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} /> : undefined
      }
    >
      <Text className="text-4xl font-extrabold text-gray-800 dark:text-white mb-1 tracking-tight">{identity.name}</Text>
      <Text className="text-base text-gray-600 dark:text-gray-400 mb-6 text-center max-w-sm">
        Pay-as-you-go motorcycle leases on Solana devnet, with a repayment record any lender can read. The title token
        moves to the rider&apos;s wallet on payoff. What that token means legally depends on the operator&apos;s
        agreement.
      </Text>

      <View className="mb-4">
        <AppAddressLink address={ZIPMOTOR_PROGRAM_ADDRESS} label="Program" />
      </View>

      <View className="mb-6 items-center">
        {account ? (
          <View className="items-center">
            <View className="mb-2">
              <AppAddressLink address={account.address.toString()} label="Wallet" />
            </View>
            <Pressable
              disabled={isBusy}
              onPress={() => walletMutation.mutate(disconnect)}
              className={`bg-red-500 px-6 py-3 rounded-xl active:bg-red-600 ${isBusy ? 'opacity-50' : ''}`}
            >
              <Text className="text-white font-bold">{isBusy ? 'Working...' : 'Disconnect Wallet'}</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            disabled={isBusy}
            onPress={() => walletMutation.mutate(connect)}
            className={`bg-blue-600 px-6 py-3 rounded-xl active:bg-blue-700 ${isBusy ? 'opacity-50' : ''}`}
          >
            <Text className="text-white font-bold text-lg">{isBusy ? 'Working...' : 'Connect Wallet'}</Text>
          </Pressable>
        )}
        {walletMutation.error ? (
          <Text className="text-red-500 mt-3 text-center max-w-sm">{formatError(walletMutation.error)}</Text>
        ) : null}
      </View>

      {/* Reads need no wallet, so the switcher and the credit report work while disconnected. */}
      <View className="flex-row bg-gray-200 dark:bg-gray-800 rounded-full p-1 mb-6">
        {(['rider', 'financier', 'credit'] as const).map((r) => (
          <Pressable
            key={r}
            onPress={() => setRole(r)}
            className={`px-5 py-2 rounded-full ${role === r ? 'bg-white dark:bg-black' : ''}`}
          >
            <Text
              className={`text-sm font-semibold capitalize ${role === r ? 'text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400'}`}
            >
              {r}
            </Text>
          </Pressable>
        ))}
      </View>
      {role === 'credit' ? (
        <CreditReportView />
      ) : !account ? (
        <Text className="text-gray-500 dark:text-gray-400 text-center max-w-sm">
          Connect a wallet to see your {role === 'rider' ? 'lease offers and leases' : 'leases and create offers'}.
        </Text>
      ) : role === 'rider' ? (
        <RiderView key={account.address} />
      ) : (
        <FinancierView key={account.address} />
      )}

      <StatusBar style="auto" />
    </ScrollView>
  )
}
