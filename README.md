# zipmotor

Lease-to-own motorcycle financing on Solana. Each bike's lease is an account seeded by its VIN hash. A title token sits in escrow while the rider pays and goes to the rider on payoff. Every rider builds a repayment record by signing, and any financier can read it. Only registered financiers can open leases, and only in allowlisted mints.

Built for the Dev3pack hackathon.

- Live site, with a lease simulator and the devnet run: https://zipmotor.vercel.app
- Program ID: `EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq`
- Devnet: this version is deployed and its config is initialized (2026-11-28). The full demo has run against it (see [Status](#status)).
- Security and trust model, including three AI security reviews: [docs/security-and-trust-model.md](docs/security-and-trust-model.md)
- Business model: [docs/business-model.md](docs/business-model.md)
- Demo: [anchor/scripts/DEMO.md](anchor/scripts/DEMO.md), video script in [docs/demo-video-script.md](docs/demo-video-script.md)

## The problem

Motorcycle taxi riders often finance their bike, and three things make that financing expensive:

- **Repayment history does not travel.** Years of on-time payments to one lender are invisible to the next one, so every rider starts as an unknown.
- **One bike can back two loans.** A lender cannot easily check whether the same bike is already pledged elsewhere.
- **Payoff and repossession are settled by trust.** The rider has to trust that payoff releases the bike. The lender has to trust that a default lets them take it back.

zipmotor is a narrow on-chain answer to all three: one lease per VIN hash, a title token that moves according to lease rules, and a repayment record per rider. It does not verify VINs, enforce anything on the physical bike, or move fiat. Those limits are listed in [What it does not do](#what-it-does-not-do).

## How it works

```
admin:     init_config once, register_financier, allow_mint
financier: create_lease (offer, terms, mint)        -> title token minted into the lease's escrow vault
rider:     accept_lease (restates the same terms)   -> RiderRecord created, first due = now + period
rider:     pay_installment ...                       -> on time or late, counters updated
anyone:    claim_title after the last payment        -> title token to the rider, lease Completed
anyone:    mark_default once past due + grace        -> Defaulted, defaults + 1
financier: set_immobilized(true)                     -> advisory lock signal for a tracker
rider:     pay_installment (late)                    -> cures: Active again, lock cleared
financier: reclaim_title after the cure window       -> title token to the financier, lease Repossessed
financier: close_lease                               -> once the title has left escrow; VIN freed
```

1. **Setup.** The program's upgrade authority calls `init_config` once and becomes admin. The admin registers financiers and allowlists payment mints.
2. **Offer.** A registered financier calls `create_lease` with the VIN hash, price, installment, period and grace, naming a rider and an allowlisted mint. Terms are checked against the config. The lease PDA is seeded by the VIN hash, so a second open lease on the same bike fails at `init`. In the same instruction the program creates a fresh Token-2022 title mint (decimals 0, close authority is the lease PDA). It mints one token into a vault owned by the lease PDA and then removes the mint authority, so supply is fixed at 1. The mint has no freeze authority. Nothing is written for the rider.
3. **Accept, or unwind.** The rider signs `accept_lease` and passes the terms again; if the offer changed, it fails with `TermsMismatch`. The rider's `RiderRecord` is created here, paid for by the rider. Instead of accepting, the rider can decline. The financier can also cancel, and after `offer_ttl_secs` anyone can call `expire_offer`. All three unwind the same way: burn the title token, close the vault, the title mint and the lease, and refund all rent to the financier. The VIN is freed.
4. **Pay.** Anyone can pay on the rider's behalf. Each payment moves `min(installment, price - paid)` of the lease mint from the payer straight to the financier with `transfer_checked`. The program holds no payment funds.
5. **Payoff and claim.** The last payment sets `Completed`. Then anyone can call `claim_title`. It moves the title token to the rider's associated token account (created if needed, paid by the caller) and closes the vault.
6. **Late and cure.** A payment after `next_due_ts + grace_secs`, or on a `Defaulted` lease, counts as late. It also cures: the lease goes back to `Active` and the schedule re-anchors (rule below).
7. **Default.** Once the lease is `Active` and past due plus grace, anyone can call `mark_default`. It sets `Defaulted` and adds one to `defaults`.
8. **Advisory lock.** The financier may set `immobilized = true` on a defaulted or past-due lease. This is a flag for an off-chain tracker on the bike. The program cannot stop a bike, and no tracker integration exists in this repo. Any accepted payment clears the flag.
9. **Repossession.** Once a `Defaulted` lease is a full period past due plus grace (the cure window), the financier can call `reclaim_title`. The lease becomes `Repossessed`, the lock flag is cleared, and the title token goes to the financier. `Repossessed` is terminal: only `close_lease` remains. The rider record keeps the default.
10. **Close.** The financier closes a `Completed` or `Repossessed` lease once the title has left escrow. Closing refunds the lease rent and frees the VIN. The `RiderRecord` is never touched by a close.

**What the title token is.** The title token is a custody receipt for the lease, not proof that the bike belongs to anyone. The program has no VIN attestation, so any registered financier can open a lease for any VIN hash. Once a lease is closed, the same VIN can be leased again, which mints a new title token. The old token is not touched. Any legal transfer of the bike happens off-chain, under the operator's agreement and local law.

## Rent

Measured on devnet: an offer costs the financier about 0.005 SOL in total rent (lease account, title mint, title vault). Cancel, decline and expire refund all of it. On claim or reclaim the vault rent goes back to the financier. The title mint stays open, because its one token now lives in someone's wallet, and no instruction closes it. So the title mint rent stays locked after a claim or reclaim. The lease rent comes back on `close_lease`. The rider pays rent once for their `RiderRecord` on first accept. Whoever calls `claim_title` pays for the rider's title token account if it does not exist yet.

## Admin model

- **Who is admin.** `init_config` checks the program's `ProgramData` account and accepts only the current upgrade authority as signer (`NotUpgradeAuthority` otherwise). That key is stored as `config.admin`. Nobody can front-run the call after deploy.
- **Immutable config.** The config is created once at the fixed `["config"]` PDA. There is no `update_config` and no admin rotation. Changing any parameter, or the admin, means a fresh deploy under a new program ID.
- **What the admin can do.** Register and revoke financiers, allow and disallow payment mints. Nothing else.
- **What the admin cannot do.** Touch existing leases, title tokens or rider records. Revoking a financier or disallowing a mint only stops new `create_lease` calls.
- **Separate power.** The upgrade authority can still replace the program and therefore every rule. That is a property of upgradeable programs, not of the config.

### Config parameters

| Parameter          | Bound at `init_config` | Enforced at `create_lease`                                                                             |
| ------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------ |
| `min_period_secs`  | `1..=MAX_TERM_SECS`    | `period_secs >= min_period_secs`                                                                       |
| `min_grace_secs`   | `0..=MAX_TERM_SECS`    | `grace_secs >= min_grace_secs`                                                                         |
| `max_installments` | `>= 1`                 | `ceil(price / installment) <= max_installments`, so one lease records at most this many payments       |
| `offer_ttl_secs`   | `1..=MAX_TERM_SECS`    | used by `expire_offer`: an `Offered` lease can be closed by anyone after `offered_at + offer_ttl_secs` |

`MAX_TERM_SECS` is 10 x 366 days.

For the hackathon devnet deployment the values will be `min_period_secs = 10`, `min_grace_secs = 0`, `max_installments = 520`, `offer_ttl_secs = 86400` (one day). Ten-second periods exist so the demo can show a default and a repossession on camera. A production deployment would use a day-scale minimum period and grace. Since the config cannot be changed after init, mainnet means a fresh deploy with its own config.

### Admin setup

The CLI wallet (`~/.config/solana/id.json`, or `ADMIN_KEYPAIR`) must be the program's upgrade authority. `ANCHOR_PROVIDER_URL` selects the cluster (default public devnet).

```bash
npm run admin -- init-config 10 0 520 86400        # min_period_secs min_grace_secs max_installments offer_ttl_secs; once per program
npm run admin -- show-config
npm run admin -- register-financier <FINANCIER_PUBKEY>
npm run admin -- allow-mint <MINT>
npm run admin -- revoke-financier <FINANCIER_PUBKEY>
npm run admin -- disallow-mint <MINT>
```

`npm run admin` with no arguments prints the usage.

## Instructions

16 instructions, all in `anchor/programs/zipmotor/src/instructions/`. State rules live in `transitions.rs` as plain functions (no `Clock`, no CPI) so they can be unit and property tested. Title custody CPIs (mint, burn, transfer, close) live in `title.rs` and sign as the lease PDA.

| Instruction                                                                      | Signer                                   | Enforces                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `init_config(min_period_secs, min_grace_secs, max_installments, offer_ttl_secs)` | program upgrade authority                | Signer equals `ProgramData.upgrade_authority_address`. Parameter bounds above. `init` on `["config"]`, so a second call fails. Signer becomes `config.admin`.                                                                                                                            |
| `register_financier`                                                             | admin                                    | `has_one = admin` on the config. Creates `["financier", key]`, admin pays rent.                                                                                                                                                                                                          |
| `revoke_financier`                                                               | admin                                    | `has_one = admin`. Closes the registration, rent to admin. Existing leases unaffected.                                                                                                                                                                                                   |
| `allow_mint`                                                                     | admin                                    | `has_one = admin`. Mint has none of `TransferFeeConfig`, `TransferHook`, `Pausable`, `NonTransferable`, `PermanentDelegate`, `DefaultAccountState`, `MintCloseAuthority`. Creates `["allowed_mint", mint]`.                                                                              |
| `disallow_mint`                                                                  | admin                                    | `has_one = admin`. Closes the allowlist entry. Existing leases keep paying in that mint.                                                                                                                                                                                                 |
| `create_lease(vin_hash, price, installment, period_secs, grace_secs)`            | registered financier, new title mint key | `RegisteredFinancier` and `AllowedMint` PDAs must exist. Terms within config and `MAX_TERM_SECS`, `rider != financier`, payment mint extension check repeated. `init` on `["lease", vin_hash]`. Creates the title mint and vault, mints 1, removes mint authority. Records `offered_at`. |
| `accept_lease(price, installment, period_secs, grace_secs)`                      | rider                                    | `has_one` rider, financier and mint. Restated terms must equal stored terms (`TermsMismatch`). Status `Offered`. Sets `Active`, `next_due_ts = now + period_secs`. Creates the `RiderRecord` if missing. Does not check the offer TTL or the financier registry.                         |
| `cancel_offer`                                                                   | financier                                | `has_one` financier, status `Offered`. Burns the title, closes vault, title mint and lease. All rent to the financier, VIN freed.                                                                                                                                                        |
| `decline_offer`                                                                  | rider                                    | `has_one` rider and financier, status `Offered`. Same unwind as `cancel_offer`.                                                                                                                                                                                                          |
| `expire_offer`                                                                   | anyone                                   | Status `Offered` and `now > offered_at + config.offer_ttl_secs` (`OfferNotExpired`). Same unwind as `cancel_offer`. Never touches an accepted lease.                                                                                                                                     |
| `pay_installment`                                                                | any payer                                | Lease `Active` or `Defaulted`. Mint equals `lease.mint`. Source token account owned by the payer, destination owned by `lease.financier`. Updates lease and record atomically, clears `immobilized`, sets `Completed` when `paid == price`.                                              |
| `claim_title`                                                                    | anyone                                   | `has_one` rider and financier. Status `Completed` and title in escrow (`TitleNotClaimable`). Token goes only to the rider's associated token account. Vault closed, its rent to the financier.                                                                                           |
| `mark_default`                                                                   | anyone                                   | Status `Active` and `now > next_due_ts + grace_secs`. Sets `Defaulted`, `defaults += 1`. A second call for the same lapse fails with `NotActive`.                                                                                                                                        |
| `set_immobilized(value)`                                                         | financier                                | `true` only when `Defaulted`, or `Active` and past due plus grace (`NotLockable`). `false` always allowed, except on a `Repossessed` lease (`NotActive`).                                                                                                                                |
| `reclaim_title`                                                                  | financier                                | Status `Defaulted`, title in escrow, and `now > next_due_ts + grace_secs + period_secs` (`NotRepossessable`). Works whether or not the lock flag is set, and clears it. Sets `Repossessed`. Token to the financier's associated token account, vault closed.                             |
| `close_lease`                                                                    | financier                                | `Completed` or `Repossessed`, and the title no longer in escrow (`NotClosable`). Lease rent to the financier, VIN freed, record untouched.                                                                                                                                               |

Arithmetic on due dates is checked or saturating; an overflow returns `Overflow` and writes nothing.

## Accounts

| Account               | Seeds                                   | Size (bytes)  | Fields                                                                                                                                                                                                                                             |
| --------------------- | --------------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Config`              | `["config"]`                            | 8 + 61 = 69   | `admin`, `min_period_secs i64`, `min_grace_secs i64`, `max_installments u32`, `offer_ttl_secs i64`, `bump`                                                                                                                                         |
| `RegisteredFinancier` | `["financier", financier_pubkey]`       | 8 + 33 = 41   | `financier`, `bump`. Exists while the financier may open new leases.                                                                                                                                                                               |
| `AllowedMint`         | `["allowed_mint", mint]`                | 8 + 33 = 41   | `mint`, `bump`. Exists while new leases may use the mint.                                                                                                                                                                                          |
| `Lease`               | `["lease", vin_hash]`                   | 8 + 220 = 228 | `vin_hash [u8;32]`, `financier`, `rider`, `mint`, `price u64`, `installment u64`, `period_secs i64`, `grace_secs i64`, `paid u64`, `next_due_ts i64`, `status`, `bump`, `immobilized bool`, `offered_at i64`, `title_mint`, `title_in_escrow bool` |
| `RiderRecord`         | `["rider", rider_pubkey]`               | 8 + 56 = 64   | `rider`, `leases_completed u32`, `on_time u32`, `late u32`, `defaults u32`, `total_paid u64`                                                                                                                                                       |
| Title mint            | fresh keypair per lease                 | Token-2022    | Decimals 0, supply 1, no mint or freeze authority, close authority = lease PDA                                                                                                                                                                     |
| Title vault           | ATA of the lease PDA for the title mint | Token-2022    | Holds the title token while `title_in_escrow` is true                                                                                                                                                                                              |

- `LeaseStatus` is a one-byte Borsh enum, append-only: `Active = 0`, `Defaulted = 1`, `Completed = 2`, `Offered = 3`, `Repossessed = 4`.
- The VIN hash is `sha256(VIN.trim().toUpperCase())`, computed in the app (`src/features/zipmotor/data-access/zipmotor-accounts.ts`). The program only sees the 32 bytes.
- There is one `RiderRecord` per rider wallet, shared across all financiers and mints.
- `immobilized`, `offered_at`, `title_mint` and `title_in_escrow` were appended to `Lease`. Lease accounts written by earlier builds do not deserialize with this one, and on the same program ID they cannot be closed by it either.

## State machine

```
create_lease --> Offered --accept_lease--> Active --final pay--> Completed --claim_title--> (title to rider) --close_lease--> (closed)
                   |                        |  ^
     cancel_offer  |          mark_default  |  |  pay (late, cures)
    decline_offer  |                        v  |
     expire_offer  |                     Defaulted --reclaim_title (cure window over)--> Repossessed --close_lease--> (closed)
                   v                        |                                            (title to financier)
       (closed, title burned)               +--final pay--> Completed
```

Payments that do not finish the lease keep it `Active`. `immobilized` is a flag on past-due `Active` and on `Defaulted` leases, not a separate state.

## Errors

`InvalidTerms`, `AlreadyCompleted`, `NotPastDue`, `NotActive`, `NotOffered`, `TermsMismatch`, `NotLockable`, `Overflow`, `NotClosable` (title still in escrow, or wrong status), `UnsupportedMint`, `OfferNotExpired`, `NotUpgradeAuthority`, `TitleNotClaimable`, `NotRepossessable`.

## Events

Every lease event carries `lease`, `rider`, `financier` and `mint`, so an indexer can weigh a rider's history per financier and per token. Admin instructions emit no events.

| Event             | Emitted by                       | Extra fields                                                                  |
| ----------------- | -------------------------------- | ----------------------------------------------------------------------------- |
| `LeaseOffered`    | `create_lease`                   | `vin_hash`, `price`, `installment`, `period_secs`, `grace_secs`, `title_mint` |
| `LeaseAccepted`   | `accept_lease`                   | `next_due_ts`                                                                 |
| `OfferCancelled`  | `cancel_offer`                   |                                                                               |
| `OfferDeclined`   | `decline_offer`                  |                                                                               |
| `OfferExpired`    | `expire_offer`                   | `caller`                                                                      |
| `InstallmentPaid` | `pay_installment`                | `amount`, `on_time`, `paid`, `next_due_ts`                                    |
| `LeaseCompleted`  | `pay_installment` (last payment) | `paid`                                                                        |
| `TitleClaimed`    | `claim_title`                    | `title_mint`, `caller`                                                        |
| `LeaseDefaulted`  | `mark_default`                   | `next_due_ts`                                                                 |
| `ImmobilizedSet`  | `set_immobilized`                | `value`                                                                       |
| `TitleReclaimed`  | `reclaim_title`                  | `title_mint`                                                                  |
| `LeaseClosed`     | `close_lease`                    | `status` at close (`Completed` or `Repossessed`), `paid`                      |

Events use `emit!`, so they live in program logs. No indexer is built yet. The app reads accounts, not events.

## Timing rules and why

**On time.** A payment is on time when the lease is `Active` and `now <= next_due_ts + grace_secs` (inclusive, saturating add).

**On-time payments keep the schedule.** `next_due_ts` advances one period from the old due date, so paying early does not move later due dates.

**Late payments re-anchor.** A late payment sets `next_due_ts = max(now, next_due_ts) + period_secs`. The reason: if a rider three periods behind paid once and the due date only moved one period, the lease would still be past due right after the payment. `mark_default` could then fire again immediately for the same lapse, and the rider could never become current one installment at a time. Re-anchoring puts the next due date a full period after the curing payment. `max()` keeps the due date from moving backwards. The cost is that a lease that went late finishes later in calendar time.

**Defaults count once per lapse.** `mark_default` needs `Active` and past due plus grace, and sets `Defaulted`. A second call fails because the lease is no longer `Active`. The curing payment sets `Active` with a due date a full period ahead, so the next default needs a new missed deadline. A property test checks that `defaults` grows by at most one per step and that an immediate second `mark_default` always fails.

**Cure window before repossession.** `reclaim_title` needs one full period after due plus grace. Until then the rider can still pay and cure; after it, the financier can repossess, which ends the rider's ability to pay on chain. Repossession ignores the lock flag (it normally happens with the lock engaged) and clears it, so the tracker's last signal for a finished lease is an unlock.

## Credit report

The app's Credit report tab takes any wallet address and, without a connected wallet, shows:

- the `RiderRecord` counters (on time, late, defaults, completed) and an on-time rate;
- every open lease naming the address as rider (via `getProgramAccounts`), with financier, paid / price in that lease's own mint, status, and whether the financier is currently registered;
- the number of distinct financiers.

It is not a score. It is the raw record with enough context to judge it. Closed leases drop off the lease list, but their payments and defaults stay in the record. How to weigh it, and how it can be gamed, is in [docs/security-and-trust-model.md](docs/security-and-trust-model.md#how-to-weigh-a-riderrecord).

## What it does not do

- **No physical enforcement.** `Defaulted`, `immobilized` and `Repossessed` are on-chain state. Nothing on chain disables or recovers a bike.
- **No legal title.** The title token is a custody receipt for the lease, not proof that the bike belongs to anyone. Ownership transfer happens off-chain.
- **No VIN verification or uniqueness of titles.** The program stores the 32-byte hash it is given. Re-leasing a VIN after close mints a second title token.
- **No escrow of payments.** Installments go straight to the financier. Only the title token is escrowed.
- **No identity.** A rider is a wallet address. Registration vouches for financiers, not riders.
- **No config changes.** Parameters and admin are fixed at `init_config`.
- **No fee path, funder positions or swaps.** See [docs/business-model.md](docs/business-model.md).

## Architecture

```
anchor/programs/zipmotor/src   Anchor 1.1.2 program (Rust)
  lib.rs                       16 instruction entry points
  instructions/                account validation and CPI; admin in init_config.rs,
                               financier_registry.rs, mint_allowlist.rs; title in
                               claim_title.rs, reclaim_title.rs
  title.rs                     title token custody CPIs signed by the lease PDA
  transitions.rs               state rules as pure functions, with unit and proptest tests
  state.rs, events.rs, error.rs, constants.rs
anchor/src/client/js           TypeScript client generated from the IDL by Codama (@solana/kit)
anchor/tests                   Vitest integration tests against a local validator
anchor/scripts                 local-test.sh, admin.ts (admin CLI), demo.ts (devnet demo), DEMO.md
src/app/index.tsx              Expo app: Rider, Financier and Credit report tabs
src/features/zipmotor          lease screens, data access, pure helpers with Vitest tests
```

- Payment transfers go through `anchor_spl::token_interface`, so SPL Token and Token-2022 payment mints both work, subject to the allowlist. Title tokens are always Token-2022.
- The app uses Expo, Uniwind, `@solana/kit` and `@wallet-ui/react-native-kit`, signing through Mobile Wallet Adapter. MWA targets Android. The app is configured for devnet.
- `npm run codama:js` regenerates the client from `anchor/target/idl/zipmotor.json`. The app imports it as `@project/anchor`.

## Run it

Prerequisites: Node, Rust, Solana CLI (with `solana-keygen` and `spl-token`), Anchor, and a wallet at `~/.config/solana/id.json`. Toolchain versions are pinned in `anchor/Anchor.toml` and `anchor/rust-toolchain.toml`.

```bash
npm install
```

**Rust unit and property tests** (state rules, term and config bounds, expiry, claim and repossession in `transitions.rs`):

```bash
cd anchor && cargo +stable test
```

**Integration tests**:

```bash
npm run test:local
```

This builds the program, starts a throwaway local validator with the program loaded as upgradeable (so `init_config` can check the upgrade authority), and stops it at the end. `anchor/tests/config.test.ts` runs first and alone, because it checks `init_config` before any config exists. The rest of `anchor/tests/*.test.ts` runs after it.

**App helper tests** (`src/features/zipmotor/*.test.ts`):

```bash
npx vitest run src
```

**Devnet demo** (fresh keypairs and a fresh 6-decimal test mint each run; the CLI wallet, as admin, registers the fresh financier and allowlists the fresh mint; prints Explorer links for every transaction). Needs the upgraded program and an initialized config on devnet:

```bash
npm run anchor:deploy:devnet
npm run admin -- init-config 10 0 520 86400   # once
npm run demo:devnet
```

The same demo runs against a local validator; see [anchor/scripts/DEMO.md](anchor/scripts/DEMO.md#rehearsing-locally).

**Mobile app** (Android, development build):

```bash
npm run android      # build and install a dev client on an emulator or device
npm run dev          # Metro for an existing dev client
```

`eas.json` has a `preview` profile that builds an internal APK. The wallet needs devnet SOL for fees and rent. A financier wallet must be registered and the mint allowlisted before the Financier tab can create offers. The rider needs a token account holding the lease mint.

## Status

| Area                                                                                  | State                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rust tests (`cargo +stable test`)                                                     | 13 passed on the last maintainer run.                                                                                                                                                 |
| Integration tests (`npm run test:local`)                                              | `config.test.ts` 12 passed, then the other suites 28 passed, on the last maintainer run.                                                                                              |
| App unit tests (`npx vitest run src`)                                                 | 22 passed on the last maintainer run.                                                                                                                                                 |
| Security review                                                                       | Three AI review rounds by a fresh agent with no prior context. Not a professional audit. See [docs/security-and-trust-model.md](docs/security-and-trust-model.md#independent-review). |
| Devnet deployment of this version                                                     | Deployed 2026-11-28 (slot 527193667). Config initialized with `10 0 520 86400`; admin is the upgrade authority. On-chain IDL published.                                               |
| `npm run demo:devnet` against this version                                            | Passed 2026-11-28: 21 transactions in 130 s (payoff and claim, default and cure, repossession, cancelled offer). Signatures in `web/devnet-run.json`.                                 |
| Mobile app on a device                                                                | Never run on a device or emulator.                                                                                                                                                    |
| App error messages parsed from wallet simulation logs                                 | Unverified against real wallet output (`src/utils/format-error.ts`).                                                                                                                  |
| iOS                                                                                   | Not supported (Mobile Wallet Adapter flow is Android).                                                                                                                                |
| Mainnet, professional audit, tracker integration, fee path, funder positions, indexer | Not started.                                                                                                                                                                          |

## Team

**Huu Tai Le**, solo builder: Anchor program, Android app, landing page. GitHub: [@SGDlab67](https://github.com/SGDlab67).

## License

Copyright 2026 Huu Tai Le. Licensed under the Apache License 2.0, see [LICENSE](LICENSE).
