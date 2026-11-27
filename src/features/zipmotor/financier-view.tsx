import { useState } from 'react'
import { Text } from 'react-native'
import { formatError } from '../../utils/format-error'
import { useMintInfo } from './data-access/use-mint-info'
import { useZipmotorProgram } from './data-access/use-zipmotor-program'
import { toAddress } from './data-access/zipmotor-accounts'
import { LeaseCard } from './lease-card'
import { parseUnits } from './lease-utils'
import { Button, Card, Field } from './zipmotor-ui'

// Circle's devnet USDC. Replace with any mint you hold on devnet.
const DEFAULT_MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'

export function FinancierView() {
  const { createLeaseMutation } = useZipmotorProgram()
  const [vin, setVin] = useState('')
  const [rider, setRider] = useState('')
  const [mint, setMint] = useState(DEFAULT_MINT)
  const [price, setPrice] = useState('30')
  const [installment, setInstallment] = useState('10')
  const [periodSecs, setPeriodSecs] = useState('604800')
  const [graceSecs, setGraceSecs] = useState('86400')
  const [formError, setFormError] = useState<Error | null>(null)
  const mintAddress = (() => {
    try {
      return toAddress(mint, 'Mint')
    } catch {
      return undefined
    }
  })()
  const mintInfo = useMintInfo(mintAddress)

  function submit() {
    try {
      if (!vin.trim()) throw new Error('VIN is required')
      if (!mintInfo.data) throw new Error('Mint not found on this network')
      const decimals = mintInfo.data.decimals
      setFormError(null)
      createLeaseMutation.mutate({
        vin,
        rider: toAddress(rider, 'Rider'),
        mint: toAddress(mint, 'Mint'),
        price: parseUnits(price, decimals),
        installment: parseUnits(installment, decimals),
        periodSecs: BigInt(periodSecs),
        graceSecs: BigInt(graceSecs),
      })
    } catch (e) {
      setFormError(e as Error)
    }
  }

  const error = formError ?? createLeaseMutation.error
  return (
    <>
      <Card title="Create a lease">
        <Field
          label="VIN (hashed with sha256 on device)"
          value={vin}
          onChangeText={setVin}
          autoCapitalize="characters"
        />
        <Field label="Rider address" value={rider} onChangeText={setRider} />
        <Field label="Token mint" value={mint} onChangeText={setMint} />
        <Text className="text-xs text-gray-500 mb-3 -mt-2">
          {mintInfo.data ? `${mintInfo.data.decimals} decimals` : mintInfo.isError ? 'Mint not found' : '...'}
        </Text>
        <Field label="Price (tokens)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
        <Field
          label="Installment (tokens)"
          value={installment}
          onChangeText={setInstallment}
          keyboardType="decimal-pad"
        />
        <Field label="Period (seconds)" value={periodSecs} onChangeText={setPeriodSecs} keyboardType="number-pad" />
        <Field label="Grace (seconds)" value={graceSecs} onChangeText={setGraceSecs} keyboardType="number-pad" />
        <Button label="Create lease" busy={createLeaseMutation.isPending} onPress={submit} />
        {error ? <Text className="text-red-500 mt-3 text-center">{formatError(error)}</Text> : null}
      </Card>
      {createLeaseMutation.data ? <LeaseCard leaseAddress={createLeaseMutation.data.lease} /> : null}
    </>
  )
}
