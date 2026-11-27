import { LeaseStatus } from '@project/anchor'
import type { Address } from '@solana/kit'
import { openURL } from 'expo-linking'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { AppAddressLink } from '../../components/app-address-link'
import { formatError } from '../../utils/format-error'
import { useNetwork } from '../network/use-network'
import { useLeaseQuery } from './data-access/use-lease-query'
import { useMintInfo } from './data-access/use-mint-info'
import { useZipmotorProgram } from './data-access/use-zipmotor-program'
import { formatCountdown, formatUnits, isPastGrace } from './lease-utils'
import { Button, Card } from './zipmotor-ui'

const STATUS_STYLE = {
  [LeaseStatus.Active]: 'bg-green-100 text-green-700',
  [LeaseStatus.Defaulted]: 'bg-red-100 text-red-700',
  [LeaseStatus.Completed]: 'bg-blue-100 text-blue-700',
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <View className="items-center flex-1">
      <Text className="text-lg font-bold text-gray-800 dark:text-white">{value}</Text>
      <Text className="text-xs text-gray-500 dark:text-gray-400">{label}</Text>
    </View>
  )
}

// One lease: progress, due time, status, rider record, and the pay / mark default actions.
export function LeaseCard({ leaseAddress }: { leaseAddress: Address }) {
  const { getExplorerUrl } = useNetwork()
  const query = useLeaseQuery(leaseAddress)
  const mintInfo = useMintInfo(query.data?.lease.mint)
  const { payMutation, markDefaultMutation } = useZipmotorProgram()
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))

  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000)
    return () => clearInterval(id)
  }, [])

  const data = query.data
  const error = query.error ?? mintInfo.error ?? payMutation.error ?? markDefaultMutation.error
  const lastSignature = payMutation.data ?? markDefaultMutation.data
  const isBusy = payMutation.isPending || markDefaultMutation.isPending

  if (query.isLoading)
    return (
      <Card title="Lease">
        <Text className="text-gray-500">Loading...</Text>
      </Card>
    )
  if (query.isError) {
    return (
      <Card title="Lease">
        <Text className="text-red-500 mb-3">{formatError(query.error)}</Text>
        <Button label="Retry" tone="blue" onPress={() => void query.refetch()} />
      </Card>
    )
  }
  if (!data)
    return (
      <Card title="Lease">
        <Text className="text-gray-500">No lease found for this bike.</Text>
      </Card>
    )

  const { lease, record } = data
  const decimals = mintInfo.data?.decimals ?? 0
  const fmt = (v: bigint) => formatUnits(v, decimals)
  const pct = lease.price > 0n ? Number((lease.paid * 10000n) / lease.price) / 100 : 0
  const completed = lease.status === LeaseStatus.Completed
  const dueIn = Number(lease.nextDueTs) - now
  const canMarkDefault = lease.status === LeaseStatus.Active && isPastGrace(now, lease.nextDueTs, lease.graceSecs)
  const nextAmount = lease.installment < lease.price - lease.paid ? lease.installment : lease.price - lease.paid

  return (
    <Card title="Lease">
      <View className="flex-row items-center justify-between mb-3">
        <Text className="text-gray-600 dark:text-gray-400">
          {fmt(lease.paid)} / {fmt(lease.price)}
        </Text>
        <Text className={`px-3 py-1 rounded-full text-xs font-bold overflow-hidden ${STATUS_STYLE[lease.status]}`}>
          {LeaseStatus[lease.status]}
        </Text>
      </View>
      <View className="h-3 bg-gray-200 dark:bg-gray-800 rounded-full overflow-hidden mb-1">
        <View className="h-3 bg-green-500" style={{ width: `${pct}%` }} />
      </View>
      <Text className="text-xs text-gray-500 dark:text-gray-400 mb-4">{pct.toFixed(0)}% paid</Text>

      {completed ? (
        <Text className="text-blue-600 dark:text-blue-400 font-semibold mb-4">Paid off. The rider owns the bike.</Text>
      ) : (
        <Text className="text-gray-700 dark:text-gray-300 mb-4">
          Next {fmt(nextAmount)} due {formatCountdown(dueIn)}
          {'\n'}
          <Text className="text-xs text-gray-500">
            ({new Date(Number(lease.nextDueTs) * 1000).toLocaleString()}, grace {lease.graceSecs.toString()}s)
          </Text>
        </Text>
      )}

      <View className="flex-row mb-4 border-t border-gray-200 dark:border-gray-800 pt-3">
        <Stat label="on time" value={record.onTime} />
        <Stat label="late" value={record.late} />
        <Stat label="defaults" value={record.defaults} />
        <Stat label="paid" value={fmt(record.totalPaid)} />
      </View>

      <View className="mb-3">
        <AppAddressLink address={leaseAddress} label="Lease" />
        <AppAddressLink address={lease.rider} label="Rider" />
        <AppAddressLink address={lease.financier} label="Financier" />
      </View>

      <View className="gap-2">
        <Button
          label={`Pay installment${completed ? '' : ` (${fmt(nextAmount)})`}`}
          disabled={completed || !mintInfo.data}
          busy={payMutation.isPending}
          onPress={() => payMutation.mutate({ lease, address: leaseAddress })}
        />
        <Button
          label="Mark default"
          tone="red"
          disabled={!canMarkDefault || isBusy}
          busy={markDefaultMutation.isPending}
          onPress={() => markDefaultMutation.mutate({ lease, address: leaseAddress })}
        />
        {!canMarkDefault && !completed && lease.status === LeaseStatus.Active ? (
          <Text className="text-xs text-gray-500 text-center">Mark default unlocks after due time plus grace.</Text>
        ) : null}
      </View>

      {lastSignature ? (
        <Pressable onPress={() => void openURL(getExplorerUrl(`tx/${lastSignature}`))}>
          <Text className="text-blue-500 mt-3 underline text-center">View transaction in Explorer</Text>
        </Pressable>
      ) : null}
      {error ? <Text className="text-red-500 mt-3 text-center">{formatError(error)}</Text> : null}
    </Card>
  )
}
