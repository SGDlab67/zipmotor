import { LeaseStatus } from '@project/anchor'
import type { Address } from '@solana/kit'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { formatError } from '../../utils/format-error'
import { useRiderLeasesQuery } from './data-access/use-lease-query'
import { findLeaseAddress } from './data-access/zipmotor-accounts'
import { LeaseCard } from './lease-card'
import { Button, Card, Field } from './zipmotor-ui'

export function RiderView() {
  const leases = useRiderLeasesQuery()
  const [vin, setVin] = useState('')
  const [selected, setSelected] = useState<Address | null>(null)
  const [lookupError, setLookupError] = useState<Error | null>(null)

  async function lookup() {
    try {
      setLookupError(null)
      if (!vin.trim()) throw new Error('VIN is required')
      setSelected(await findLeaseAddress(vin))
    } catch (e) {
      setLookupError(e as Error)
    }
  }

  return (
    <>
      <Card title="My leases">
        {leases.isLoading ? <Text className="text-gray-500">Loading...</Text> : null}
        {leases.isError ? (
          <>
            <Text className="text-red-500 mb-3">{formatError(leases.error)}</Text>
            <Button label="Retry" tone="blue" onPress={() => void leases.refetch()} />
          </>
        ) : null}
        {leases.data?.length === 0 ? (
          <Text className="text-gray-500">No leases offered to this wallet yet.</Text>
        ) : null}
        {leases.data?.map(({ address, lease }) => (
          <Pressable
            key={address}
            onPress={() => setSelected(address)}
            className={`flex-row justify-between border rounded-xl px-3 py-2 mb-2 ${
              selected === address ? 'border-green-500' : 'border-gray-300 dark:border-gray-700'
            }`}
          >
            <Text className="text-gray-800 dark:text-white">
              {address.slice(0, 4)}..{address.slice(-4)}
            </Text>
            <Text className="text-gray-500">
              {LeaseStatus[lease.status]}, {((lease.paid * 100n) / lease.price).toString()}% paid
            </Text>
          </Pressable>
        ))}
      </Card>
      <Card title="Look up by VIN">
        <Field label="VIN" value={vin} onChangeText={setVin} autoCapitalize="characters" />
        <View>
          <Button label="Find lease" tone="blue" onPress={() => void lookup()} />
        </View>
        {lookupError ? <Text className="text-red-500 mt-3 text-center">{formatError(lookupError)}</Text> : null}
      </Card>
      {selected ? <LeaseCard leaseAddress={selected} /> : null}
    </>
  )
}
