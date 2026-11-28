# Business model

Status: a proposal. Nothing in this document is implemented beyond what the program in `anchor/programs/zipmotor` does today, and nothing here is legal or financial advice. The technology mapping below comes from research notes kept outside the repo. Status labels are copied from those notes, not upgraded.

## The model in plain language

zipmotor is a lease-to-own hybrid. A local operator (a motorcycle financier) buys a bike and leases it to a rider. The rider pays fixed installments. When the last installment lands, the bike's title token moves to the rider; if the rider defaults and does not cure, the operator takes the title token back. Each payment builds a repayment record that the rider can show to the next operator.

The program is the shared rulebook: it fixes the terms, the grace and cure windows, and who gets the title token when. The operator does everything physical and legal: buying the bike, registering it, the rider agreement, collections, and recovery.

## Roles

| Role                            | Who                                                       | In the code today                                                                   |
| ------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Admin                           | The protocol maintainer (the program's upgrade authority) | Registers operators, allowlists payment mints. Cannot touch leases.                 |
| Registered operator (financier) | A local business, ideally licensed where it operates      | Opens leases, receives installments, can lock, repossess and close its own leases.  |
| Rider                           | The person leasing the bike                               | Accepts terms, pays, claims the title token on payoff, owns their repayment record. |
| Funder                          | Someone who finances an operator's lease book             | Not in the code. The operator is the only party paid.                               |

## Money flow

- Installments go straight from the payer's token account to the operator's token account in one `transfer_checked`. The program never holds payment funds; it is non-custodial for money.
- The only thing the program holds is the title token, in a vault owned by the lease account, until payoff or repossession.
- Rent for the lease, title mint and vault is paid by the operator. Unwinds refund it; the title mint rent stays locked after claim or reclaim.
- There is no protocol cut. Every token the rider pays reaches the operator.

## Where revenue could come from

None of these exist in the code.

1. **Software or servicing fee on routed volume.** A fee in basis points on each installment, sent to a treasury account, or a flat fee per lease. This needs a fee path in `pay_installment` or `create_lease`, and it needs counsel, because a fee on lease payments can look like lending or money transmission depending on the country.
2. **Integrator fee on swap-in-payments.** A rider who holds some other token could swap into the lease's stablecoin in the same transaction, just before `pay_installment`. The research notes record that Jupiter's Swap API supports integrator fees via `referralAccount` and `referralFee` (secondary sources, not checked against Jupiter's own docs). The client would compose the swap; the program would not change.
3. **Data access.** Operators who read repayment records through an indexed API. This only has value once several operators write to the records.

## What the code does not do yet

- No funder position: there is no token for the right to receive a lease's installments, and no way to transfer that right.
- No fee path: no treasury account, no fee instruction, no fee event.
- No swap integration: payments must already be in the lease mint.
- No price quotes, no KYC, no device control, no dispute process, no autopay.

## Solana building blocks by business node

From the research notes (checked 2026-11-27). Labels: `production`, `beta`, `experimental`, `deprecated`, `unverified`, as used there.

| Node                      | Building block in the notes                                                    | Status in the notes                                                                       | In zipmotor today                                                 |
| ------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Title / ownership proof   | Token-2022 mint, supply 1, decimals 0                                          | `production`                                                                              | Yes, title token escrowed by the lease PDA                        |
| Pricing                   | Signed quotes verified with the Ed25519 program; Pyth only for FX              | `production` primitive; Pyth `production` but paid                                        | No                                                                |
| Identity / KYC            | Solana Attestation Service with an off-chain KYC vendor as issuer              | `production`, audit status `unverified`                                                   | No                                                                |
| Stablecoins               | USDC, USDT (legacy SPL), PYUSD (Token-2022)                                    | `production`                                                                              | Any allowlisted mint; PYUSD's extensions would fail the blocklist |
| Pooled funding / tranches | Custom vault in the program; Huma and Credix as design references only         | No reusable audited tranche program verified                                              | No                                                                |
| Payments                  | Solana Pay, Mobile Wallet Adapter (Android only)                               | `production`                                                                              | MWA in the app                                                    |
| Fee sponsorship           | Kora                                                                           | `production`                                                                              | No                                                                |
| Scheduled collection      | TukTuk crank network; Clockwork                                                | TukTuk `beta`; Clockwork `deprecated`                                                     | No, payments are pushed by the payer                              |
| Device lock               | Indexer to vendor API to tracker; no on-chain device control                   | Pattern on `production` parts; DePIN lock `unverified`                                    | Advisory `immobilized` flag only                                  |
| Risk data pipeline        | Yellowstone gRPC, Carbon, ClickHouse                                           | `production`                                                                              | Events emitted; no indexer                                        |
| Disputes / governance     | Squads v4 multisig                                                             | `production`                                                                              | No; admin and upgrade authority are single keys                   |
| Receivable transfer       | Program-native swap of a position token, KYC-gated                             | `production` primitive; Token ACL `beta`                                                  | No                                                                |
| Treasury and fees         | Fee routing in the program to a multisig vault; Token-2022 TransferFee avoided | `production` primitive                                                                    | No                                                                |
| Testing and builds        | LiteSVM, Mollusk, Trident, Surfpool, solana-verify                             | LiteSVM, Mollusk, Trident `beta`; Surfpool "`production`-ish"; solana-verify `production` | proptest and a local validator                                    |

The notes also list assumptions that do not hold on Solana: there is no "card on file" pull payment, no native scheduler, no oracle for used-goods prices, and no on-chain way to lock a device or prove legal ownership.

## Legal reality

- **Lease or loan depends on the country.** Whether a lease-to-own contract counts as a lease, hire purchase or a credit sale varies by jurisdiction, and the classification decides which rules apply.
- **Licenses are local.** Consumer credit, leasing, collections and repossession licenses are issued per country, and often per region.
- **The protocol is global, but operators are local.** The program can run anywhere. Each registered operator has to be legal where its riders are, and registration should mean that.
- **No public investor returns without counsel.** Selling the right to lease payments to the public is likely a securities or lending offer in many places. Funders come in only through a structure reviewed by a lawyer.
- **Rent-to-own markups partly absorb losses.** Rent-to-own businesses in the Rent-A-Center style price above the cash price, and part of that markup covers defaults, recovery and servicing. A lower-markup model has to show lower losses, not just lower prices.
- **Expect scrutiny.** Lease-to-own and informal vehicle finance draw regulatory and public attention for opaque terms and forfeited payments. Public, permanent default records add to that exposure.
