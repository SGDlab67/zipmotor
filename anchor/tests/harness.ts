import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import {
  appendTransactionMessageInstructions,
  assertIsTransactionWithBlockhashLifetime,
  address,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  getAddressEncoder,
  getBase64Encoder,
  getProgramDerivedAddress,
  getSignatureFromTransaction,
  pipe,
  sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type Instruction,
  type KeyPairSigner,
  type Signature,
} from '@solana/kit'
import {
  fetchMaybeConfig,
  findAllowedMintPda,
  findConfigPda,
  findRegisteredFinancierPda,
  getAllowMintInstructionAsync,
  getInitConfigInstructionAsync,
  getRegisterFinancierInstructionAsync,
  ZIPMOTOR_PROGRAM_ADDRESS,
} from '../src'

// Shared by the integration tests. Default is a local validator (npm run test:local);
// point ANCHOR_PROVIDER_URL elsewhere to run against another cluster.
export const rpcUrl = process.env.ANCHOR_PROVIDER_URL ?? 'http://127.0.0.1:8899'
export const rpc = createSolanaRpc(rpcUrl)
// solana-test-validator serves websockets on rpc port + 1.
const wsUrl = rpcUrl.replace('https', 'wss').replace('http', 'ws').replace(':8899', ':8900')
const rpcSubscriptions = createSolanaRpcSubscriptions(wsUrl)
const sendAndConfirm = sendAndConfirmTransactionFactory({ rpc, rpcSubscriptions })

export const sh = (cmd: string) => execSync(`${cmd} --url ${rpcUrl}`, { encoding: 'utf8', stdio: 'pipe' })
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Other signers ride on the instruction's account metas, so only the fee payer is passed.
// An array sends several instructions in one transaction.
export async function send(instruction: Instruction | Instruction[], payer: KeyPairSigner): Promise<Signature> {
  const { value: blockhash } = await rpc.getLatestBlockhash().send()
  const tx = await signTransactionMessageWithSigners(
    pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(payer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
      (m) => appendTransactionMessageInstructions([instruction].flat(), m),
    ),
  )
  assertIsTransactionWithBlockhashLifetime(tx)
  await sendAndConfirm(tx, { commitment: 'confirmed', skipPreflight: false })
  return getSignatureFromTransaction(tx)
}

// Custom program error code of a failed send (Anchor: 6000 + index, constraints 2000-2999), or
// undefined if it failed some other way.
export async function errorCode(p: Promise<unknown>): Promise<number | undefined> {
  try {
    await p
  } catch (e) {
    for (let c: unknown = e; c; c = (c as { cause?: unknown }).cause) {
      const code = (c as { context?: { code?: unknown } }).context?.code
      if (typeof code === 'number') return code
    }
    return undefined
  }
  throw new Error('expected the transaction to fail')
}

// Raw event payloads (discriminator + Borsh data) from a confirmed transaction's logs.
export async function eventData(signature: Signature): Promise<Uint8Array[]> {
  const tx = await rpc
    .getTransaction(signature, { commitment: 'confirmed', encoding: 'json', maxSupportedTransactionVersion: 0 })
    .send()
  return (tx?.meta?.logMessages ?? [])
    .filter((l) => l.startsWith('Program data: '))
    .map((l) => Uint8Array.from(getBase64Encoder().encode(l.slice('Program data: '.length))))
}

// Funds fresh signers from the CLI wallet and creates a 6-decimal mint.
export function fund(...signers: KeyPairSigner[]) {
  for (const s of signers) sh(`solana transfer ${s.address} 0.05 --allow-unfunded-recipient`)
}
export const createMint = () => sh('spl-token create-token --decimals 6').match(/Address:\s+(\w+)/)![1] as Address
export const createAta = (mint: Address, owner: Address) =>
  sh(`spl-token create-account ${mint} --owner ${owner} --fee-payer ${process.env.HOME}/.config/solana/id.json`).match(
    /Creating account (\w+)/,
  )![1] as Address

