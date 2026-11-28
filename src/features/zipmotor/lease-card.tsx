import { LeaseStatus } from '@project/anchor'
import type { Address } from '@solana/kit'
import { openURL } from 'expo-linking'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { AppAddressLink } from '../../components/app-address-link'
import { formatError } from '../../utils/format-error'
import { useNetwork } from '../network/use-network'
import { useLeaseQuery, useRiderRecordRentQuery } from './data-access/use-lease-query'
import { useMintInfo } from './data-access/use-mint-info'
import { useConfigQuery } from './data-access/use-registry-query'
import { useZipmotorProgram } from './data-access/use-zipmotor-program'
import {
  canClaimTitle,
  canCloseLease,
  canExpireOffer,
  canMarkDefault,
  canReclaimTitle,
  canSetImmobilized,
  formatCountdown,
  formatDuration,
  formatUnits,
  installmentCount,
  titleState,
} from './lease-utils'
import { Button, Card, ImmobilizedBadge, StatusBadge } from './zipmotor-ui'

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <View className="items-center flex-1">
      <Text className="text-lg font-bold text-gray-800 dark:text-white">{value}</Text>
      <Text className="text-xs text-gray-500 dark:text-gray-400">{label}</Text>
    </View>
  )
}

function Term({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between gap-3 mb-1">
      <Text className="text-gray-500 dark:text-gray-400">{label}</Text>
      <Text className="text-gray-800 dark:text-white font-semibold flex-1 text-right">{value}</Text>
    </View>
  )
}

const Note = ({ children }: { children: string }) => (
  <Text className="text-xs text-gray-500 text-center">{children}</Text>
)

