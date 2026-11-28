# Zipmotor devnet demo (recording guide)

Program: `EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq` on Solana devnet. Explorer: https://explorer.solana.com/address/EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq?cluster=devnet

The script (`anchor/scripts/demo.ts`) uses the generated Codama client and the same transaction and token-account setup as `anchor/tests/zipmotor.test.ts`. A full run takes about 2 minutes and spends about 0.2 devnet SOL from the CLI wallet.

The program on devnet must be the build with `claim_title` (title token escrow). Lease accounts created by earlier builds no longer deserialize (`immobilized`, `offered_at`, `title_mint`, `title_in_escrow` were appended and two status variants added), which only affects old demo data.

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

| Output on screen                                                                                                                       | Instruction                        | What it proves                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `keys in ...`, financier and rider addresses                                                                                           | none                               | Fresh keypairs every run, funded from the CLI wallet. No state carries over.                                                                                                                                                                                                                                                                          |
| `mint ... (6 decimals), 10 minted to rider`                                                                                            | none (spl-token)                   | A test stablecoin exists and the rider holds a balance. Both token accounts exist.                                                                                                                                                                                                                                                                    |
| `register_financier`, `allow_mint`                                                                                                     | `register_financier`, `allow_mint` | The admin (CLI wallet) lets the fresh financier open offers and allowlists the fresh mint. Without both, `create_lease` is rejected: no anonymous VIN squatting, no record farming with throwaway keys or mints.                                                                                                                                      |
| `create_lease A (offer)`, `lease A offered {...}`, `title token ...: lease escrow holds 1, rider holds 0`                              | `create_lease`                     | The financier offers a 3 USDC lease on a bike (VIN hash), 1 USDC installments, 20s period, 5s grace. Status `Offered`. The same instruction mints the bike's title token: a fresh Token-2022 mint, supply 1, decimals 0, no mint or freeze authority, held in the lease's escrow vault (`titleInEscrow: true`). Nothing is written for the rider yet. |
| `accept_lease A` and `lease A accepted {...}`                                                                                          | `accept_lease`                     | The rider signs, restating the terms. Status `Active`, first due date one period from now. The rider pays rent for their own rider record.                                                                                                                                                                                                            |
| `pay_installment A #1..#3` and `after payment n`                                                                                       | `pay_installment`                  | Three on-time payments. `paid` reaches the price, status `Completed`, record `onTime: 3, leasesCompleted: 1`. The title is still in escrow.                                                                                                                                                                                                           |
| `claim_title A`, `title claimed: lease escrow holds 0, rider holds 1`                                                                  | `claim_title`                      | Payoff: the title token moves from escrow to the rider's token account and the vault is closed. Anyone may call this; the token can only go to the rider. Lease-to-own, on chain.                                                                                                                                                                     |
| `close_lease A`                                                                                                                        | `close_lease`                      | The financier closes the finished lease (allowed only once the title has left escrow). The VIN is free; the rider keeps the title token.                                                                                                                                                                                                              |
| `create_lease B/D (offer)`, `accept_lease B/D`                                                                                         | `create_lease`, `accept_lease`     | Two more bikes for the same rider, both left unpaid.                                                                                                                                                                                                                                                                                                  |
| `mark_default before due+grace: rejected as expected`                                                                                  | `mark_default`                     | Anyone calling mark_default early is refused.                                                                                                                                                                                                                                                                                                         |
| `waiting 33s ...`                                                                                                                      | none                               | Leases B and D pass due plus grace. Good spot for narration.                                                                                                                                                                                                                                                                                          |
| `mark_default B`, `set_immobilized B true`, `lease B defaulted + immobilized`                                                          | `mark_default`, `set_immobilized`  | A third wallet flips B to `Defaulted`, the financier raises the lock signal for the bike's tracker (a flag, not on-chain enforcement).                                                                                                                                                                                                                |
| `pay_installment B (late, cures)`, `lease B cured`                                                                                     | `pay_installment`                  | The rider pays late: `Active` again, lock cleared, title still in escrow.                                                                                                                                                                                                                                                                             |
| `mark_default D`, `waiting ...s for lease D's cure window`, `reclaim_title D`, `lease D repossessed ... financier holds 1 title token` | `mark_default`, `reclaim_title`    | D is never cured. After the cure window (one more period past due + grace) the financier repossesses: status `Repossessed`, the title token goes to the financier. The rider record keeps the default (`defaults: 2`).                                                                                                                                |
| `close_lease D`                                                                                                                        | `close_lease`                      | The repossessed lease is closed; the financier keeps the title token.                                                                                                                                                                                                                                                                                 |
| `create_lease C (offer)`, `cancel_offer C`, `lease C cancelled ...`                                                                    | `create_lease`, `cancel_offer`     | The financier withdraws an offer nobody accepted: the title token is burned, the vault, title mint and lease are closed, all rent goes back to the financier, the VIN is free.                                                                                                                                                                        |
| `Signatures:` block                                                                                                                    | none                               | Every transaction with its Explorer link. Open one or two in the browser to show them on chain. Each instruction also emits an event (`LeaseOffered`, `InstallmentPaid`, ...) carrying the financier and mint, visible under the transaction's program logs.                                                                                          |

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

Decline and expiry unwinds, close blocked while the title is in escrow, claims and reclaims by the wrong party, donations to the vault, the lock rules on Active leases, wrong-signer and wrong-terms rejections (all covered by `anchor/tests/*.test.ts`, run with `npm run test:local`).

The title token is custody under this program's rules, not a legal title: there is no VIN attestation, so any registered financier can open a lease (and mint a title) for any VIN hash.
