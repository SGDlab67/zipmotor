# Security and trust model

Scope: the Anchor program in `anchor/programs/zipmotor/src` at the current commit, and how its accounts should be read. The app is a client; it adds no trust.

## Roles

| Role                 | Who                                     | Can                                                                                                     |
| -------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Upgrade authority    | Key set on the program's `ProgramData`  | Replace the program. Call `init_config` once and become admin.                                          |
| Admin                | `config.admin`, fixed at `init_config`  | Register and revoke financiers, allow and disallow mints. No power over existing leases or records.     |
| Registered financier | Key with a `["financier", key]` account | Open offers in allowlisted mints; cancel, lock, unlock and close their own leases.                      |
| Rider                | Address named in an offer               | Accept or decline that offer. Creates their own `RiderRecord` on first accept.                          |
| Anyone               | Any signer                              | Pay a lease, call `mark_default` once past due plus grace, call `expire_offer` once the TTL has passed. |

## What the program enforces

| Property                                           | How                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Only the upgrade authority sets up the program     | `init_config` compares the signer with `ProgramData.upgrade_authority_address` and uses `init` on the fixed `["config"]` PDA, so it succeeds once and cannot be front-run.                                                                                                                                                                      |
| Only registered financiers open leases             | `create_lease` requires the `["financier", financier]` PDA. Anonymous keys cannot reserve a VIN or write to anyone's record.                                                                                                                                                                                                                    |
| Only allowlisted mints                             | `create_lease` requires the `["allowed_mint", mint]` PDA.                                                                                                                                                                                                                                                                                       |
| Blockable or clawback mints rejected               | `allow_mint`, and again `create_lease`, reject Token-2022 mints with `TransferFeeConfig`, `TransferHook`, `Pausable`, `NonTransferable`, `PermanentDelegate`, `DefaultAccountState` or `MintCloseAuthority`. Blocking `MintCloseAuthority` means an allowlisted mint cannot be closed and re-created at the same address with other extensions. |
| Bounded history per lease                          | `ceil(price / installment) <= max_installments`, so one lease records at most that many payments.                                                                                                                                                                                                                                               |
| Minimum period and grace                           | `period_secs >= min_period_secs`, `grace_secs >= min_grace_secs`, both `<= MAX_TERM_SECS` (10 x 366 days).                                                                                                                                                                                                                                      |
| Offers cannot hold a VIN forever                   | `expire_offer` lets anyone close an `Offered` lease after `offered_at + offer_ttl_secs`. Rent goes to the financier. It never closes an accepted lease.                                                                                                                                                                                         |
| No record without the rider's signature            | `RiderRecord` is created only in `accept_lease`, where the rider is a `Signer` and pays the rent.                                                                                                                                                                                                                                               |
| Rider signs for exact terms, counterparty, mint    | `accept_lease` checks `has_one` rider, financier and mint, and compares the restated terms (`TermsMismatch`).                                                                                                                                                                                                                                   |
| No self-lease with one key                         | `create_lease` rejects `rider == financier`.                                                                                                                                                                                                                                                                                                    |
| Payments go only to the financier                  | `pay_installment` requires `mint == lease.mint`, a source token account owned by the signing payer, and a destination owned by `lease.financier`. `transfer_checked` with the mint's decimals.                                                                                                                                                  |
| Amount is fixed by the lease                       | `min(installment, price - paid)`. The payer cannot choose it.                                                                                                                                                                                                                                                                                   |
| Defaults only after due plus grace, once per lapse | `mark_default` requires `Active` and `now > next_due_ts + grace_secs`. A defaulted lease is no longer `Active`; a curing payment re-anchors the due date a full period after `now`.                                                                                                                                                             |
| Lock flag only when justified                      | `set_immobilized(true)` requires the financier and a `Defaulted` or past-due `Active` lease. Any accepted payment clears it.                                                                                                                                                                                                                    |
| Rider keeps a cure window                          | `close_lease` on a `Defaulted` lease needs the lock flag cleared and `now > next_due_ts + grace_secs + period_secs`. `Active` and `Offered` leases cannot be closed.                                                                                                                                                                            |
| Admin changes never touch live leases              | Revoke and disallow only close the registry or allowlist PDA. Accept, pay, default, lock, cancel and close do not read them.                                                                                                                                                                                                                    |
| No partial writes                                  | Transition functions compute every new value with checked arithmetic before writing any of them. A failed transfer reverts the transaction.                                                                                                                                                                                                     |

## What is advisory

`Lease.immobilized` and the `ImmobilizedSet` event are a request from the financier to an off-chain tracker on the bike. The program records the request and the rules for when it may be made. It does not and cannot stop a bike. No tracker, oracle or hardware integration exists in this repo.

## What it deliberately does not do

- **Repossession.** `Defaulted` is a status. Recovering the bike is off chain.
- **VIN verification.** The program stores whatever 32 bytes it is given. Registration means the admin trusts the financier, not that any VIN is real or owned by them.
- **Escrow.** Installments go straight from the payer to the financier. There is no vault to drain, and no protection for the rider if the financier disappears.
- **Identity.** A rider is a wallet address. Nothing links it to a person.
- **Ownership transfer.** `Completed` means fully paid on chain. Ownership transfer happens off-chain.
- **Config changes.** No `update_config`, no admin rotation.

## Known residual risks

Severity tags come from the second review round (below); untagged items are design limits.

