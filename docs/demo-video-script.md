# Demo video script

Target length: about 3 minutes. Two sources of footage:

- **Terminal:** `npm run demo:devnet` (`anchor/scripts/demo.ts`). It prints the config, has the admin (CLI wallet) register a fresh financier and allowlist a fresh mint, then runs four leases:
  - **A:** offer (title token minted into escrow), accept, three payments, `claim_title` to the rider, close.
  - **B:** default, lock, late cure payment.
  - **D:** default, cure window passes, `reclaim_title` to the financier (repossession), close.
  - **C:** offer, then cancel (title burned).

  It prints every signature with an Explorer link. Two waits are built in: 33 s for due plus grace, then the rest of D's cure window.

- **App:** the Expo app on Android with three tabs, Rider, Financier and Credit report.

Lines marked [VERIFY ON DEVICE] are app screens that have never run on a device. Do not say them on camera until you have seen them work. The terminal beats come from `demo.ts` and `DEMO.md` and need a devnet run of this version.

## Pre-record checklist

1. **Program upgraded on devnet.** Run `npm run anchor:deploy:devnet`, then `solana program show EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq -u devnet` and confirm "Last Deployed In Slot" is newer than your last `anchor build`. If the deploy fails on account size, extend the program data account first (`solana program extend <program id> <extra bytes> -u devnet`).
2. **CLI wallet is the upgrade authority.** `solana address` must match the "Authority" line from `solana program show`. The same wallet becomes admin at `init_config`, and the demo uses it to register financiers and allowlist mints.
3. **Config initialized, once.** Run `npm run admin -- show-config`. If it says there is no config yet, run `npm run admin -- init-config 10 0 520 86400`: min period 10 s, min grace 0 s, max 520 installments, offers expire after one day. This cannot be changed later. The demo's 20 s period, 5 s grace and 3 installments fit inside these bounds.
4. **Admin beat for the terminal demo.** Nothing to run by hand. `demo.ts` registers its fresh financier and allowlists its fresh mint with the CLI wallet on every run (`[tx] register_financier`, `[tx] allow_mint`). It fails early if the CLI wallet is not the admin or there is no config.
5. **Devnet SOL.** Check `solana balance -u devnet` on the CLI wallet. The demo funds three fresh keys and pays for a mint, token accounts, a registration and an allowlist entry. Each offer also locks about 0.005 SOL of rent until it is unwound or closed. Keep at least 0.5 SOL. Airdrop once if short (`solana airdrop 1 -u devnet`); the faucet rate-limits.
6. **Dry run the terminal demo** once before recording, so a faucet or RPC failure does not happen on camera.
7. **Mint for the app** (skip if you only record the terminal):
   ```bash
   spl-token create-token --decimals 6 -u devnet                    # note the mint address
   spl-token create-account <MINT> --owner <RIDER_WALLET> --fee-payer ~/.config/solana/id.json -u devnet
   spl-token create-account <MINT> --owner <FINANCIER_WALLET> --fee-payer ~/.config/solana/id.json -u devnet
   spl-token mint <MINT> 10 <RIDER_TOKEN_ACCOUNT> -u devnet
   ```
   The app pays from the payer's associated token account to the financier's. It does not create them, so both must exist before the first payment.
8. **Admin setup for the app.** Register the phone's financier wallet and allowlist the mint from step 7:
   ```bash
   npm run admin -- register-financier <FINANCIER_WALLET>
   npm run admin -- allow-mint <MINT>
   ```
   Without these, the Financier tab shows "This wallet is not a registered lender" or "This mint is not allowlisted" and `create_lease` fails. [VERIFY ON DEVICE]
9. **Wallets on the phone.** Use a Mobile Wallet Adapter wallet on Android set to devnet, with two accounts: one financier, one rider (the program rejects a lease where they are the same address). Both need a little devnet SOL. The financier pays the offer rent, and the rider pays the `RiderRecord` rent on first accept. [VERIFY ON DEVICE] that the wallet lets you disconnect and reconnect as the other account.
10. **App fields.** In the Financier tab, replace the **Token mint** field with the mint from step 7. It defaults to Circle's devnet USDC, `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`, which is not allowlisted unless you allowlist it. Set **Period (seconds)** and **Grace (seconds)** short enough to show the flow on camera, for example 60 and 10, instead of the defaults of one week and one day. Keep price / installment at or under 520 payments.
11. **Screen setup.** Terminal font large, dark background, window wide enough that Explorer URLs do not wrap mid-line. Browser tab open on Solana Explorer, devnet.

## Shot list and script (about 3 min)

