# zipmotor

Pay-as-you-go motorcycle leases on Solana: one lease account per bike, seeded by its VIN hash, opened only by registered financiers in allowlisted mints, and a repayment record the rider creates by signing and any financier can read.

Built for the Dev3pack hackathon.

- Program ID: `EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq`
- Devnet: the program at that address on devnet is the previous build. It becomes this version once the upgrade is run and `init_config` is called. Until then, devnet does not match this README (see [Status](#status)).
- Security and trust model, including two AI security reviews: [docs/security-and-trust-model.md](docs/security-and-trust-model.md)
- Demo: [anchor/scripts/DEMO.md](anchor/scripts/DEMO.md), video script in [docs/demo-video-script.md](docs/demo-video-script.md)

## The problem

Motorcycle taxi riders often finance their bike, and two things make that financing expensive:

- **Repayment history does not travel.** Years of on-time payments to one lender are invisible to the next one, so every rider starts as an unknown.
- **One bike can back two loans.** A lender cannot easily check whether the same bike is already pledged elsewhere.

zipmotor is a narrow on-chain answer to both: a lease lock per bike and a repayment record per rider. It does not repossess bikes, verify VINs, transfer ownership or move money in fiat. Those limits are listed in [What it does not do](#what-it-does-not-do).

## How it works

```
admin:     init_config once, register_financier, allow_mint
financier: create_lease (offer, terms, mint)        -> VIN reserved until accept, decline, cancel or expiry
rider:     accept_lease (restates the same terms)   -> RiderRecord created, first due = now + period
rider:     pay_installment ...                       -> on time or late, counters updated
anyone:    mark_default once past due + grace        -> Defaulted, defaults + 1
financier: set_immobilized(true)                     -> advisory lock signal for a tracker
rider:     pay_installment (late)                    -> cures: Active again, lock cleared
financier: close_lease                               -> after Completed, or after the cure window on a Defaulted lease
```

1. **Setup.** The program's upgrade authority calls `init_config` once and becomes the admin. The admin registers financiers and allowlists mints.
2. **Offer.** A registered financier calls `create_lease` with the VIN hash, price, installment, period and grace, naming a rider and an allowlisted mint. Terms are checked against the config. The lease PDA is seeded by the VIN hash, so a second open lease on the same bike fails at `init`. Nothing is written for the rider.
3. **Accept, decline, cancel or expire.** The rider signs `accept_lease` and passes the terms again; if the offer changed, it fails with `TermsMismatch`. The rider's `RiderRecord` PDA is created here, paid for by the rider. The rider can instead decline, the financier can cancel, and after `offer_ttl_secs` anyone can call `expire_offer`. All three close the lease and free the VIN.
4. **Pay.** Anyone can pay on the rider's behalf. Each payment moves `min(installment, price - paid)` of the lease mint from the payer to the financier with `transfer_checked`. The program holds no funds.
5. **Late and cure.** A payment after `next_due_ts + grace_secs`, or on a `Defaulted` lease, counts as late. It also cures: the lease goes back to `Active` and the schedule re-anchors (rule below).
6. **Default.** Once the lease is `Active` and past due plus grace, anyone can call `mark_default`. It sets `Defaulted` and adds one to `defaults`.
7. **Advisory lock.** The financier may set `immobilized = true` on a defaulted or past-due lease. This is a flag for an off-chain tracker on the bike. The program cannot stop a bike, and no tracker integration exists in this repo. Any accepted payment clears the flag.
8. **Close.** The financier closes a `Completed` lease at any time, or a `Defaulted` lease once the lock flag is cleared and one full period has passed after due plus grace. Closing refunds rent to the financier and frees the VIN. The `RiderRecord` is never touched by a close.

## Admin model

- **Who is admin.** `init_config` checks the program's `ProgramData` account and accepts only the current upgrade authority as signer (`NotUpgradeAuthority` otherwise). That key is stored as `config.admin`. Nobody can front-run the call after deploy.
- **Immutable config.** The config is created once at the fixed `["config"]` PDA. There is no `update_config` and no admin rotation. Changing any parameter, or the admin, means a fresh deploy under a new program ID.
- **What the admin can do.** Register and revoke financiers, allow and disallow mints. Nothing else.
- **What the admin cannot do.** Touch existing leases or rider records. Revoking a financier or disallowing a mint only stops new `create_lease` calls; existing leases keep accepting, paying, defaulting and closing as before.
- **Separate power.** The upgrade authority can still replace the program and therefore every rule. That is a property of upgradeable programs, not of the config.

### Config parameters

| Parameter          | Bound at `init_config` | Enforced at `create_lease`                                                                             |
| ------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------ |
| `min_period_secs`  | `1..=MAX_TERM_SECS`    | `period_secs >= min_period_secs`                                                                       |
| `min_grace_secs`   | `0..=MAX_TERM_SECS`    | `grace_secs >= min_grace_secs`                                                                         |
| `max_installments` | `>= 1`                 | `ceil(price / installment) <= max_installments`, so one lease records at most this many payments       |
| `offer_ttl_secs`   | `1..=MAX_TERM_SECS`    | used by `expire_offer`: an `Offered` lease can be closed by anyone after `offered_at + offer_ttl_secs` |

`MAX_TERM_SECS` is 10 x 366 days.

For the hackathon devnet deployment the values will be `min_period_secs = 10`, `min_grace_secs = 0`, `max_installments = 520`, `offer_ttl_secs = 86400` (one day). Ten-second periods exist so the demo can show a default on camera. A production deployment would use a day-scale minimum period and grace. Since the config cannot be changed after init, mainnet means a fresh deploy with its own config.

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

All in `anchor/programs/zipmotor/src/instructions/`. State rules live in `transitions.rs` as plain functions (no `Clock`, no CPI) so they can be unit and property tested. 14 instructions:

| Instruction                                                                      | Signer                    | Enforces                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `init_config(min_period_secs, min_grace_secs, max_installments, offer_ttl_secs)` | program upgrade authority | Signer equals `ProgramData.upgrade_authority_address`. Parameter bounds above. `init` on `["config"]`, so a second call fails. Signer becomes `config.admin`.                                                                                                                                        |
| `register_financier`                                                             | admin                     | `has_one = admin` on the config. Creates `["financier", key]`, admin pays rent.                                                                                                                                                                                                                      |
| `revoke_financier`                                                               | admin                     | `has_one = admin`. Closes the registration, rent to admin. Existing leases unaffected.                                                                                                                                                                                                               |
| `allow_mint`                                                                     | admin                     | `has_one = admin`. Mint has none of `TransferFeeConfig`, `TransferHook`, `Pausable`, `NonTransferable`, `PermanentDelegate`, `DefaultAccountState`, `MintCloseAuthority`. Creates `["allowed_mint", mint]`.                                                                                          |
| `disallow_mint`                                                                  | admin                     | `has_one = admin`. Closes the allowlist entry. Existing leases keep paying in that mint.                                                                                                                                                                                                             |
| `create_lease(vin_hash, price, installment, period_secs, grace_secs)`            | registered financier      | `RegisteredFinancier` and `AllowedMint` PDAs must exist. `price > 0`, `0 < installment <= price`, installment count and period/grace within config, period and grace `<= MAX_TERM_SECS`, `rider != financier`, mint extension check repeated. `init` on `["lease", vin_hash]`. Records `offered_at`. |
| `accept_lease(price, installment, period_secs, grace_secs)`                      | rider                     | `has_one` rider, financier and mint. Restated terms must equal stored terms (`TermsMismatch`). Status `Offered`. Sets `Active`, `next_due_ts = now + period_secs`. Creates the `RiderRecord` if missing (rider pays rent). Does not check the offer TTL or the financier registry.                   |
| `cancel_offer`                                                                   | financier                 | `has_one` financier, status `Offered`. Closes the lease, rent to the financier, VIN freed.                                                                                                                                                                                                           |
| `decline_offer`                                                                  | rider                     | `has_one` rider and financier, status `Offered`. Closes the lease, rent to the financier, VIN freed.                                                                                                                                                                                                 |
| `expire_offer`                                                                   | anyone                    | Status `Offered` and `now > offered_at + config.offer_ttl_secs` (`OfferNotExpired` otherwise). Closes the lease, rent to the financier, VIN freed. Never closes an accepted lease.                                                                                                                   |
| `pay_installment`                                                                | any payer                 | Lease `Active` or `Defaulted`. Mint equals `lease.mint`. Source token account owned by the payer, destination owned by `lease.financier`. Updates lease and record atomically, clears `immobilized`, sets `Completed` when `paid == price`.                                                          |
| `mark_default`                                                                   | anyone                    | Status `Active` and `now > next_due_ts + grace_secs`. Sets `Defaulted`, `defaults += 1`. A second call for the same lapse fails with `NotActive`.                                                                                                                                                    |
| `set_immobilized(value)`                                                         | financier                 | `true` only when `Defaulted`, or `Active` and past due plus grace (`NotLockable`). `false` always allowed.                                                                                                                                                                                           |
| `close_lease`                                                                    | financier                 | `Completed`: always. `Defaulted`: `immobilized == false` and `now > next_due_ts + grace_secs + period_secs`. `Active` and `Offered`: never (`NotClosable`). Rent to the financier, VIN freed, record untouched.                                                                                      |

Arithmetic on due dates is checked or saturating; an overflow returns `Overflow` and writes nothing.

## Accounts

| Account               | Seeds                             | Size (bytes)  | Fields                                                                                                                                                                                                       |
| --------------------- | --------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Config`              | `["config"]`                      | 8 + 61 = 69   | `admin`, `min_period_secs i64`, `min_grace_secs i64`, `max_installments u32`, `offer_ttl_secs i64`, `bump`                                                                                                   |
| `RegisteredFinancier` | `["financier", financier_pubkey]` | 8 + 33 = 41   | `financier`, `bump`. Exists while the financier may open new leases.                                                                                                                                         |
| `AllowedMint`         | `["allowed_mint", mint]`          | 8 + 33 = 41   | `mint`, `bump`. Exists while new leases may use the mint.                                                                                                                                                    |
| `Lease`               | `["lease", vin_hash]`             | 8 + 187 = 195 | `vin_hash [u8;32]`, `financier`, `rider`, `mint`, `price u64`, `installment u64`, `period_secs i64`, `grace_secs i64`, `paid u64`, `next_due_ts i64`, `status`, `bump`, `immobilized bool`, `offered_at i64` |
| `RiderRecord`         | `["rider", rider_pubkey]`         | 8 + 56 = 64   | `rider`, `leases_completed u32`, `on_time u32`, `late u32`, `defaults u32`, `total_paid u64`                                                                                                                 |

- `LeaseStatus` is a one-byte Borsh enum, append-only: `Active = 0`, `Defaulted = 1`, `Completed = 2`, `Offered = 3`.
- The VIN hash is `sha256(VIN.trim().toUpperCase())`, computed in the app (`src/features/zipmotor/data-access/zipmotor-accounts.ts`). The program only sees the 32 bytes.
- There is one `RiderRecord` per rider wallet, shared across all financiers and mints.
- `immobilized` and `offered_at` were appended to `Lease`. Lease accounts written by earlier builds do not deserialize with this one, and on the same program ID they cannot be closed by it either.

## State machine

```
create_lease --> Offered --accept_lease--> Active --final pay--> Completed --close_lease--> (closed)
                   |                        |  ^
     cancel_offer  |          mark_default  |  |  pay (late, cures)
    decline_offer  |                        v  |
     expire_offer  |                     Defaulted --close_lease--> (closed)
                   v                        |      (unlocked, cure window over)
               (closed)                     +--final pay--> Completed
```

Payments that do not finish the lease keep it `Active`. `immobilized` is a flag on past-due `Active` and on `Defaulted` leases, not a separate state.

## Events

Every lease event carries `lease`, `rider`, `financier` and `mint`, so an indexer can weigh a rider's history per financier and per token. Admin instructions emit no events.

| Event             | Emitted by                       | Extra fields                                                    |
| ----------------- | -------------------------------- | --------------------------------------------------------------- |
| `LeaseOffered`    | `create_lease`                   | `vin_hash`, `price`, `installment`, `period_secs`, `grace_secs` |
| `LeaseAccepted`   | `accept_lease`                   | `next_due_ts`                                                   |
| `OfferCancelled`  | `cancel_offer`                   |                                                                 |
| `OfferDeclined`   | `decline_offer`                  |                                                                 |
| `OfferExpired`    | `expire_offer`                   | `caller`                                                        |
| `InstallmentPaid` | `pay_installment`                | `amount`, `on_time`, `paid`, `next_due_ts`                      |
| `LeaseCompleted`  | `pay_installment` (last payment) | `paid`                                                          |
| `LeaseDefaulted`  | `mark_default`                   | `next_due_ts`                                                   |
| `ImmobilizedSet`  | `set_immobilized`                | `value`                                                         |
| `LeaseClosed`     | `close_lease`                    | `status` at close (`Completed` or `Defaulted`), `paid`          |

Events use `emit!`, so they live in program logs. No indexer is built yet. The app reads accounts, not events.

## Timing rules and why

**On time.** A payment is on time when the lease is `Active` and `now <= next_due_ts + grace_secs` (inclusive, saturating add).

**On-time payments keep the schedule.** `next_due_ts` advances one period from the old due date, so paying early does not move later due dates.

**Late payments re-anchor.** A late payment sets `next_due_ts = max(now, next_due_ts) + period_secs`. The reason: if a rider three periods behind paid once and the due date only moved one period, the lease would still be past due right after the payment. `mark_default` could then fire again immediately for the same lapse, and the rider could never become current one installment at a time. Re-anchoring puts the next due date a full period after the curing payment. `max()` keeps the due date from moving backwards. The cost is that a lease that went late finishes later in calendar time.

**Defaults count once per lapse.** `mark_default` needs `Active` and past due plus grace, and sets `Defaulted`. A second call fails because the lease is no longer `Active`. The curing payment sets `Active` with a due date a full period ahead, so the next default needs a new missed deadline. A property test checks that `defaults` grows by at most one per step and that an immediate second `mark_default` always fails.

**Cure window before close.** A financier can close a defaulted lease only one full period after due plus grace, and only with the lock flag cleared. Closing ends the rider's ability to cure on chain, so the rider keeps at least one period to pay. Requiring the flag cleared makes the tracker's last signal an explicit unlock.

## Credit report

The app's Credit report tab takes any wallet address and, without a connected wallet, shows:

- the `RiderRecord` counters (on time, late, defaults, completed) and an on-time rate;
- every open lease naming the address as rider (via `getProgramAccounts`), with financier, paid / price in that lease's own mint, status, and whether the financier is currently registered;
- the number of distinct financiers.

It is not a score. It is the raw record with enough context to judge it. Closed leases drop off the lease list, but their payments and defaults stay in the record. How to weigh it, and how it can be gamed, is in [docs/security-and-trust-model.md](docs/security-and-trust-model.md#how-to-weigh-a-riderrecord).

## What it does not do

- **No repossession or enforcement.** `Defaulted` and `immobilized` are data. Nothing on chain disables a bike.
- **No ownership transfer.** `Completed` means fully paid on chain. Ownership transfer happens off-chain; there is no title or NFT.
- **No VIN verification.** The program stores the 32-byte hash it is given. It does not check that a bike exists or that the financier owns it. The lock only covers leases made through this program.
- **No escrow.** Payments go straight to the financier.
- **No identity.** A rider is a wallet address. Registration vouches for financiers, not riders.
- **No config changes.** Parameters and admin are fixed at `init_config`.

## Architecture

```
anchor/programs/zipmotor/src   Anchor 1.1.2 program (Rust)
  lib.rs                       14 instruction entry points
  instructions/                account validation and CPI; admin in init_config.rs,
                               financier_registry.rs, mint_allowlist.rs
  transitions.rs               state rules as pure functions, with unit and proptest tests
  state.rs, events.rs, error.rs, constants.rs
anchor/src/client/js           TypeScript client generated from the IDL by Codama (@solana/kit)
anchor/tests                   Vitest integration tests against a local validator
anchor/scripts                 local-test.sh, admin.ts (admin CLI), demo.ts (devnet demo), DEMO.md
src/app/index.tsx              Expo app: Rider, Financier and Credit report tabs
src/features/zipmotor          lease screens, data access, pure helpers with Vitest tests
```

- Token transfers go through `anchor_spl::token_interface`, so SPL Token and Token-2022 mints both work, subject to the allowlist.
- The app uses Expo, Uniwind, `@solana/kit` and `@wallet-ui/react-native-kit`, signing through Mobile Wallet Adapter. MWA targets Android. The app is configured for devnet.
- `npm run codama:js` regenerates the client from `anchor/target/idl/zipmotor.json`. The app imports it as `@project/anchor`.

## Run it

Prerequisites: Node, Rust, Solana CLI (with `solana-keygen` and `spl-token`), Anchor, and a wallet at `~/.config/solana/id.json`. Toolchain versions are pinned in `anchor/Anchor.toml` and `anchor/rust-toolchain.toml`.

```bash
npm install
```

**Rust unit and property tests** (state rules, term and config bounds, expiry in `transitions.rs`):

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

| Area                                                                    | State                                                                                                                                                                         |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rust tests (`cargo +stable test`)                                       | 13 passed on the last maintainer run.                                                                                                                                         |
| Integration tests (`npm run test:local`)                                | `config.test.ts` 12 passed, then the other suites 26 passed, on the last maintainer run.                                                                                      |
| App pure helpers                                                        | Vitest files exist in `src/features/zipmotor`. No verified count yet.                                                                                                         |
| Security review                                                         | Two AI reviews by a fresh agent with no prior context. Not a professional audit. See [docs/security-and-trust-model.md](docs/security-and-trust-model.md#independent-review). |
| Devnet deployment of this version                                       | Pending. Devnet runs the previous build until the upgrade is run and the config is initialized.                                                                               |
| `npm run demo:devnet` against this version                              | Pending the devnet upgrade.                                                                                                                                                   |
| Mobile app on a device                                                  | Never run on a device or emulator.                                                                                                                                            |
| App error messages parsed from wallet simulation logs                   | Unverified against real wallet output (`src/utils/format-error.ts`).                                                                                                          |
| iOS                                                                     | Not supported (Mobile Wallet Adapter flow is Android).                                                                                                                        |
| Mainnet, upgrade-authority plan, tracker integration, fee path, indexer | Not started.                                                                                                                                                                  |

## Team

TODO: names, roles, contact handles.

## License

Apache License 2.0, see [LICENSE](LICENSE). TODO: confirm the copyright holder.
