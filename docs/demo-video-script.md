# Demo video script

Target length: 2 to 3 minutes. Two sources of footage:

- **Terminal:** `npm run demo:devnet` (`anchor/scripts/demo.ts`). It prints the config, has the admin (CLI wallet) register a fresh financier and allowlist a fresh mint, then runs offer, accept, two payments, an early `mark_default` rejection, a 33 s wait, default, lock signal, late cure payment, and a cancelled offer, and prints every signature with an Explorer link.
- **App:** the Expo app on Android with three tabs, Rider, Financier and Credit report.

Every line marked [VERIFY ON DEVICE] depends on a device run that has not happened yet. Do not say it on camera until you have seen it work.

## Pre-record checklist

1. **Program upgraded on devnet.** Run `npm run anchor:deploy:devnet`, then `solana program show EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq -u devnet` and confirm "Last Deployed In Slot" is newer than your last `anchor build`. If the deploy fails on account size, extend the program data account first (`solana program extend <program id> <extra bytes> -u devnet`).
2. **CLI wallet is the upgrade authority.** `solana address` must match the "Authority" line from `solana program show`. The same wallet becomes admin at `init_config`, and the demo uses it to register financiers and allowlist mints.
3. **Config initialized, once.** `npm run admin -- show-config`. If it says no config yet, run `npm run admin -- init-config 10 0 520 86400` (min period 10 s, min grace 0 s, max 520 installments, offers expire after one day). This cannot be changed later. The demo's 20 s period, 5 s grace and 3 installments fit inside these bounds.
4. **Devnet SOL.** `solana balance -u devnet` on the CLI wallet. The demo funds three fresh keys with 0.05 SOL each, pays for a mint, two token accounts, a financier registration and a mint allowlist entry. Keep at least 0.5 SOL. Airdrop once if short (`solana airdrop 1 -u devnet`); the faucet rate-limits.
5. **Dry run the terminal demo** once before recording, so a faucet or RPC failure does not happen on camera.
6. **Mint for the app** (skip if you only record the terminal):
   ```bash
   spl-token create-token --decimals 6 -u devnet                    # note the mint address
   spl-token create-account <MINT> --owner <RIDER_WALLET> --fee-payer ~/.config/solana/id.json -u devnet
   spl-token create-account <MINT> --owner <FINANCIER_WALLET> --fee-payer ~/.config/solana/id.json -u devnet
   spl-token mint <MINT> 10 <RIDER_TOKEN_ACCOUNT> -u devnet
   ```
   The app pays from the payer's associated token account to the financier's associated token account. It does not create them, so both must exist before the first payment.
7. **Admin setup for the app.** Register the phone's financier wallet and allowlist the mint from step 6:
   ```bash
   npm run admin -- register-financier <FINANCIER_WALLET>
   npm run admin -- allow-mint <MINT>
   ```
   Without these, the Financier tab shows "This wallet is not a registered lender" or "This mint is not allowlisted" and `create_lease` fails. [VERIFY ON DEVICE]
