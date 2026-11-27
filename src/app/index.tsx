import { StatusBar } from 'expo-status-bar'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { ZIPMOTOR_PROGRAM_ADDRESS } from '@project/anchor'
import { AppAddressLink } from '../components/app-address-link'
import { FinancierView } from '../features/zipmotor/financier-view'
import { RiderView } from '../features/zipmotor/rider-view'
import { formatError } from '../utils/format-error'
import { identity } from './_layout'

type Role = 'financier' | 'rider'

export default function App() {
  const insets = useSafeAreaInsets()
  const { account, connect, disconnect } = useMobileWallet()
  const [role, setRole] = useState<Role>('rider')
  const walletMutation = useMutation({ mutationFn: (action: () => Promise<unknown>) => action() })
  const isBusy = walletMutation.isPending

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerClassName="items-center px-6"
      contentContainerStyle={{ paddingBottom: insets.bottom + 32, paddingTop: insets.top + 48 }}
      keyboardShouldPersistTaps="handled"
    >
      <Text className="text-4xl font-extrabold text-gray-800 dark:text-white mb-1 tracking-tight">{identity.name}</Text>
      <Text className="text-base text-gray-600 dark:text-gray-400 mb-6 text-center max-w-sm">
        Pay-as-you-go motorcycle leases on Solana devnet. Finish paying and the bike is yours.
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

      {account ? (
        <>
          <View className="flex-row bg-gray-200 dark:bg-gray-800 rounded-full p-1 mb-6">
            {(['rider', 'financier'] as const).map((r) => (
              <Pressable
                key={r}
                onPress={() => setRole(r)}
                className={`px-6 py-2 rounded-full ${role === r ? 'bg-white dark:bg-black' : ''}`}
              >
                <Text
                  className={`text-sm font-semibold capitalize ${role === r ? 'text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400'}`}
                >
                  {r}
                </Text>
              </Pressable>
            ))}
          </View>
          {role === 'rider' ? <RiderView /> : <FinancierView />}
        </>
      ) : null}

      <StatusBar style="auto" />
    </ScrollView>
  )
}
