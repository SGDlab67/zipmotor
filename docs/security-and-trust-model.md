# Security and trust model

Scope: the Anchor program in `anchor/programs/zipmotor/src` at the current commit (branch `title-token`), and how its accounts and title tokens should be read. The app is a client; it adds no trust.

## Roles

| Role                 | Who                                     | Can                                                                                                                                          |
| -------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Upgrade authority    | Key set on the program's `ProgramData`  | Replace the program. Call `init_config` once and become admin.                                                                               |
| Admin                | `config.admin`, fixed at `init_config`  | Register and revoke financiers, allow and disallow payment mints. No power over existing leases, title tokens or records.                    |
| Registered financier | Key with a `["financier", key]` account | Open offers in allowlisted mints; cancel, lock, unlock, repossess (`reclaim_title`) and close their own leases.                              |
| Rider                | Address named in an offer               | Accept or decline that offer. Creates their own `RiderRecord` on first accept. Receives the title token on payoff.                           |
| Anyone               | Any signer                              | Pay a lease, call `mark_default` once past due plus grace, `expire_offer` once the TTL has passed, `claim_title` for the rider after payoff. |

## What the program enforces

| Property                                           | How                                                                                                                                                                                                               |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Only the upgrade authority sets up the program     | `init_config` compares the signer with `ProgramData.upgrade_authority_address` and uses `init` on the fixed `["config"]` PDA, so it succeeds once and cannot be front-run.                                        |
| Only registered financiers open leases             | `create_lease` requires the `["financier", financier]` PDA.                                                                                                                                                       |
| Only allowlisted payment mints                     | `create_lease` requires the `["allowed_mint", mint]` PDA.                                                                                                                                                         |
| Blockable or clawback payment mints rejected       | `allow_mint`, and again `create_lease`, reject Token-2022 mints with `TransferFeeConfig`, `TransferHook`, `Pausable`, `NonTransferable`, `PermanentDelegate`, `DefaultAccountState` or `MintCloseAuthority`.      |
| One title token per lease, fixed supply            | `create_lease` creates a fresh Token-2022 mint with decimals 0 and no freeze authority, mints 1 to a vault owned by the lease PDA, then removes the mint authority. Nobody can mint more or freeze holders.       |
| Donations cannot block an unwind                   | No extra title tokens can exist. SOL sent to the vault or mint goes to the financier when they are closed.                                                                                                        |
| Title goes only to the right party                 | `claim_title` sends it only to the rider's associated token account, and only from a `Completed` lease. `reclaim_title` sends it only to the financier's, and only from a `Defaulted` lease past the cure window. |
| Unwinds return everything                          | `cancel_offer`, `decline_offer` and `expire_offer` burn the title, close the vault, title mint and lease, and refund all rent to the financier.                                                                   |
| No close with the title in escrow                  | `close_lease` needs `Completed` or `Repossessed` and `title_in_escrow == false`, so the vault (owned by the lease PDA) cannot be stranded.                                                                        |
| Bounded history per lease                          | `ceil(price / installment) <= max_installments`.                                                                                                                                                                  |
| Minimum period and grace                           | `period_secs >= min_period_secs`, `grace_secs >= min_grace_secs`, both `<= MAX_TERM_SECS` (10 x 366 days).                                                                                                        |
| Offers cannot hold a VIN forever                   | `expire_offer` lets anyone close an `Offered` lease after `offered_at + offer_ttl_secs`.                                                                                                                          |
| No record without the rider's signature            | `RiderRecord` is created only in `accept_lease`, where the rider is a `Signer` and pays the rent.                                                                                                                 |
| Rider signs for exact terms, counterparty, mint    | `accept_lease` checks `has_one` rider, financier and mint, and compares the restated terms (`TermsMismatch`).                                                                                                     |
| No self-lease with one key                         | `create_lease` rejects `rider == financier`.                                                                                                                                                                      |
| Payments go only to the financier                  | `pay_installment` requires `mint == lease.mint`, a source token account owned by the signing payer, and a destination owned by `lease.financier`.                                                                 |
| Amount is fixed by the lease                       | `min(installment, price - paid)`.                                                                                                                                                                                 |
| Defaults only after due plus grace, once per lapse | `mark_default` requires `Active` and `now > next_due_ts + grace_secs`. A curing payment re-anchors the due date a full period after `now`.                                                                        |
| Rider keeps a cure window                          | `reclaim_title` needs `now > next_due_ts + grace_secs + period_secs`. Until then the rider can cure.                                                                                                              |
| Repossession is terminal                           | `Repossessed` rejects pay, default, lock and accept. Only `close_lease` remains.                                                                                                                                  |
| Admin changes never touch live leases              | Revoke and disallow only close the registry or allowlist PDA.                                                                                                                                                     |
| No partial writes                                  | Transition functions compute every new value with checked arithmetic before writing any of them. A failed CPI reverts the transaction.                                                                            |

