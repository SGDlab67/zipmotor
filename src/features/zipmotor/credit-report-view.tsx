import type { Lease } from '@project/anchor'
import type { Address } from '@solana/kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { AppAddressLink } from '../../components/app-address-link'
import { ellipsify } from '../../utils/ellipsify'
import { formatError } from '../../utils/format-error'
import { useCreditReportQuery } from './data-access/use-credit-report-query'
import { useMintInfo } from './data-access/use-mint-info'
import { useRegisteredFinanciersQuery } from './data-access/use-registry-query'
import { toAddress } from './data-access/zipmotor-accounts'
import { countDistinct, onTimeRate, summarizeRecord } from './credit-utils'
import { formatUnits } from './lease-utils'
import { Button, Card, Field, StatusBadge } from './zipmotor-ui'

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View className="items-center flex-1">
      <Text className="text-lg font-bold text-gray-800 dark:text-white">{value}</Text>
      <Text className="text-xs text-gray-500 dark:text-gray-400">{label}</Text>
    </View>
  )
}

// Amounts use this lease's own mint decimals; until they load nothing is shown, since base units
// would misstate the amount.
function LeaseRow({ lease, registered }: { lease: Lease; registered: boolean | undefined }) {
  const mintInfo = useMintInfo(lease.mint)
  const amounts = mintInfo.data
    ? `${formatUnits(lease.paid, mintInfo.data.decimals)} / ${formatUnits(lease.price, mintInfo.data.decimals)}`
    : mintInfo.isError
      ? `${lease.paid} / ${lease.price} base units`
      : '...'
  return (
    <View className="border border-gray-300 dark:border-gray-700 rounded-xl px-3 py-2 mb-2 gap-1">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-gray-800 dark:text-white">{ellipsify(lease.financier)}</Text>
        {registered ? (
          <Text className="px-2 py-1 rounded-full text-xs font-bold overflow-hidden bg-blue-100 text-blue-700">
            Registered lender
          </Text>
        ) : registered === false ? (
          <Text className="text-xs text-gray-500">Not registered</Text>
        ) : null}
      </View>
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-gray-500 flex-1" numberOfLines={1} adjustsFontSizeToFit>
          {amounts}
        </Text>
        <StatusBadge status={lease.status} />
      </View>
    </View>
  )
}

// A rider's on-chain repayment record, readable for any address.
export function CreditReportView() {
  const { account } = useMobileWallet()
  const [input, setInput] = useState(() => account?.address.toString() ?? '')
  const [rider, setRider] = useState<Address | undefined>(account?.address)
  const [inputError, setInputError] = useState<Error | null>(null)
  const query = useCreditReportQuery(rider)

  function load() {
    try {
      setInputError(null)
      const next = toAddress(input, 'Rider')
      if (next === rider) void query.refetch()
      else setRider(next)
    } catch (e) {
      setInputError(e as Error)
    }
  }

  const record = query.data?.record ?? null
  const leases = query.data?.leases ?? []
  const financiers = countDistinct(leases.map(({ lease }) => lease.financier))
  const registry = useRegisteredFinanciersQuery(leases.map(({ lease }) => lease.financier))
  const rate = record ? onTimeRate(record) : null

  return (
    <>
      <Card title="Look up a rider">
        <Field label="Rider address" value={input} onChangeText={setInput} placeholder="Paste a wallet address" />
        <Button label="Load report" tone="blue" busy={query.isFetching} onPress={load} />
        {inputError ? <Text className="text-red-500 mt-3 text-center">{formatError(inputError)}</Text> : null}
      </Card>
      {rider ? (
        <Card title="Credit report">
          <View className="mb-3">
            <AppAddressLink address={rider} label="Rider" />
          </View>
          {query.isLoading ? <Text className="text-gray-500">Loading...</Text> : null}
          {query.isError ? (
            <>
              <Text className="text-red-500 mb-3">{formatError(query.error)}</Text>
              <Button label="Retry" tone="blue" onPress={() => void query.refetch()} />
            </>
          ) : null}
          {query.data ? (
            <>
              <Text className="text-lg font-semibold text-gray-800 dark:text-white mb-3">
                {summarizeRecord(record)}
              </Text>
              {rate !== null ? (
                <>
                  <View className="h-3 bg-gray-200 dark:bg-gray-800 rounded-full overflow-hidden mb-1">
                    <View className="h-3 bg-green-500" style={{ width: `${rate}%` }} />
                  </View>
                  <Text className="text-xs text-gray-500 dark:text-gray-400 mb-4">{rate}% on time</Text>
                </>
              ) : null}
              {record ? (
                <View className="flex-row mb-3 border-t border-gray-200 dark:border-gray-800 pt-3">
                  <Stat label="on time" value={record.onTime} />
                  <Stat label="late" value={record.late} />
                  <Stat label="defaults" value={record.defaults} />
                  <Stat label="completed" value={record.leasesCompleted} />
                </View>
              ) : null}
              {query.data.leases.length > 0 ? (
                <>
                  <Text className="text-gray-600 dark:text-gray-400 mb-3">
                    {financiers === 1 ? '1 distinct financier' : `${financiers} distinct financiers`}
                  </Text>
                  <Text className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1">
                    Leases (financier, paid / price, status)
                  </Text>
                  {query.data.leases.map(({ address, lease }) => (
                    <LeaseRow key={address} lease={lease} registered={registry.data?.has(lease.financier)} />
                  ))}
                  {registry.isError ? (
                    <Text className="text-xs text-red-500 mb-2">Could not check the lender registry.</Text>
                  ) : null}
                  <Text className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                    A lender not on the registry carries no weight. The registry is checked now, not as of the lease.
                  </Text>
                </>
              ) : (
                <Text className="text-gray-500 mb-2">No leases name this address as rider.</Text>
              )}
              <Text className="text-xs text-gray-500 dark:text-gray-400 mt-2">
                History reflects what lenders recorded on-chain; weigh it by who the lender is. Closed leases drop off
                this list, but their payments and defaults stay in the record.
              </Text>
            </>
          ) : null}
        </Card>
      ) : null}
    </>
  )
}
