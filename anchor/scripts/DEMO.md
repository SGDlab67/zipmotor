# Zipmotor devnet demo (recording guide)

Program: `EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq` on Solana devnet. Explorer: https://explorer.solana.com/address/EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq?cluster=devnet

The script (`anchor/scripts/demo.ts`) uses the generated Codama client and the same transaction and token-account setup as `anchor/tests/zipmotor.test.ts`. A full run takes about 80 seconds and spends about 0.2 devnet SOL from the CLI wallet.

The program on devnet must be the build with `init_config` (config, financier registry, mint allowlist). Lease accounts created by earlier builds no longer deserialize (`immobilized` and `offered_at` were appended and a status variant added), which only affects old demo data.

The CLI wallet must be the program's upgrade authority: it creates the config once and, as admin, registers the demo's fresh financier and allowlists its fresh mint on every run.

## Before recording (once)

```bash
cd /Users/stebit/Github/zipmotor/zipmotor
solana address                  # the funding wallet
solana balance -u devnet        # want at least 0.5 SOL
solana airdrop 1 -u devnet      # only if short; the faucet rate-limits, retry later rather than looping
npm run admin -- show-config    # "no config yet"? then, once per deploy:
npm run admin -- init-config 10 0 520 86400   # min period 10s, min grace 0s, max 520 installments, offers expire after 1 day
```

The demo uses a 20s period and 5s grace, so `min_period_secs` must be <= 20 and `min_grace_secs` <= 5. Run `npm run admin` with no arguments for every admin command.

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

| Output on screen                                                                 | Instruction                        | What it proves                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `keys in ...`, financier and rider addresses                                     | none                               | Fresh keypairs every run, funded from the CLI wallet. No state carries over.                                                                                                                                                                                                                                                 |
| `mint ... (6 decimals), 10 minted to rider`                                      | none (spl-token)                   | A test stablecoin exists and the rider holds a balance. Both token accounts exist.                                                                                                                                                                                                                                           |
| `register_financier`, `allow_mint`                                               | `register_financier`, `allow_mint` | The admin (CLI wallet) lets the fresh financier open offers and allowlists the fresh mint. Without both, `create_lease` is rejected: no anonymous VIN squatting, no record farming with throwaway keys or mints.                                                                                                             |
| `create_lease A (offer)` and `lease A offered {...}`                             | `create_lease`                     | The financier offers a 3 USDC lease on a bike (VIN hash) with a 1 USDC installment, 20s period, 5s grace. Status `Offered`, `nextDueTs` 0. Nothing is written for the rider yet: no one can attach a history to a wallet that never signed. The Lease PDA is derived from the VIN hash, so one bike can only have one lease. |
| `accept_lease A` and `lease A accepted {...}`                                    | `accept_lease`                     | The rider signs, restating the terms. Status `Active`, first due date is one period from now. The rider pays rent for their own rider record, created here.                                                                                                                                                                  |
| `pay_installment A #1` and `after payment 1`                                     | `pay_installment`                  | The rider pays on time. Tokens move rider to financier, `paid` goes to 1000000, `nextDueTs` moves forward by one period, rider record shows `onTime: 1`.                                                                                                                                                                     |
| `pay_installment A #2` and `after payment 2`                                     | `pay_installment`                  | Same again: `paid` 2000000, `onTime: 2`, `totalPaid` 2000000.                                                                                                                                                                                                                                                                |
| `create_lease B (offer)`, `accept_lease B`                                       | `create_lease`, `accept_lease`     | A second bike (different VIN) for the same rider. The rider record is shared across leases.                                                                                                                                                                                                                                  |
| `mark_default before due+grace: rejected as expected`                            | `mark_default`                     | Anyone calling mark_default early is refused. Defaults cannot be forced before the grace window ends.                                                                                                                                                                                                                        |
| `waiting 33s ...`                                                                | none                               | Lease B is left unpaid past due plus grace. Good spot for narration.                                                                                                                                                                                                                                                         |
| `mark_default B`, `set_immobilized B true` and `lease B defaulted + immobilized` | `mark_default`, `set_immobilized`  | A third wallet flips the lease to `Defaulted` (`defaults: 1`), then the financier raises the lock signal (`immobilized: true`). This is a flag for an external tracker on the bike, not on-chain enforcement.                                                                                                                |
| `pay_installment B (late, cures)` and `lease B cured`                            | `pay_installment`                  | The rider pays late. The lease is `Active` again, `immobilized` is cleared automatically, the due date is re-anchored a full period from now. Record: `onTime: 2, late: 1, defaults: 1`.                                                                                                                                     |
| `create_lease C (offer)`, `cancel_offer C`                                       | `create_lease`, `cancel_offer`     | The financier withdraws an offer the rider never accepted. The lease account is closed, its rent goes back to the financier, and the VIN is free for a new lease.                                                                                                                                                            |
| `Signatures:` block                                                              | none                               | Every transaction with its Explorer link. Open one or two in the browser to show them on chain. Each instruction also emits an event (`LeaseOffered`, `InstallmentPaid`, ...) carrying the financier and mint, visible under the transaction's program logs.                                                                 |

The test run ends with `1 passed`. Any failed assertion fails the run.

## Rehearsing locally

The same script runs against a local validator, with no devnet SOL:

```bash
cd /Users/stebit/Github/zipmotor/zipmotor/anchor && anchor build
solana-test-validator --reset --quiet --ledger "$(mktemp -d)" \
  --upgradeable-program EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq target/deploy/zipmotor.so "$(solana address)" &
solana airdrop 100 -u http://127.0.0.1:8899
cd .. && export ANCHOR_PROVIDER_URL=http://127.0.0.1:8899
npm run admin -- init-config 10 0 520 86400
npm run demo:devnet
```

## Not covered here

Completing a lease, the lock rules on Active leases, wrong-signer and wrong-terms rejections (all covered by `anchor/tests/*.test.ts`, run with `npm run test:local`).