| Time      | On screen                                                                                                                                                     | What I say                                                                                                                                                                                                                                                                                         |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00-0:15 | README top: one-line pitch and program ID.                                                                                                                    | "zipmotor is lease-to-own motorcycle financing on Solana. One lease per bike, seeded by the VIN hash. A title token in escrow that moves by the lease rules. And a repayment record the rider creates by signing."                                                                                 |
| 0:15-0:30 | Terminal: run `npm run demo:devnet`. Keys, mint, `config {...}`, `[tx] register_financier`, `[tx] allow_mint`.                                                | "Fresh keys and a fresh test mint every run. The program is permissioned: the admin, which is the program's upgrade authority, registers this financier and allowlists this mint. Without both, create_lease is rejected."                                                                         |
| 0:30-0:45 | `create_lease A (offer)`, `lease A offered`, `title token ...: lease escrow holds 1, rider holds 0`.                                                          | "The financier offers a lease: three tokens, one per installment. The same instruction mints the bike's title token: supply one, no mint or freeze authority, held in a vault owned by the lease account. Nothing exists for the rider yet."                                                       |
| 0:45-1:00 | `accept_lease A`, then `pay_installment A #1..#3`, `Completed`, `onTime: 3`.                                                                                  | "The rider accepts by restating the exact terms, which creates their record. Three on-time payments go straight to the financier. The program never holds the money. The lease is now Completed."                                                                                                  |
| 1:00-1:15 | `claim_title A`, `title claimed: lease escrow holds 0, rider holds 1`, `close_lease A`, `lease A closed`.                                                     | "On payoff the title token moves from escrow to the rider. Anyone can trigger it, but it can only go to the rider. Then the financier closes the lease and the VIN is free. To be clear, that token is a custody receipt for this lease, not a legal title. Ownership transfer happens off-chain." |
| 1:15-1:35 | `create_lease B/D`, `accept_lease B/D`, `mark_default before due+grace: rejected as expected`, `waiting 33s`.                                                 | "Two more bikes, never paid. Anyone can call mark_default, but not before due plus grace: that early call was rejected. While we wait: a default counts once per lapse, and a late payment re-anchors the due date a full period after the payment."                                               |
| 1:35-1:50 | `mark_default B`, `set_immobilized B true`, `lease B defaulted + immobilized`, then `pay_installment B (late, cures)`, `lease B cured`.                       | "Lease B is marked defaulted and the financier raises the lock flag. That is a signal for a tracker on the bike; the program cannot stop a motorcycle. The rider pays late: Active again, the flag is cleared, and the record keeps the late payment and the default."                             |
| 1:50-2:10 | `mark_default D`, `waiting ...s for lease D's cure window`, `[tx] reclaim_title D`, `lease D repossessed ... financier holds 1 title token`, `close_lease D`. | "Lease D is never cured. The rider gets one more full period after the grace window. Once that cure window passes, the financier repossesses: the lease becomes Repossessed and the title token goes back to the financier. The record keeps both defaults."                                       |
| 2:10-2:20 | `cancel_offer C`, `lease C cancelled: title burned ...`, then the `Signatures:` block. Click one link into Explorer.                                          | "An offer nobody accepted unwinds completely: the title is burned, every account is closed, and all rent goes back. Every step is a devnet transaction, and every event names the financier and the mint."                                                                                         |
| 2:20-2:40 | Phone, Financier tab: Offer a lease form, Create offer. Rider tab: offer card, Accept these terms. [VERIFY ON DEVICE]                                         | "The same flow in the Android app with Mobile Wallet Adapter. The rider sees the exact terms, when the offer expires, and the one-time rent before accepting." [VERIFY ON DEVICE]                                                                                                                  |
| 2:40-2:50 | Phone, lease card: Title token row and Claim title button after payoff. [VERIFY ON DEVICE]                                                                    | "After payoff the lease card offers Claim title, and the title token lands in the rider's wallet." [VERIFY ON DEVICE]                                                                                                                                                                              |
| 2:50-3:00 | Phone, Credit report tab: paste the rider address, Load report. [VERIFY ON DEVICE]                                                                            | "The Credit report reads any rider's record without a wallet: on-time, late, defaults, completed, and which registered financiers wrote it. It is raw history, not a score." [VERIFY ON DEVICE]                                                                                                    |
| 3:00-3:10 | README "What it does not do" and Status table.                                                                                                                | "What this is not: no VIN verification, no physical enforcement, no rider identity, and the title is not unique per VIN yet. Three AI security reviews are in the repo; this is not a professional audit."                                                                                         |

Cut the waits at 1:15-1:35 and 1:50-2:10 in editing if the narration runs short.

## 60 second pitch

> Motorcycle taxi riders finance their bikes, and three things make that expensive. A rider's repayment history stays with one lender. One bike can be pledged to two lenders. And payoff and repossession run on trust.
>
> zipmotor is a Solana program for lease-to-own. Each lease is seeded by the bike's VIN hash, so a bike can only have one open lease through the program. When a lease is offered, a title token is minted into escrow. Pay it off and the token goes to the rider. Default and let the cure window pass, and it goes back to the lender. Every payment builds a repayment record that the rider creates by signing and any lender can read.
>
> Only registered lenders can open leases, only in allowlisted tokens, and unaccepted offers expire. Installments go straight to the lender; the program never holds the money.
>
> What it does not do yet: VIN verification, physical enforcement, rider identity, fiat payments, or fees. The title token is a custody receipt, not a legal title; ownership transfer happens off-chain. We are looking for one licensed lender willing to run a small pilot.

Do not add numbers (riders, default rates, market size) unless you have a source.

## Fallback if the phone build is unavailable

1. Record the full terminal demo, including the admin, claim and repossession beats, and the Explorer click-through. That covers every instruction except `decline_offer` and `expire_offer`.
2. For the app section, show whatever exists without claiming it ran: the screen code in `src/features/zipmotor/` (`financier-view.tsx`, `rider-view.tsx`, `lease-card.tsx`, `credit-report-view.tsx`), or the app in an emulator if it builds there.
3. Say it on camera, plainly: "The Android app is written against the same generated client, but I have not run it on a device yet, so I am showing the code instead of a live run."
4. Drop every [VERIFY ON DEVICE] line from the narration.
5. If devnet is down or the upgrade has not landed, run the same demo against a local validator (see `anchor/scripts/DEMO.md`, "Rehearsing locally", which includes `init-config`) and say on camera that it is a local validator, not devnet. The Explorer links then point at a custom cluster URL.
