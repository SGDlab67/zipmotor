# zipmotor

Pay-as-you-go motorcycle leases on Solana. A financier opens a lease for one bike, the rider pays small installments in a stablecoin, and every payment is written to a portable on-chain repayment record.

Built for the Dev3pack hackathon.

- Devnet program: [`EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq`](https://explorer.solana.com/address/EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq?cluster=devnet)
- Demo walkthrough: [anchor/scripts/DEMO.md](anchor/scripts/DEMO.md)

## The problem

Motorcycle taxis are how many riders earn a living, and most of them cannot get a loan:

- **Riders have no credit history.** Years of on-time payments to one lender are invisible to the next lender.
- **Financiers fear default and double-financing.** The same bike can be pledged to two lenders, and a bad borrower can restart elsewhere with a clean slate.

zipmotor addresses these with two on-chain pieces:

1. **One lease per bike.** The lease account is a PDA seeded by the hash of the bike's VIN. A second lease for the same VIN fails at account creation, so a bike cannot be financed twice through this program.
2. **A portable `RiderRecord`.** A PDA seeded by the rider's wallet that counts completed leases, on-time payments, late payments, defaults and total paid. Any financier can read it without asking the previous lender.

## How it works

Three instructions, all in `anchor/programs/zipmotor/src`.

| Instruction | Who signs | What it does |
|---|---|---|
| `create_lease(vin_hash, price, installment, period_secs, grace_secs)` | Financier | Creates the `Lease` PDA and, if needed, the rider's `RiderRecord`. The financier pays rent. The rider does not need to sign. First payment is due `period_secs` after creation. |
| `pay_installment` | Payer (normally the rider, but anyone with the right token account) | Transfers `min(installment, price - paid)` of the lease's token from the payer to the financier with `transfer_checked`, then updates the lease and the rider record. |
| `mark_default` | Anyone | Sets the lease to `Defaulted` and adds 1 to `defaults`, only if the lease is `Active` and the current time is past `next_due_ts + grace_secs`. |

### Accounts

- `Lease`, PDA seeds `["lease", vin_hash]`: `vin_hash`, `financier`, `rider`, `mint`, `price`, `installment`, `period_secs`, `grace_secs`, `paid`, `next_due_ts`, `status` (`Active`, `Defaulted`, `Completed`), `bump`.
- `RiderRecord`, PDA seeds `["rider", rider_pubkey]`: `rider`, `leases_completed`, `on_time`, `late`, `defaults`, `total_paid`.

### Grace-window logic

- A payment is **on time** if `now <= next_due_ts + grace_secs` and the lease is `Active`. Otherwise it counts as **late**.
- `mark_default` needs `now > next_due_ts + grace_secs` and status `Active`.
- Every payment moves `next_due_ts` forward by one `period_secs`, measured from the previous due date (not from the payment time).
- A defaulted lease can be cured: paying it again is allowed, counts as late, and sets the status back to `Active`. The `defaults` count stays.
- When `paid >= price` the lease becomes `Completed` and `leases_completed` goes up. Payments on a completed lease are rejected.
- `create_lease` rejects terms unless `price > 0`, `0 < installment <= price`, `period_secs > 0` and `grace_secs >= 0`.

### What the code does not do

Be clear about the limits. The program is a ledger and a lock on the VIN hash, not an enforcement system.

- **No repossession and no bike lock.** `Defaulted` is a status flag. Nothing on-chain disables a motorcycle, moves a title, or triggers a recovery. A real deployment would need an off-chain or hardware integration (for example an IoT immobilizer that reads lease status).
- **No ownership transfer.** `Completed` marks the lease as paid off. There is no title or NFT.
- **No VIN verification.** The program stores a 32-byte hash it is given. It does not check that the VIN is real, that the financier owns the bike, or that the hash matches a physical vehicle. Double-financing is blocked only among leases made through this program.
- **No escrow.** Installments go straight from the payer to the financier's token account. The program holds no funds.
- **Any SPL token mint is accepted.** The financier picks the mint at creation. There is no allow-list, so a rider should only trust leases in a mint they recognize.
- **A `RiderRecord` is only as honest as the financiers writing to it.** Anyone can create a lease naming any rider, which creates that rider's record. Counters only change through `pay_installment` and `mark_default`, but the program has no reputation or sybil model.
- **No tests for the Rust side beyond one unit test** (`is_on_time`). The end-to-end behavior is covered by the TypeScript test against a live cluster.

## Architecture

```
anchor/programs/zipmotor   Anchor program (Rust): create_lease, pay_installment, mark_default
anchor/target/idl          IDL produced by `anchor build`
anchor/src/client/js       Typed TypeScript client generated from the IDL by Codama (@solana/kit)
anchor/tests               Vitest end-to-end test using the generated client
src                        Expo / React Native app using Mobile Wallet Adapter
```

- **Program:** Anchor 1.1.2, token transfers through `anchor_spl::token_interface`, so both SPL Token and Token-2022 mints work.
- **Client:** `npm run codama:js` regenerates `anchor/src/client/js/generated` from `anchor/target/idl/zipmotor.json`. The app imports it through the `@project/anchor` alias.
- **App:** Expo with [Uniwind](https://uniwind.dev/), [@solana/kit](https://www.solanakit.com/) and [@wallet-ui/react-native-kit](https://wallet-ui.dev/), signing through Mobile Wallet Adapter on Android.

## Run it

Prerequisites: Node, [Rust](https://www.rust-lang.org/tools/install), [Solana CLI](https://solana.com/docs/intro/installation), [Anchor](https://www.anchor-lang.com/docs/installation), and a funded wallet at `~/.config/solana/id.json`. Anchor's toolchain version is pinned in `anchor/Anchor.toml` and `anchor/rust-toolchain.toml`.

```bash
npm install
```

**Program tests**

```bash
npm run anchor:test
```

Builds the program, starts a local validator, deploys, and runs `anchor/tests/zipmotor.test.ts`. The test creates a lease, checks that a second financier cannot lease the same VIN, pays on time, waits past the grace window and marks default, cures with late payments until the lease completes, and checks that paying a completed lease fails. It uses short periods (4 s period, 2 s grace) and sleeps 15 s for the default step.

The test also runs against devnet (its default when `ANCHOR_PROVIDER_URL` is unset). That needs devnet SOL in your CLI wallet, which funds three throwaway signers:

```bash
cd anchor && npx vitest run --testTimeout=60000
```

**Build and regenerate the client**

```bash
npm run anchor:build
npm run codama:js
```

**Deploy to devnet**

```bash
npm run anchor:deploy:devnet
```

**Mobile app**

```bash
npm run android      # development build on an emulator or device
npm run dev          # Metro for an existing dev client
```

The app targets devnet. The wallet needs a little devnet SOL for fees and rent, and a balance of the lease's token to pay installments.

Full demo script with commands: [anchor/scripts/DEMO.md](anchor/scripts/DEMO.md).

## Status

Done:

- Anchor program with three instructions, deployed to devnet at the address above.
- One-lease-per-VIN lock, grace-window default, cure by late payment, completion, and rider record counters.
- Generated Codama client and an end-to-end test covering the flows above.

Not done:

- Repossession, bike immobilization, or any off-chain enforcement (see "What the code does not do").
- VIN verification, financier identity, or mint allow-listing.
- Reading `RiderRecord` as a credit score: no scoring model, only raw counters.
- Security audit. This is hackathon code.
- Mainnet deployment and a final upgrade-authority plan.
- iOS (Mobile Wallet Adapter flow targets Android).
- Mobile app screens for every instruction (financier create, rider pay, mark default), written and type-checked. Not yet run on a device.

## Team

TODO: names, roles, contact handles.

## License

Apache License 2.0, see [LICENSE](LICENSE). TODO: confirm the copyright holder.