## What is advisory

`Lease.immobilized` and the `ImmobilizedSet` event are a request from the financier to an off-chain tracker on the bike. The program does not and cannot stop a bike. No tracker, oracle or hardware integration exists in this repo. `Repossessed` likewise only records that the financier took the title token back; recovering the physical bike is off chain.

## What it deliberately does not do

- **Legal title.** The title token is a custody receipt for the lease, not proof that the bike belongs to anyone. Ownership transfer happens off-chain.
- **VIN verification.** The program stores whatever 32 bytes it is given. Registration means the admin trusts the financier, not that any VIN is real or owned by them.
- **Payment escrow.** Installments go straight from the payer to the financier. Only the title token is escrowed.
- **Identity.** A rider is a wallet address.
- **Transfer restrictions on titles.** Title tokens are ordinary Token-2022 tokens once released.
- **Config changes.** No `update_config`, no admin rotation.

## Known residual risks

Severity tags come from the review rounds below. Untagged items are design limits.

- **Title not unique per VIN (Medium, round 3, deferred).** After a lease is closed, any registered financier can open a new lease on the same VIN hash, which mints a second title token. The holder of the first title is not asked and nothing links the two. A title token says "this lease completed or was repossessed", not "this is the only claim on this bike".
- **Record inflation by a registered financier (Medium, round 2, deferred).** `max_installments` caps payments per lease, not per financier or per rider. A registered financier with a second key as rider can open many small leases and pay them on time. Paying ahead also counts every installment as on time.
- **Only the financier can close a finished lease (Low, round 3, deferred).** A `Completed` lease whose title was claimed, or a `Repossessed` lease, keeps its VIN occupied until the financier calls `close_lease`.
- **Title mint rent is permanently locked (Low, round 3, deferred).** After claim or reclaim the title mint stays open and no instruction closes it.
- **VIN held through an accepted lease (Low, round 2, deferred).** A registered financier who accepts with a colluding rider key holds the VIN as long as the lease stays `Active`.
- **`accept_lease` does not check TTL or registry (Low, round 2, deferred).** An offer past its TTL can still be accepted until someone expires it, and an offer from a financier revoked after creating it can still be accepted.
- **No admin rotation or `update_config` (Low, round 2, deferred).** A lost or compromised admin key cannot be replaced without a fresh deploy.
- **Old-layout leases stranded (Low round 2, Info round 3).** Lease accounts from earlier builds do not deserialize, so no instruction can close them. Their VINs stay reserved on this program ID. On devnet this affects only old demo data.
- **Rider self-stranding (Info, round 3).** A rider can leave their own position unrecoverable, for example by losing the wallet key that holds the title or the record. The program has no recovery path.
- **Titles are freely transferable (Info, round 3).** After claim or reclaim the token can move to any wallet. Its holder may have nothing to do with the bike or the lease.
- **Freeze authority on payment mints.** Not checked, because most stablecoins (USDC included) have one. Allowlisting a mint is the admin trusting its freeze authority.
- **Mixed-mint `total_paid`.** `RiderRecord.total_paid` is a raw sum across mints and decimals. Per-mint amounts are only in `InstallmentPaid` events.
- **Repossession ends the cure.** After `reclaim_title` the rider can no longer pay on chain, and the default stays in the record.
- **Public, permanent defaults.** Counters only grow. A default cannot be removed or annotated.
- **Event logs.** Events use `emit!`, which writes to program logs. Logs can be truncated, so account state is authoritative.
- **Upgradeable program.** The upgrade authority can change every rule above.
- **Short periods.** The devnet config allows 10-second periods and zero grace for the demo. Production needs a day-scale minimum, which means a fresh deploy.
- **Cluster clock.** Timing uses `Clock::unix_timestamp`, which can differ from wall time by seconds.