8. **Wallets on the phone.** A Mobile Wallet Adapter wallet on Android set to devnet, with two accounts: one financier, one rider (the program rejects a lease where they are the same address). Both need a little devnet SOL. The rider pays the `RiderRecord` rent on first accept. [VERIFY ON DEVICE] that the wallet lets you disconnect and reconnect as the other account.
9. **App fields.** In the Financier tab, replace the **Token mint** field (it defaults to Circle's devnet USDC, `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`, which is not allowlisted unless you allowlist it) with the mint from step 6. Set **Period (seconds)** and **Grace (seconds)** short enough to show a default on camera, for example 60 and 10, instead of the defaults of one week and one day. Keep price / installment at or under 520 payments.
10. **Screen setup.** Terminal font large, dark background, window wide enough that Explorer URLs do not wrap mid-line. Browser tab open on Solana Explorer, devnet.

## Shot list and script (about 2 min 55 s)

| Time      | On screen                                                                                                                          | What I say                                                                                                                                                                                                                                                                                 |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0:00-0:15 | README top: one-line pitch and program ID.                                                                                         | "zipmotor is a Solana program for pay-as-you-go motorcycle leases. Two ideas: one lease account per bike, seeded by the VIN hash, and a repayment record the rider creates by signing and any lender can read."                                                                            |
| 0:15-0:30 | `state.rs`: `Lease` seeds and `RiderRecord` struct.                                                                                | "The lease PDA is seeded by the VIN hash, so a second open lease on the same bike fails at init. The rider record is created only in accept_lease, with the rider as signer. Nobody can attach a history to a wallet that never signed."                                                   |
| 0:30-0:45 | Terminal: run `npm run demo:devnet`. Keys, mint, `config {...}`, `[tx] register_financier`, `[tx] allow_mint`.                     | "Fresh keys and a fresh test mint every run. The program is permissioned: the admin, which is the program's upgrade authority, registers this financier and allowlists this mint. Without both, create_lease is rejected, so anonymous keys cannot squat VINs or farm records."            |
| 0:45-0:55 | `create_lease A (offer)`, `lease A offered`.                                                                                       | "The financier offers a lease: three tokens, one per installment. Status is Offered, and nothing exists for the rider yet. If nobody accepts, anyone can expire the offer after a day."                                                                                                    |
| 0:55-1:10 | `accept_lease A`, `lease A accepted`, rider record printed.                                                                        | "The rider accepts and restates the terms. If the financier had swapped the terms, this would fail with TermsMismatch. The rider's record now exists, paid for by the rider."                                                                                                              |
| 1:10-1:20 | `pay_installment A #1`, `#2`, `onTime: 2`.                                                                                         | "Two on-time payments. Tokens go straight to the financier with transfer_checked. The program holds no funds."                                                                                                                                                                             |
| 1:20-1:40 | `mark_default before due+grace: rejected as expected`, then `waiting 33s`.                                                         | "Lease B is never paid. Anyone can call mark_default, but not before due plus grace: that early call was rejected. While we wait: a default counts once per lapse, and a late payment re-anchors the due date a full period after the payment, so the same lapse cannot be counted twice." |
| 1:40-1:55 | `mark_default B`, `set_immobilized B true`, `lease B defaulted + immobilized`, `defaults: 1`.                                      | "A third wallet marks it defaulted. The financier raises the immobilized flag. To be clear, that is a signal for a tracker on the bike. The program cannot stop a motorcycle, and there is no tracker integration yet."                                                                    |
| 1:55-2:05 | `pay_installment B (late, cures)`, `lease B cured`, `onTime: 2, late: 1, defaults: 1`.                                             | "The rider pays late. The lease is Active again, the flag is cleared automatically, and the record keeps the late payment and the default."                                                                                                                                                |
| 2:05-2:15 | `cancel_offer C`, then the `Signatures:` block. Click one link into Explorer and show the program logs.                            | "An unaccepted offer can be cancelled, which frees the VIN. Every step is a devnet transaction, and every event names the financier and the mint."                                                                                                                                         |
| 2:15-2:35 | Phone, Financier tab: fill the Offer a lease form, tap Create offer. Rider tab: offer card, Accept these terms. [VERIFY ON DEVICE] | "The same flow in the Android app, signing with Mobile Wallet Adapter. The financier makes an offer; the rider sees the exact terms, when the offer expires, and the one-time rent before accepting." [VERIFY ON DEVICE]                                                                   |
| 2:35-2:50 | Phone, Credit report tab: paste the rider address, Load report. Counters, on-time rate, lease list. [VERIFY ON DEVICE]             | "The Credit report reads any rider's record without a wallet: on-time, late, defaults, completed, which financiers wrote it, and whether they are registered. It is raw history, not a score." [VERIFY ON DEVICE]                                                                          |
| 2:50-2:55 | README "What it does not do" and Status table.                                                                                     | "What this is not: no repossession, no VIN verification, no rider identity. A paid-off lease is complete on chain; ownership transfer happens off-chain. Two AI security reviews are in the repo, and this is not a professional audit."                                                   |

Cut the wait at 1:20-1:40 in editing if the narration runs short of 33 s.

## 60 second pitch

> Motorcycle taxi riders finance their bikes, and two things make that expensive. A rider's repayment history stays with one lender, and one bike can be pledged to two lenders.
>
> zipmotor is a Solana program that does two narrow things. Each lease account is seeded by the bike's VIN hash, so a bike can only have one open lease through the program. And when a rider signs to accept a lease, they create a repayment record that counts on-time payments, late payments, defaults and completed leases, readable by any lender.
>
> Only registered lenders can open leases, only in allowlisted tokens, and unaccepted offers expire. The rules are on chain: the rider accepts exact terms, defaults count once per lapse and only after the grace period, a late payment cures the lease, and a lender has to wait out a cure window before closing a defaulted lease. The lock flag for a bike tracker is a signal, not enforcement.
>
> What it does not do yet: repossession, VIN verification, rider identity, or fiat payments. Ownership transfer happens off-chain. The record is only as good as the least careful registered lender, and the repo says how to weigh it. We are looking for one lender willing to run a small pilot.

Do not add numbers (riders, default rates, market size) unless you have a source.

## Fallback if the phone build is unavailable

1. Record the full terminal demo, including the admin beat, and the Explorer click-through. That covers every instruction shown above except the app.
2. For the app section, show whatever exists without claiming it ran: the screen code in `src/features/zipmotor/` (`financier-view.tsx`, `rider-view.tsx`, `credit-report-view.tsx`), or the app in an emulator if it builds there.
3. Say it on camera, plainly: "The Android app is written against the same generated client, but I have not run it on a device yet, so I am showing the code instead of a live run."
4. Drop every [VERIFY ON DEVICE] line from the narration.
5. If devnet itself is down or the upgrade has not landed, run the same demo against a local validator (see `anchor/scripts/DEMO.md`, "Rehearsing locally", which includes `init-config`) and say that it is a local validator, not devnet. The Explorer links then point at a custom cluster URL.
