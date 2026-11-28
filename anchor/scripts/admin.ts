// Admin CLI for the zipmotor config, financier registry and mint allowlist.
// Signs with the Solana CLI wallet (~/.config/solana/id.json). Run: npm run admin -- <command> [args]
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  address,
  appendTransactionMessageInstruction,
  assertIsTransactionWithBlockhashLifetime,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  createTransactionMessage,
  getAddressEncoder,
  getProgramDerivedAddress,
  getSignatureFromTransaction,
  pipe,
  sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Instruction,
} from '@solana/kit'
import {
  fetchMaybeConfig,
  findConfigPda,
  getAllowMintInstructionAsync,
  getDisallowMintInstructionAsync,
  getInitConfigInstructionAsync,
  getRegisterFinancierInstructionAsync,
  getRevokeFinancierInstructionAsync,
  ZIPMOTOR_PROGRAM_ADDRESS,
} from '../src'

const USAGE = `Usage: npm run admin -- <command> [args]

  init-config <min_period_secs> <min_grace_secs> <max_installments> <offer_ttl_secs>
                                 once per program; the CLI wallet must be the upgrade authority
                                 (devnet demo: init-config 10 0 520 86400)
  show-config
  register-financier <pubkey>
  revoke-financier <pubkey>
  allow-mint <mint>
  disallow-mint <mint>

Env: ANCHOR_PROVIDER_URL (default https://api.devnet.solana.com), ADMIN_KEYPAIR (default CLI wallet)`

const rpcUrl = process.env.ANCHOR_PROVIDER_URL ?? 'https://api.devnet.solana.com'
const rpc = createSolanaRpc(rpcUrl)
const rpcSubscriptions = createSolanaRpcSubscriptions(
  rpcUrl.replace('https', 'wss').replace('http', 'ws').replace(':8899', ':8900'),
)
const sendAndConfirm = sendAndConfirmTransactionFactory({ rpc, rpcSubscriptions })

async function main([cmd, ...args]: string[]) {
  if (!cmd) return console.log(USAGE)
  const keyFile = process.env.ADMIN_KEYPAIR ?? join(homedir(), '.config/solana/id.json')
  const admin = await createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(keyFile, 'utf8'))))
  const send = async (ix: Instruction) => {
    const { value: blockhash } = await rpc.getLatestBlockhash().send()
    const tx = await signTransactionMessageWithSigners(
      pipe(
        createTransactionMessage({ version: 0 }),
        (m) => setTransactionMessageFeePayerSigner(admin, m),
        (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
        (m) => appendTransactionMessageInstruction(ix, m),
      ),
    )
    assertIsTransactionWithBlockhashLifetime(tx)
    await sendAndConfirm(tx, { commitment: 'confirmed' })
    console.log(`${cmd} ok: ${getSignatureFromTransaction(tx)}`)
  }
  const one = () => {
    if (args.length !== 1) throw new Error(`${cmd} takes exactly one address\n\n${USAGE}`)
    return address(args[0])
  }

  switch (cmd) {
    case 'init-config': {
      if (args.length !== 4) throw new Error(`init-config takes 4 values\n\n${USAGE}`)
      const [minPeriodSecs, minGraceSecs, offerTtlSecs] = [args[0], args[1], args[3]].map(BigInt)
      const maxInstallments = Number(args[2])
      const [programData] = await getProgramDerivedAddress({
        programAddress: address('BPFLoaderUpgradeab1e11111111111111111111111'),
        seeds: [getAddressEncoder().encode(ZIPMOTOR_PROGRAM_ADDRESS)],
      })
      return send(
        await getInitConfigInstructionAsync({
          admin,
          programData,
          minPeriodSecs,
          minGraceSecs,
          maxInstallments,
          offerTtlSecs,
        }),
      )
    }
    case 'show-config': {
      const config = await fetchMaybeConfig(rpc, (await findConfigPda())[0])
      return console.log(config.exists ? config.data : 'no config yet: run init-config')
    }
    case 'register-financier':
      return send(await getRegisterFinancierInstructionAsync({ admin, financier: one() }))
    case 'revoke-financier':
      return send(await getRevokeFinancierInstructionAsync({ admin, financier: one() }))
    case 'allow-mint':
      return send(await getAllowMintInstructionAsync({ admin, mint: one() }))
    case 'disallow-mint':
      return send(await getDisallowMintInstructionAsync({ admin, mint: one() }))
    default:
      throw new Error(`unknown command ${cmd}\n\n${USAGE}`)
  }
}

main(process.argv.slice(2)).then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  },
)
