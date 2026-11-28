import { LeaseStatus } from '@project/anchor'
import type { Address } from '@solana/kit'
import type { UseQueryResult } from '@tanstack/react-query'
import { Pressable, Text } from 'react-native'
import { ellipsify } from '../../utils/ellipsify'
import { formatError } from '../../utils/format-error'
import type { LeaseEntry } from './data-access/use-lease-query'
import { Button, StatusBadge } from './zipmotor-ui'

// Selectable rows for a gPA lease query, with its loading, error and empty states.
export function LeaseList({
  query,
  items,
  selected,
  onSelect,
  empty,
}: {
  query: UseQueryResult<LeaseEntry[]>
  items: LeaseEntry[] | undefined
  selected: Address | null
  onSelect: (address: Address) => void
  empty: string
}) {
  if (query.isLoading) return <Text className="text-gray-500">Loading...</Text>
  if (query.isError)
    return (
      <>
        <Text className="text-red-500 mb-3">{formatError(query.error)}</Text>
        <Button label="Retry" tone="blue" onPress={() => void query.refetch()} />
      </>
    )
  if (!items?.length) return <Text className="text-gray-500">{empty}</Text>
  return items.map(({ address, lease }) => (
    <Pressable
      key={address}
      onPress={() => onSelect(address)}
      className={`flex-row items-center justify-between border rounded-xl px-3 py-2 mb-2 gap-2 ${
        selected === address ? 'border-green-500' : 'border-gray-300 dark:border-gray-700'
      }`}
    >
      <Text className="text-gray-800 dark:text-white">{ellipsify(address)}</Text>
      <Text className="text-gray-500 flex-1 text-right" numberOfLines={1}>
        {lease.immobilized ? 'Lock requested, ' : ''}
        {lease.status === LeaseStatus.Offered ? 'not accepted' : `${(lease.paid * 100n) / lease.price}% paid`}
      </Text>
      <StatusBadge status={lease.status} />
    </Pressable>
  ))
}
