import {
  findRiderRecordPda,
  getAcceptLeaseInstructionAsync,
  getCancelOfferInstruction,
  getCloseLeaseInstruction,
  getCreateLeaseInstructionAsync,
  getDeclineOfferInstruction,
  getExpireOfferInstructionAsync,
  getMarkDefaultInstruction,
  getPayInstallmentInstruction,
  getSetImmobilizedInstruction,
  type Lease,
} from '@project/anchor'
import {
  appendTransactionMessageInstruction,
  assertIsTransactionMessageWithSingleSendingSigner,
  createTransactionMessage,
  getBase58Decoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signAndSendTransactionMessageWithSigners,
  signature,
  type Address,
  type Instruction,
  type TransactionSigner,
} from '@solana/kit'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { AppState } from 'react-native'
import {
  createRecentSignatureConfirmationPromiseFactory,
  getTimeoutPromise,
  waitForRecentTransactionConfirmationUntilTimeout,
} from '@solana/transaction-confirmation'
import { paymentAccountsProblem } from '../lease-utils'
import { findAta, findLeaseAddress, vinToHash } from './zipmotor-accounts'

type LeaseParams = { lease: Lease; address: Address }

export type CreateLeaseParams = {
  vin: string
  rider: Address
  mint: Address
  price: bigint
  installment: bigint
  periodSecs: bigint
  graceSecs: bigint
}