// One lease: terms while Offered, then progress, due time, status, rider record, and the actions
// the connected wallet may take. Actions are gated by the same rules as the program.
export function LeaseCard({ leaseAddress }: { leaseAddress: Address }) {
  const { getExplorerUrl } = useNetwork()
  const { account } = useMobileWallet()
  const query = useLeaseQuery(leaseAddress)
  const mintInfo = useMintInfo(query.data?.lease.mint)
  const config = useConfigQuery()
  const {
    payMutation,
    markDefaultMutation,
    acceptMutation,
    declineOfferMutation,
    cancelOfferMutation,
    expireOfferMutation,
    claimTitleMutation,
    reclaimTitleMutation,
    closeLeaseMutation,
    setImmobilizedMutation,
  } = useZipmotorProgram()
  const mutations = [
    payMutation,
    markDefaultMutation,
    acceptMutation,
    declineOfferMutation,
    cancelOfferMutation,
    expireOfferMutation,
    claimTitleMutation,
    reclaimTitleMutation,
    closeLeaseMutation,
    setImmobilizedMutation,
  ]
  const isRider = !!account && account.address === query.data?.lease.rider
  const offered = query.data?.lease.status === LeaseStatus.Offered
  const rent = useRiderRecordRentQuery(offered && isRider && query.data?.record === null)
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))

  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000)
    return () => clearInterval(id)
  }, [])

  const data = query.data
  const error = mintInfo.error ?? mutations.find((m) => m.error)?.error
  const lastSignature = mutations.find((m) => m.data)?.data
  const isBusy = mutations.some((m) => m.isPending)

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
        <Text className="text-gray-500">
          {cancelOfferMutation.isSuccess
            ? 'Offer cancelled. The lease rent was refunded and the VIN is free again.'
            : declineOfferMutation.isSuccess
              ? 'Offer declined. The VIN is free again.'
              : expireOfferMutation.isSuccess
                ? 'Offer expired. The rent went back to the lender and the VIN is free again.'
                : closeLeaseMutation.isSuccess
                  ? 'Lease closed. The rent was refunded and the VIN is free again.'
                  : 'No lease found for this bike.'}
        </Text>
      </Card>
    )

  const { lease, record } = data
  const isFinancier = !!account && account.address === lease.financier
  const decimals = mintInfo.data?.decimals ?? 0
  const fmt = (v: bigint) => formatUnits(v, decimals)
  // Terms are only shown in token units; base units would misstate the price by 10^decimals.
  const amount = (v: bigint) =>
    mintInfo.data ? `${fmt(v)} tokens` : mintInfo.isError ? `${v.toString()} base units` : '...'
  const pct = lease.price > 0n ? Number((lease.paid * 10000n) / lease.price) / 100 : 0
  const completed = lease.status === LeaseStatus.Completed
  const repossessed = lease.status === LeaseStatus.Repossessed
  const defaulted = lease.status === LeaseStatus.Defaulted
  const dueIn = Number(lease.nextDueTs) - now
  const defaultable = canMarkDefault(lease, now)
  const lockable = canSetImmobilized(lease, now)
  const closable = canCloseLease(lease)
  const claimable = canClaimTitle(lease)
  const reclaimable = canReclaimTitle(lease, now)
  const ttl = config.data?.offerTtlSecs
  const expiresIn = ttl === undefined ? null : Number(lease.offeredAt + ttl) - now
  const expirable = ttl !== undefined && canExpireOffer(lease, ttl, now)
  const nextAmount = lease.installment < lease.price - lease.paid ? lease.installment : lease.price - lease.paid
  const params = { lease, address: leaseAddress }

  return (
    <Card title={offered ? 'Lease offer' : 'Lease'}>
      <View className="flex-row items-center justify-between mb-3 gap-2">
        <Text className="text-gray-600 dark:text-gray-400 flex-1">
          {offered ? 'Offered, waiting for the rider to accept' : `${fmt(lease.paid)} / ${fmt(lease.price)}`}
        </Text>
        <StatusBadge status={lease.status} />
      </View>
      {lease.immobilized ? (
        <View className="mb-3 gap-1">
          <ImmobilizedBadge />
          <Text className="text-xs text-gray-500 dark:text-gray-400">
            The financier asked the bike&apos;s tracker to lock it. Nothing on chain stops the bike. Any payment clears
            it.
          </Text>
        </View>
      ) : null}

      {offered ? (
        <View className="mb-4 border border-amber-300 dark:border-amber-700 rounded-xl p-3">
          <Term label="Price" value={amount(lease.price)} />
          <Term
            label="Installment"
            value={`${amount(lease.installment)} every ${formatDuration(Number(lease.periodSecs))}`}
          />
          <Term label="Payments" value={installmentCount(lease.price, lease.installment).toString()} />
          <Term label="Grace" value={`${formatDuration(Number(lease.graceSecs))} after each due date`} />
          <Term label="First due" value={`${formatDuration(Number(lease.periodSecs))} after accepting`} />
          <Term
            label="Offer expires"
            value={
              expiresIn === null
                ? config.isError
                  ? 'unknown'
                  : '...'
                : expirable
                  ? `${formatDuration(expiresIn)} ago`
                  : formatCountdown(expiresIn)
            }
          />
          <View className="mt-2">
            <AppAddressLink address={lease.mint} label="Mint" />
            <AppAddressLink address={lease.financier} label="Financier" />
          </View>
        </View>
      ) : (
        <>
          <View className="h-3 bg-gray-200 dark:bg-gray-800 rounded-full overflow-hidden mb-1">
            <View className="h-3 bg-green-500" style={{ width: `${pct}%` }} />
          </View>
          <Text className="text-xs text-gray-500 dark:text-gray-400 mb-4">{pct.toFixed(0)}% paid</Text>
          {completed ? (
            <Text className="text-blue-600 dark:text-blue-400 font-semibold mb-4">
              Fully paid on-chain.{' '}
              {lease.titleInEscrow ? 'The title token is ready to claim.' : "The title token is in the rider's wallet."}
            </Text>
          ) : repossessed ? (
            <Text className="text-gray-700 dark:text-gray-300 font-semibold mb-4">
              Repossessed: the title token went back to the lender. The rider record keeps the default.
            </Text>
          ) : (
            <Text className="text-gray-700 dark:text-gray-300 mb-4">
              Next {fmt(nextAmount)} due {formatCountdown(dueIn)}
              {'\n'}
              <Text className="text-xs text-gray-500">
                ({new Date(Number(lease.nextDueTs) * 1000).toLocaleString()}, grace{' '}
                {formatDuration(Number(lease.graceSecs))})
              </Text>
            </Text>
          )}
        </>
      )}

      <View className="mb-4 border border-gray-200 dark:border-gray-800 rounded-xl p-3">
        <Term label="Title token" value={titleState(lease)} />
        <AppAddressLink address={lease.titleMint} label="Title mint" />
        <Text className="text-xs text-gray-500 dark:text-gray-400 mt-1">
          The title token moves to the rider&apos;s wallet on payoff. What that token means legally depends on the
          operator&apos;s agreement.
        </Text>
      </View>

      {record ? (
        <View className="flex-row mb-4 border-t border-gray-200 dark:border-gray-800 pt-3">
          <Stat label="on time" value={record.onTime} />
          <Stat label="late" value={record.late} />
          <Stat label="defaults" value={record.defaults} />
          {/* not record.totalPaid: it sums raw amounts across mints with different decimals */}
          <Stat label="completed" value={record.leasesCompleted} />
        </View>
      ) : (
        <Text className="text-xs text-gray-500 dark:text-gray-400 mb-4">
          No rider record yet. It is created when the rider accepts their first lease.
        </Text>
      )}

      <View className="mb-3">
        <AppAddressLink address={leaseAddress} label="Lease" />
        <AppAddressLink address={lease.rider} label="Rider" />
        {offered ? null : <AppAddressLink address={lease.financier} label="Financier" />}
      </View>

      <View className="gap-2">
        {offered && isRider ? (
          <>
            <Button
              label="Accept these terms"
              disabled={!mintInfo.data || isBusy}
              busy={acceptMutation.isPending}
              onPress={() => acceptMutation.mutate(params)}
            />
            <Button
              label="Decline"
              tone="blue"
              disabled={isBusy}
              busy={declineOfferMutation.isPending}
              onPress={() => declineOfferMutation.mutate(params)}
            />
            <Note>Declining frees the bike&apos;s VIN and costs only the network fee.</Note>
            <Note>
              {record
                ? 'Your rider record already exists, so accepting costs only the network fee.'
                : rent.data !== undefined
                  ? `Accepting creates your rider record: ${formatUnits(rent.data, 9)} SOL rent, once, plus the network fee.`
                  : 'Accepting creates your rider record, which costs a small one-time SOL rent plus the network fee.'}
            </Note>
          </>
        ) : null}
        {offered && expirable && isRider ? (
          <Note>
            This offer is past its expiry. You can still accept it until someone expires it, and anyone may do so at any
            moment.
          </Note>
        ) : null}
        {offered && expirable && account ? (
          <>
            <Button
              label="Expire offer"
              tone="blue"
              disabled={isBusy}
              busy={expireOfferMutation.isPending}
              onPress={() => expireOfferMutation.mutate(params)}
            />
            <Note>Anyone may expire a stale offer. The rent goes back to the lender and the VIN is freed.</Note>
          </>
        ) : null}
        {offered && isFinancier ? (
          <>
            <Note>Share the lease address or VIN with the rider so they can review and accept.</Note>
            <Button
              label="Cancel offer"
              tone="red"
              disabled={isBusy}
              busy={cancelOfferMutation.isPending}
              onPress={() => cancelOfferMutation.mutate(params)}
            />
            <Note>Closes the lease, refunds its rent to you and frees the VIN.</Note>
          </>
        ) : null}

        <Button
          label={`Pay installment${completed || offered ? '' : ` (${fmt(nextAmount)})`}`}
          disabled={completed || offered || repossessed || !mintInfo.data || isBusy}
          busy={payMutation.isPending}
          onPress={() => payMutation.mutate(params)}
        />
        <Button
          label="Mark default"
          tone="red"
          disabled={!defaultable || isBusy}
          busy={markDefaultMutation.isPending}
          onPress={() => markDefaultMutation.mutate(params)}
        />
        {offered ? <Note>Payments and defaults start once the rider accepts.</Note> : null}
        {!defaultable && lease.status === LeaseStatus.Active ? (
          <Note>Mark default unlocks after due time plus grace.</Note>
        ) : null}

        {isFinancier && lease.immobilized ? (
          <Button
            label="Release lock"
            tone="blue"
            disabled={isBusy}
            busy={setImmobilizedMutation.isPending}
            onPress={() => setImmobilizedMutation.mutate({ ...params, value: false })}
          />
        ) : null}
        {isFinancier && !lease.immobilized && !offered && !completed && !repossessed ? (
          <>
            <Button
              label="Set immobilized"
              tone="red"
              disabled={!lockable || isBusy}
              busy={setImmobilizedMutation.isPending}
              onPress={() => setImmobilizedMutation.mutate({ ...params, value: true })}
            />
            <Note>
              {lockable
                ? "Records a lock request for the bike's tracker; nothing on chain stops the bike. Any payment clears it."
                : 'Allowed once the lease is defaulted or past due plus grace. Any payment clears it.'}
            </Note>
          </>
        ) : null}
        {claimable && account ? (
          <>
            <Button
              label="Claim title"
              disabled={isBusy}
              busy={claimTitleMutation.isPending}
              onPress={() => claimTitleMutation.mutate(params)}
            />
            <Note>
              {isRider
                ? 'Sends the title token to your wallet. You pay the rent for your title token account if it does not exist yet.'
                : "Anyone may send this. The title token goes to the rider's wallet only; you pay the rent for their title token account if it does not exist yet."}
            </Note>
          </>
        ) : null}
        {isFinancier && defaulted ? (
          <>
            <Button
              label="Reclaim title"
              tone="red"
              disabled={!reclaimable || isBusy}
              busy={reclaimTitleMutation.isPending}
              onPress={() => reclaimTitleMutation.mutate(params)}
            />
            <Note>
              {reclaimable
                ? 'Marks the lease Repossessed and returns the title token to you. The rider can no longer cure; their record keeps the default. Any lock request is cleared.'
                : 'Allowed one period after due plus grace, so the rider has time to cure. The rider can no longer cure after this; their record keeps the default.'}
            </Note>
          </>
        ) : null}
        {isFinancier && (completed || repossessed || defaulted) ? (
          <>
            <Button
              label="Close lease"
              tone="red"
              disabled={!closable || isBusy}
              busy={closeLeaseMutation.isPending}
              onPress={() => closeLeaseMutation.mutate(params)}
            />
            <Note>
              {defaulted
                ? 'A defaulted lease cannot be closed directly: reclaim the title first.'
                : lease.titleInEscrow
                  ? 'The title must leave escrow first: claim it to the rider.'
                  : 'Refunds the lease rent and frees the VIN. The rider record keeps its history.'}
            </Note>
          </>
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