export const createMint2022 = (flags = '') =>
  sh(`spl-token create-token --program-2022 --decimals 6 ${flags}`).match(/Address:\s+(\w+)/)![1] as Address

// The CLI wallet is the upgrade authority under npm run test:local, so it is also the admin.
export const admin = await createKeyPairSignerFromBytes(
  Uint8Array.from(JSON.parse(readFileSync(`${process.env.HOME}/.config/solana/id.json`, 'utf8'))),
)
// Small values so the tests can hit every bound quickly.
export const TEST_CONFIG = { minPeriodSecs: 1n, minGraceSecs: 0n, maxInstallments: 50, offerTtlSecs: 6n }

export async function programDataAddress() {
  const [pda] = await getProgramDerivedAddress({
    programAddress: address('BPFLoaderUpgradeab1e11111111111111111111111'),
    seeds: [getAddressEncoder().encode(ZIPMOTOR_PROGRAM_ADDRESS)],
  })
  return pda
}

export const initConfigInstruction = async (signer: KeyPairSigner, values = TEST_CONFIG) =>
  getInitConfigInstructionAsync({ admin: signer, programData: await programDataAddress(), ...values })

// Idempotent, safe when several test files race to create the one config.
export async function ensureConfig() {
  const [config] = await findConfigPda()
  if ((await fetchMaybeConfig(rpc, config)).exists) return
  await send(await initConfigInstruction(admin), admin).catch(async (e) => {
    if (!(await fetchMaybeConfig(rpc, config)).exists) throw e
  })
}

export async function registerFinancier(...financiers: Address[]) {
  for (const financier of financiers) {
    const [pda] = await findRegisteredFinancierPda({ financier })
    if (!(await rpc.getAccountInfo(pda).send()).value)
      await send(await getRegisterFinancierInstructionAsync({ admin, financier }), admin)
  }
}

export async function allowMint(mint: Address) {
  const [pda] = await findAllowedMintPda({ mint })
  if (!(await rpc.getAccountInfo(pda).send()).value)
    await send(await getAllowMintInstructionAsync({ admin, mint }), admin)
  return mint
}

// A legacy SPL mint, allowlisted.
export const createAllowedMint = () => allowMint(createMint())

const TOKEN_2022 = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')
const ASSOCIATED_TOKEN = address('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')

// Token-2022 associated token account (the title vault when owner is the lease PDA).
export const findTitleVault = (owner: Address, titleMint: Address) =>
  getProgramDerivedAddress({
    programAddress: ASSOCIATED_TOKEN,
    seeds: [
      getAddressEncoder().encode(owner),
      getAddressEncoder().encode(TOKEN_2022),
      getAddressEncoder().encode(titleMint),
    ],
  })

// Sum of lamports held by the given accounts (0 for accounts that do not exist).
export async function balances(...accounts: Address[]) {
  let total = 0n
  for (const a of accounts) total += (await rpc.getBalance(a, { commitment: 'confirmed' }).send()).value
  return total
}

type Parsed = { parsed: { type: string; info: Record<string, unknown> } }
async function parsed(account: Address) {
  const { value } = await rpc.getAccountInfo(account, { commitment: 'confirmed', encoding: 'jsonParsed' }).send()
  return value ? (value.data as unknown as Parsed).parsed : null
}
// Token account as the RPC parses it: owner, mint, amount (bigint), or null when closed.
export async function tokenAccount(account: Address) {
  const p = await parsed(account)
  if (!p) return null
  const info = p.info as { owner: Address; mint: Address; tokenAmount: { amount: string } }
  return { owner: info.owner, mint: info.mint, amount: BigInt(info.tokenAmount.amount) }
}
export async function mintInfo(mint: Address) {
  const p = await parsed(mint)
  if (!p) return null
  const info = p.info as {
    supply: string
    decimals: number
    mintAuthority: string | null
    freezeAuthority: string | null
    extensions?: { extension: string; state: Record<string, unknown> }[]
  }
  return { ...info, supply: BigInt(info.supply) }
}
