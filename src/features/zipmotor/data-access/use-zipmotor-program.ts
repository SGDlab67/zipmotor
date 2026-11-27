import {
  findRiderRecordPda,
  getCreateLeaseInstructionAsync,
  getMarkDefaultInstruction,
  getPayInstallmentInstruction,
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
import { findAta, findLeaseAddress, vinToHash } from './zipmotor-accounts'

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
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['lease', chain] }),
      queryClient.invalidateQueries({ queryKey: ['leases', chain] }),
    ])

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
      mutationFn: async ({ lease, address: leaseAddress }: { lease: Lease; address: Address }) => {
        const tokenProgram = await tokenProgramOf(lease.mint)
        const [riderRecord] = await findRiderRecordPda({ rider: lease.rider })
        return sendInstruction(async (payer) =>
          getPayInstallmentInstruction({
            payer,
            lease: leaseAddress,
            riderRecord,
            mint: lease.mint,
            payerToken: await findAta(payer.address, lease.mint, tokenProgram),
            financierToken: await findAta(lease.financier, lease.mint, tokenProgram),
            tokenProgram,
          }),
        )
      },
      onSettled,
    }),
    markDefaultMutation: useMutation({
      mutationFn: async ({ lease, address: leaseAddress }: { lease: Lease; address: Address }) => {
        const [riderRecord] = await findRiderRecordPda({ rider: lease.rider })
        return sendInstruction(async (caller) =>
          getMarkDefaultInstruction({ caller, lease: leaseAddress, riderRecord }),
        )
      },
      onSettled,
    }),
  }
}
