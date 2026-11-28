import type { Address } from '@solana/kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { AppAddressLink } from '../../components/app-address-link'
import { formatError } from '../../utils/format-error'
import { useMyLeasesQuery, useOfferRentQuery } from './data-access/use-lease-query'
import { useMintInfo } from './data-access/use-mint-info'
import { useAllowedMintQuery, useConfigQuery, useRegisteredFinanciersQuery } from './data-access/use-registry-query'
import { useZipmotorProgram } from './data-access/use-zipmotor-program'
import { toAddress } from './data-access/zipmotor-accounts'
import { LeaseCard } from './lease-card'
import { LeaseList } from './lease-list'
import { checkTerms, formatDuration, formatUnits, parseUnits } from './lease-utils'
import { Button, Card, Field } from './zipmotor-ui'

// Circle's devnet USDC. Replace with any mint you hold on devnet.
const DEFAULT_MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'

// Whole seconds as a bigint, or null for anything else.
const seconds = (v: string) => (/^\d+$/.test(v.trim()) ? BigInt(v.trim()) : null)

export function FinancierView() {
  const { account } = useMobileWallet()
  const { createLeaseMutation } = useZipmotorProgram()
  const leases = useMyLeasesQuery('financier')
  const [selected, setSelected] = useState<Address | null>(null)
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
  // create_lease reads all three; without them it fails, so check before opening the wallet.
  const config = useConfigQuery()
  const registered = useRegisteredFinanciersQuery(account ? [account.address] : [])
  const allowed = useAllowedMintQuery(mintAddress)
  const isRegistered = !!account && registered.data?.has(account.address)
  const rent = useOfferRentQuery()

  // The same checks create_lease runs, shown live with the configured limits.
  const termsError = (() => {
    if (!config.data || !mintInfo.data) return null
    const period = seconds(periodSecs)
    const grace = seconds(graceSecs)
    if (period === null || grace === null) return 'Period and grace are whole seconds.'
    try {
      const d = mintInfo.data.decimals
      return checkTerms(config.data, parseUnits(price, d), parseUnits(installment, d), period, grace)
    } catch (e) {
      return formatError(e)
    }
  })()
  const ready = !!config.data && isRegistered && allowed.data === true && !!mintInfo.data && !termsError

  function submit() {
    try {
      if (!vin.trim()) throw new Error('VIN is required')
      if (!mintInfo.data || !ready) throw new Error('Fix the issues above first')
      const riderAddress = toAddress(rider, 'Rider')
      if (riderAddress === account?.address) throw new Error('The rider cannot be your own wallet')
      const decimals = mintInfo.data.decimals
      setFormError(null)
      createLeaseMutation.mutate(
        {
          vin,
          rider: riderAddress,
          mint: toAddress(mint, 'Mint'),
          price: parseUnits(price, decimals),
          installment: parseUnits(installment, decimals),
          periodSecs: seconds(periodSecs)!,
          graceSecs: seconds(graceSecs)!,
        },
        { onSuccess: ({ lease }) => setSelected(lease) },
      )
    } catch (e) {
      setFormError(e as Error)
    }
  }

  const error = formError ?? createLeaseMutation.error
  return (
    <>
      <Card title="Offer a lease">
        {config.isLoading || registered.isLoading ? (
          <Text className="text-gray-500 mb-3">Checking program setup...</Text>
        ) : config.isError || registered.isError ? (
          <View className="mb-3">
            <Text className="text-red-500 mb-2">{formatError(config.error ?? registered.error)}</Text>
            <Button
              label="Retry"
              tone="blue"
              onPress={() => void Promise.all([config.refetch(), registered.refetch()])}
            />
          </View>
        ) : !config.data ? (
          <Text className="text-red-500 mb-3">Program not configured yet. The admin must run init_config.</Text>
        ) : !isRegistered && account ? (
          <View className="mb-3">
            <Text className="text-red-500 mb-1">This wallet is not a registered lender.</Text>
            <Text className="text-xs text-gray-500 mb-1">Send this address to the program admin to register it:</Text>
            <AppAddressLink address={account.address} label="Wallet" />
            <View className="mt-2">
              <Button
                label="Check again"
                tone="blue"
                busy={registered.isFetching}
                onPress={() => void registered.refetch()}
              />
            </View>
          </View>
        ) : null}
        {config.data ? (
          <Text className="text-xs text-gray-500 mb-3">
            Limits: period at least {formatDuration(Number(config.data.minPeriodSecs))}, grace at least{' '}
            {formatDuration(Number(config.data.minGraceSecs))}, at most {config.data.maxInstallments} payments. Offers
            expire after {formatDuration(Number(config.data.offerTtlSecs))}.
          </Text>
        ) : null}
        <Field
          label="VIN (hashed with sha256 on device)"
          value={vin}
          onChangeText={setVin}
          autoCapitalize="characters"
        />
        <Field label="Rider address" value={rider} onChangeText={setRider} />
        <Field label="Token mint" value={mint} onChangeText={setMint} />
        <Text className="text-xs text-gray-500 mb-3 -mt-2">
          {!mintAddress
            ? 'Not a valid address'
            : mintInfo.isError
              ? 'Mint not found'
              : !mintInfo.data || allowed.isLoading
                ? '...'
                : `${mintInfo.data.decimals} decimals`}
        </Text>
        {allowed.data === false ? (
          <Text className="text-xs text-red-500 mb-3 -mt-2">This mint is not allowlisted.</Text>
        ) : allowed.isError ? (
          <Text className="text-xs text-red-500 mb-3 -mt-2">{formatError(allowed.error)}</Text>
        ) : null}
        <Field label="Price (tokens)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
        <Field
          label="Installment (tokens)"
          value={installment}
          onChangeText={setInstallment}
          keyboardType="decimal-pad"
        />
        <Field label="Period (seconds)" value={periodSecs} onChangeText={setPeriodSecs} keyboardType="number-pad" />
        <Field label="Grace (seconds)" value={graceSecs} onChangeText={setGraceSecs} keyboardType="number-pad" />
        {termsError ? <Text className="text-red-500 mb-3">{termsError}</Text> : null}
        <Button label="Create offer" disabled={!ready} busy={createLeaseMutation.isPending} onPress={submit} />
        <Text className="text-xs text-gray-500 mt-2 text-center">
          The lease starts once the rider accepts these exact terms.
        </Text>
        <Text className="text-xs text-gray-500 mt-2 text-center">
          {rent.total !== undefined && rent.titleMint !== undefined
            ? `Each offer costs you ${formatUnits(rent.total, 9)} SOL rent (lease, title mint, title vault) plus the network fee. Cancel, decline or expire refunds all of it. Once the title is claimed or reclaimed, the title mint rent (${formatUnits(rent.titleMint, 9)} SOL) stays locked permanently.`
            : rent.isError
              ? 'Could not load the rent cost. Each offer locks rent for the lease, title mint and title vault.'
              : 'Loading the rent cost...'}
        </Text>
        {error ? <Text className="text-red-500 mt-3 text-center">{formatError(error)}</Text> : null}
      </Card>
      {selected ? <LeaseCard key={selected} leaseAddress={selected} /> : null}
      <Card title="Leases I financed">
        <LeaseList
          query={leases}
          items={leases.data}
          selected={selected}
          onSelect={setSelected}
          empty="No leases from this wallet yet."
        />
      </Card>
    </>
  )
}