## How to weigh a RiderRecord

A `RiderRecord` is one account per rider wallet, aggregated across every financier and every mint. Read it as "what registered lenders recorded", not as a score.

1. **Treat no record as unknown.** A missing record means the address never accepted a lease. It is not a clean record and not a bad one.
2. **Weigh per registered financier.** Rebuild the history from `InstallmentPaid`, `LeaseDefaulted`, `LeaseCompleted`, `TitleClaimed` and `TitleReclaimed` events, which each name the financier. Check whether each financier is still registered.
3. **A record is only as good as the least careful registered financier.** Any registered financier can add on-time payments for a rider key it controls.
4. **Split by mint.** Use `mint` and `amount` from each `InstallmentPaid`. Do not compare `total_paid` across riders.
5. **Check timing.** Payments far ahead of their due dates, or many leases at the installment cap, suggest farming.
6. **Include closed leases.** Closed leases disappear from `getProgramAccounts`. Their counters stay in the record and their events stay in transaction history.
7. **Do not read a title token as a credit signal on its own.** Titles are transferable, and a VIN can have more than one.

## Independent review

Three review rounds were run, each by a fresh AI agent with no prior context on the project, reading the program source and tests. These are AI reviews, not a professional security audit. No human auditor has reviewed this code.

### Round 1 findings and responses

| Severity | Finding                                                                                                      | What changed                                                                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High     | VIN squatting: any anonymous key could open an offer on any VIN hash and never release it.                   | `create_lease` now needs a registered financier. Offers record `offered_at` and anyone can call `expire_offer` after `offer_ttl_secs`.                                                            |
| Medium   | Rider self-farming: one person with a second key could build a perfect record cheaply.                       | Registry gates who can open leases. `max_installments` caps payments per lease (a 1000 x 1-unit lease is rejected in `config.test.ts`). `min_period_secs` and `min_grace_secs` bound term length. |
| Medium   | Hostile mint control: the financier could pick a mint whose authority blocks, claws back or alters payments. | Admin mint allowlist. The extension blocklist grew from four to seven and is checked at `allow_mint` and again at `create_lease`. Freeze authority remains a trust decision at allowlisting.      |
| Low      | Credit report mixed units across mints.                                                                      | The app's Credit report shows each lease in its own mint's decimals. `total_paid` on chain is unchanged and documented as a raw sum.                                                              |
| Low      | `emit!` output can be truncated in logs.                                                                     | Disclosed. Events still use `emit!`.                                                                                                                                                              |
| Low      | Short periods are a footgun.                                                                                 | `min_period_secs` and `min_grace_secs` in the config.                                                                                                                                             |

### Round 2 verdict

No Critical or High findings. Disclosed and not fixed: Medium, a registered financier can inflate a record with many tiny leases. Lows: a registered financier can hold a VIN through an accepted lease; `accept_lease` does not check TTL or registry; no admin rotation or `update_config`; old-layout leases stuck on the same program ID.

### Round 3 verdict (title token)

No Critical or High findings.

- Medium: title not unique per VIN. Re-leasing a VIN mints a second title and the old holder is not asked.
- Low: only the financier can close a finished lease, so a VIN can stay occupied.
- Low: title mint rent is permanently locked.
- Info: rider self-stranding; the layout change strands old-layout VINs; titles are freely transferable.

Fixed during development: `reclaim_title` now ignores the lock flag, so repossession works with the lock engaged, and clears it as part of the transition.

Disclosed and deferred:

- a VIN registry that hands the existing title token back into escrow when a VIN is leased again, so one VIN has one title;
- permissionless `close_lease` once the title is out of escrow, so a finished lease cannot keep a VIN occupied;
- a `close_title_mint` instruction for title mints whose supply has been burned to 0, to recover the locked rent;
- VIN attestation, so a title can be tied to a verified vehicle.