- **Record inflation by a registered financier (Medium, disclosed, not fixed).** `max_installments` caps payments per lease, not per financier or per rider. A registered financier with a second key as rider can open many small leases and pay them all on time. Paying ahead also counts every installment as on time, because `on_time` counts payments, not elapsed periods.
- **VIN held through an accepted lease (Low, disclosed, not fixed).** Offer TTL stops a VIN being held by an unaccepted offer. A registered financier who accepts with a colluding rider key holds the VIN as long as the lease stays `Active`, which can be up to `max_installments` periods.
- **`accept_lease` does not check TTL or registry (Low, disclosed, not fixed).** An offer past its TTL can still be accepted until someone calls `expire_offer`, and an offer from a financier revoked after creating it can still be accepted.
- **No admin rotation or `update_config` (Low, disclosed, not fixed).** A lost or compromised admin key cannot be replaced, and parameters cannot be tightened, without a fresh deploy.
- **Old-layout leases stuck on the same program ID (Low, disclosed, not fixed).** Lease accounts from earlier builds do not deserialize, so no instruction can close them. Their VINs stay reserved and their rent stays locked. On devnet this affects only old demo data.
- **Freeze authority.** Not checked, because most stablecoins (USDC included) have one. Allowlisting a mint is the admin trusting its freeze authority not to freeze riders and push them into default.
- **Mixed-mint `total_paid`.** `RiderRecord.total_paid` is a raw sum of base units across mints and decimals. Per-mint amounts are only in `InstallmentPaid` events.
- **Other Token-2022 extensions.** Anything not on the seven-item blocklist is the admin's judgment at `allow_mint`.
- **`close_lease` ends the cure.** After the cure window, a financier who clears the lock can close a defaulted lease. The rider can no longer pay on chain, the default stays in the record, and the VIN can be leased again. The program does not track who holds the bike.
- **Public, permanent defaults.** Counters only grow. A default cannot be removed or annotated, whatever its cause.
- **Event logs.** Events use `emit!`, which writes to program logs. Logs can be truncated, so a missing event is not proof that nothing happened; account state is authoritative.
- **Upgradeable program.** The upgrade authority can change every rule above. There is no upgrade-authority plan yet.
- **Short periods.** The devnet config allows 10-second periods and zero grace for the demo. With those values, ordinary network delay can make a payment late. Production needs a day-scale minimum, which means a fresh deploy.
- **Cluster clock.** Timing uses `Clock::unix_timestamp`, which can differ from wall time by seconds.

## How to weigh a RiderRecord

A `RiderRecord` is one account per rider wallet, aggregated across every financier and every mint. Read it as "what registered lenders recorded", not as a score.

1. **Treat no record as unknown.** A missing record means the address never accepted a lease. It is not a clean record and not a bad one.
2. **Weigh per registered financier.** Rebuild the history from `InstallmentPaid`, `LeaseDefaulted` and `LeaseCompleted` events, which each name the financier. Check whether each financier is still registered. Many on-time payments to one financier say less than a few to each of several.
3. **A record is only as good as the least careful registered financier.** Any registered financier can add on-time payments for a rider key it controls. Registration bounds who can write; it does not make every writer honest.
4. **Split by mint.** Use `mint` and `amount` from each `InstallmentPaid`. Do not compare `total_paid` across riders.
5. **Check timing.** Payments far ahead of their due dates, or many leases at the installment cap, suggest farming.
6. **Include closed leases.** Closed leases disappear from `getProgramAccounts`, so the app lists only open ones. Their counters stay in the record and their events stay in transaction history.
7. **Read defaults in context.** Check the financier and mint on each `LeaseDefaulted`, and who holds that mint's freeze authority.

No indexer exists yet. The app's Credit report tab shows the counters, the open leases with each financier's registration status, and the number of distinct financiers.

## Independent review

Two review rounds were run by a fresh AI agent with no prior context on the project, reading the program source and tests. These are AI reviews, not a professional security audit. No human auditor has reviewed this code.

### Round 1 findings and responses

| Severity | Finding                                                                                                      | What changed                                                                                                                                                                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High     | VIN squatting: any anonymous key could open an offer on any VIN hash and never release it.                   | `create_lease` now needs a registered financier. Offers record `offered_at` and anyone can call `expire_offer` after `offer_ttl_secs`.                                                                                                                                |
| Medium   | Rider self-farming: one person with a second key could build a perfect record cheaply.                       | Registry gates who can open leases. `max_installments` caps payments per lease (a 1000 x 1-unit lease is rejected in `config.test.ts`). `min_period_secs` and `min_grace_secs` bound term length.                                                                     |
| Medium   | Hostile mint control: the financier could pick a mint whose authority blocks, claws back or alters payments. | Admin mint allowlist. The extension blocklist grew from four to seven (`PermanentDelegate`, `DefaultAccountState`, `MintCloseAuthority` added) and is checked at `allow_mint` and again at `create_lease`. Freeze authority remains a trust decision at allowlisting. |
| Low      | Credit report mixed units across mints.                                                                      | The app's Credit report shows each lease in its own mint's decimals. `total_paid` on chain is unchanged and documented as a raw sum.                                                                                                                                  |
| Low      | `emit!` output can be truncated in logs.                                                                     | Disclosed above. Events still use `emit!`; account state is the source of truth.                                                                                                                                                                                      |
| Low      | Short periods are a footgun.                                                                                 | `min_period_secs` and `min_grace_secs` in the config. The devnet values are deliberately small for the demo; production would use day-scale minimums.                                                                                                                 |

### Round 2 verdict

No Critical or High findings. Remaining items, all disclosed in [Known residual risks](#known-residual-risks) and not fixed in this version:

- Medium: a registered financier can still inflate a record by opening many tiny leases.
- Low: a registered financier can hold a VIN through an accepted lease.
- Low: `accept_lease` does not check the offer TTL or the financier registry.
- Low: no admin rotation and no `update_config`.
- Low: old-layout leases are stuck on the same program ID.
