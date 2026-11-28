import { LeaseStatus } from '@project/anchor'
import type { Address } from '@solana/kit'
import { useState } from 'react'
import { Text } from 'react-native'
import { formatError } from '../../utils/format-error'
import { useMyLeasesQuery } from './data-access/use-lease-query'
import { findLeaseAddress } from './data-access/zipmotor-accounts'
import { LeaseCard } from './lease-card'
import { LeaseList } from './lease-list'
import { Button, Card, Field } from './zipmotor-ui'

export function RiderView() {
  const leases = useMyLeasesQuery('rider')
  const [vin, setVin] = useState('')
  const [selected, setSelected] = useState<Address | null>(null)
  const [lookupError, setLookupError] = useState<Error | null>(null)
  const offers = leases.data?.filter(({ lease }) => lease.status === LeaseStatus.Offered) ?? []
  const current = leases.data?.filter(({ lease }) => lease.status !== LeaseStatus.Offered)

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
      {/* Each offer renders as a full card, so its terms sit next to the Accept button. */}
      {offers.map(({ address }) => (
        <LeaseCard key={address} leaseAddress={address} />
      ))}
      <Card title="My leases">
        <LeaseList
          query={leases}
          items={current}
          selected={selected}
          onSelect={setSelected}
          empty={offers.length > 0 ? 'No accepted leases yet.' : 'No leases offered to this wallet yet.'}
        />
      </Card>
      <Card title="Look up by VIN">
        <Field label="VIN" value={vin} onChangeText={setVin} autoCapitalize="characters" />
        <Button label="Find lease" tone="blue" onPress={() => void lookup()} />
        {lookupError ? <Text className="text-red-500 mt-3 text-center">{formatError(lookupError)}</Text> : null}
      </Card>
      {selected && !offers.some((o) => o.address === selected) ? (
        <LeaseCard key={selected} leaseAddress={selected} />
      ) : null}
    </>
  )
}
