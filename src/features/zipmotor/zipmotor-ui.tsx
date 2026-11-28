import { LeaseStatus } from '@project/anchor'
import type { ReactNode } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="w-full max-w-sm border border-gray-200 dark:border-gray-800 rounded-2xl p-5 mb-6">
      <Text className="text-xl font-bold text-gray-800 dark:text-white mb-4">{title}</Text>
      {children}
    </View>
  )
}

export function Field({ label, ...props }: { label: string } & React.ComponentProps<typeof TextInput>) {
  return (
    <View className="mb-3">
      <Text className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1">{label}</Text>
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor="#9ca3af"
        className="border border-gray-300 dark:border-gray-700 rounded-xl px-3 py-2 text-gray-800 dark:text-white"
        {...props}
      />
    </View>
  )
}

export function Button({
  label,
  onPress,
  disabled,
  busy,
  tone = 'green',
}: {
  label: string
  onPress: () => void
  disabled?: boolean
  busy?: boolean
  tone?: 'green' | 'blue' | 'red'
}) {
  const off = disabled || busy
  const color = { green: 'bg-green-600', blue: 'bg-blue-600', red: 'bg-red-500' }[tone]
  return (
    <Pressable
      disabled={off}
      onPress={onPress}
      className={`${color} px-6 py-3 rounded-xl items-center ${off ? 'opacity-40' : ''}`}
    >
      <Text className="text-white font-bold">{busy ? 'Working...' : label}</Text>
    </Pressable>
  )
}

const STATUS_STYLE: Record<LeaseStatus, string> = {
  [LeaseStatus.Active]: 'bg-green-100 text-green-700',
  [LeaseStatus.Defaulted]: 'bg-red-100 text-red-700',
  [LeaseStatus.Completed]: 'bg-blue-100 text-blue-700',
  [LeaseStatus.Offered]: 'bg-amber-100 text-amber-700',
  [LeaseStatus.Repossessed]: 'bg-gray-200 text-gray-700',
}

export function StatusBadge({ status }: { status: LeaseStatus }) {
  return (
    <Text className={`px-2 py-1 rounded-full text-xs font-bold overflow-hidden ${STATUS_STYLE[status]}`}>
      {LeaseStatus[status]}
    </Text>
  )
}

export function ImmobilizedBadge() {
  return (
    <Text className="px-2 py-1 rounded-full text-xs font-bold overflow-hidden bg-gray-800 text-white self-start">
      Immobilized (advisory signal)
    </Text>
  )
}
