# Zipmotor devnet demo (recording guide)

Program: `EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq` on Solana devnet. Explorer: https://explorer.solana.com/address/EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq?cluster=devnet

The script (`anchor/scripts/demo.ts`) uses the generated Codama client and the same transaction and token-account setup as `anchor/tests/zipmotor.test.ts`. A full run takes about 70 seconds and spends about 0.2 devnet SOL from the CLI wallet.

## Before recording (once)

```bash
cd /Users/stebit/Github/zipmotor/zipmotor
solana address                  # the funding wallet
solana balance -u devnet        # want at least 0.5 SOL
solana airdrop 1 -u devnet      # only if short; the faucet rate-limits, retry later rather than looping
```

Needs `solana`, `solana-keygen` and `spl-token` on PATH.

## Commands, in order

```bash
cd /Users/stebit/Github/zipmotor/zipmotor
npm run demo:devnet
```

Optional env vars:

- `DEMO_KEYS_DIR`: where the fresh keypairs are written (default: system temp dir, `zipmotor-demo-keys`). Never inside the repo.
- `ANCHOR_PROVIDER_URL`: RPC URL (default: public devnet).

## What each step proves

| Output on screen | Instruction | What it proves |
| --- | --- | --- |
| `keys in ...`, financier and rider addresses | none | Fresh keypairs every run, funded from the CLI wallet. No state carries over. |
| `mint ... (6 decimals), 10 minted to rider` | none (spl-token) | A test stablecoin exists and the rider holds a balance. Both token accounts exist. |
| `create_lease A` and `lease A {...}` | `create_lease` | The financier opens a 3 USDC lease on a bike (VIN hash) with a 1 USDC installment, 20s period, 5s grace. Lease PDA is derived from the VIN hash, so one bike can only have one lease. Status `Active`, `paid` 0. |
| `pay_installment A #1` and `after payment 1` | `pay_installment` | The rider pays on time. Tokens move rider to financier, `paid` goes to 1000000, `nextDueTs` moves forward by one period, rider record shows `onTime: 1`. |
| `pay_installment A #2` and `after payment 2` | `pay_installment` | Same again: `paid` 2000000, `onTime: 2`, `totalPaid` 2000000. The on-chain payment history builds the rider's record. |
| `create_lease B` | `create_lease` | A second bike (different VIN) for the same rider. The rider record is shared across leases. |
| `mark_default before due+grace: rejected as expected` | `mark_default` | Anyone calling mark_default early is refused by the program. Defaults cannot be forced before the grace window ends. |
| `waiting 33s ...` | none | Lease B is left unpaid past due plus grace. Good spot for narration. |
| `mark_default B` and `lease B {...}` | `mark_default` | After the window, any caller (here a third wallet) flips the lease to `Defaulted`, and the rider record shows `defaults: 1` next to `onTime: 2`. |
| `Signatures:` block | none | Every transaction with its devnet Explorer link. Open one or two in the browser to show them on chain. |

The test run ends with `1 passed`. Any failed assertion fails the run.

## Not covered here

Late payments, curing a defaulted lease and completing a lease (all three covered by `anchor/tests/zipmotor.test.ts`, run with `npm run anchor:test`).