// Sends instructions from the generated program client through the wallet with
// Mobile Wallet Adapter. The wallet's sending signer must be the only signer in
// the transaction, so the same instance is used as fee payer and passed to the
// instruction builders.
export function useZipmotorProgram() {
  const { account, chain, client, getTransactionSigner } = useMobileWallet()
  const queryClient = useQueryClient()

  async function sendInstruction(createInstruction: (signer: TransactionSigner) => Promise<Instruction>) {
    if (!account) {
      throw new Error('Wallet not connected')
    }
    const {
      context: { slot: minContextSlot },
      value: latestBlockhash,
    } = await client.rpc.getLatestBlockhash().send()

    const signer = getTransactionSigner(account.address, minContextSlot)
    const instruction = await createInstruction(signer)

    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (message) => setTransactionMessageFeePayerSigner(signer, message),
      (message) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, message),
      (message) => appendTransactionMessageInstruction(instruction, message),
    )
    assertIsTransactionMessageWithSingleSendingSigner(message)

    const signatureBytes = await signAndSendTransactionMessageWithSigners(message)
    const transactionSignature = signature(getBase58Decoder().decode(signatureBytes))

    // Android blocks network access while the wallet is in front, so wait until this app is back.
    if (AppState.currentState !== 'active') {
      await new Promise<void>((resolve) => {
        const subscription = AppState.addEventListener('change', (state) => {
          if (state === 'active') {
            subscription.remove()
            resolve()
          }
        })
      })
    }
    // The wallet submits the transaction, so wait until the cluster confirms it.
    await waitForRecentTransactionConfirmationUntilTimeout({
      commitment: 'confirmed',
      getRecentSignatureConfirmationPromise: createRecentSignatureConfirmationPromiseFactory(client),
      getTimeoutPromise,
      signature: transactionSignature,
    })
    return transactionSignature
  }

  async function tokenProgramOf(mint: Address) {
    const { value } = await client.rpc.getAccountInfo(mint, { encoding: 'base64' }).send()
    if (!value) throw new Error('Mint account not found on this network')
    return value.owner
  }

  // Refresh even when a mutation fails: the wallet may have submitted the
  // transaction after the app stopped waiting for it.
  const onSettled = () =>
    Promise.all(
      ['lease', 'leases', 'credit-report'].map((key) => queryClient.invalidateQueries({ queryKey: [key, chain] })),
    )

  return {
    createLeaseMutation: useMutation({
      mutationFn: async (p: CreateLeaseParams) => {
        const sig = await sendInstruction((financier) =>
          getCreateLeaseInstructionAsync({
            financier,
            rider: p.rider,
            mint: p.mint,
            vinHash: vinToHash(p.vin),
            price: p.price,
            installment: p.installment,
            periodSecs: p.periodSecs,
            graceSecs: p.graceSecs,
          }),
        )
        return { signature: sig, lease: await findLeaseAddress(p.vin) }
      },
      onSettled,
    }),
    payMutation: useMutation({
      mutationFn: async ({ lease, address: leaseAddress }: LeaseParams) => {
        if (!account) throw new Error('Wallet not connected')
        const tokenProgram = await tokenProgramOf(lease.mint)
        const [riderRecord] = await findRiderRecordPda({ rider: lease.rider })
        const payerToken = await findAta(account.address, lease.mint, tokenProgram)
        const financierToken = await findAta(lease.financier, lease.mint, tokenProgram)
        // Check before opening the wallet. Creating the payer's account here would not help: a new
        // account holds no tokens, so the transfer would still fail and revert it. The lender's
        // account is theirs to create.
        const { value } = await client.rpc
          .getMultipleAccounts([payerToken, financierToken], { encoding: 'base64' })
          .send()
        const balance = value[0]
          ? BigInt((await client.rpc.getTokenAccountBalance(payerToken).send()).value.amount)
          : 0n
        const remaining = lease.price - lease.paid
        const problem = paymentAccountsProblem({
          payerAccount: !!value[0],
          financierAccount: !!value[1],
          payerBalance: balance,
          amount: lease.installment < remaining ? lease.installment : remaining,
        })
        if (problem) throw new Error(problem)
        return sendInstruction(async (payer) =>
          getPayInstallmentInstruction({
            payer,
            lease: leaseAddress,
            riderRecord,
            mint: lease.mint,
            payerToken,
            financierToken,
            tokenProgram,
          }),
        )
      },
      onSettled,
    }),
    markDefaultMutation: useMutation({
      mutationFn: async ({ lease, address: leaseAddress }: LeaseParams) => {
        const [riderRecord] = await findRiderRecordPda({ rider: lease.rider })
        return sendInstruction(async (caller) =>
          getMarkDefaultInstruction({ caller, lease: leaseAddress, riderRecord }),
        )
      },
      onSettled,
    }),
    // The terms come from the same Lease the rider was shown; the program rejects them if the
    // offer on chain differs (TermsMismatch).
    acceptMutation: useMutation({
      mutationFn: ({ lease, address: leaseAddress }: LeaseParams) =>
        sendInstruction((rider) =>
          getAcceptLeaseInstructionAsync({
            rider,
            financier: lease.financier,
            mint: lease.mint,
            lease: leaseAddress,
            price: lease.price,
            installment: lease.installment,
            periodSecs: lease.periodSecs,
            graceSecs: lease.graceSecs,
          }),
        ),
      onSettled,
    }),
    cancelOfferMutation: useMutation({
      mutationFn: ({ address: leaseAddress }: LeaseParams) =>
        sendInstruction(async (financier) => getCancelOfferInstruction({ financier, lease: leaseAddress })),
      onSettled,
    }),
    declineOfferMutation: useMutation({
      mutationFn: ({ lease, address: leaseAddress }: LeaseParams) =>
        sendInstruction(async (rider) =>
          getDeclineOfferInstruction({ rider, financier: lease.financier, lease: leaseAddress }),
        ),
      onSettled,
    }),
    // Permissionless; the program sends the lease rent back to the financier.
    expireOfferMutation: useMutation({
      mutationFn: ({ lease, address: leaseAddress }: LeaseParams) =>
        sendInstruction((caller) =>
          getExpireOfferInstructionAsync({ caller, financier: lease.financier, lease: leaseAddress }),
        ),
      onSettled,
    }),
    closeLeaseMutation: useMutation({
      mutationFn: ({ address: leaseAddress }: LeaseParams) =>
        sendInstruction(async (financier) => getCloseLeaseInstruction({ financier, lease: leaseAddress })),
      onSettled,
    }),
    setImmobilizedMutation: useMutation({
      mutationFn: ({ address: leaseAddress, value }: LeaseParams & { value: boolean }) =>
        sendInstruction(async (financier) => getSetImmobilizedInstruction({ financier, lease: leaseAddress, value })),
      onSettled,
    }),
  }
}
