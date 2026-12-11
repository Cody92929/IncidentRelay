# IncidentRelay verification

Verified on 2026-12-11 against the public GenLayer StudioNet RPC. The RPC reported chain ID **61999**. Every transaction in the tables reached `FINALIZED`. A finalized rejection is a consensus result with execution `FINISHED_WITH_ERROR`. The successful writes returned `FINISHED_WITH_RETURN`.

- [StudioNet contract `0x5035D9A2B208E7d092F5EB84d6f7d41147ea530D`](https://explorer-studio.genlayer.com/address/0x5035D9A2B208E7d092F5EB84d6f7d41147ea530D)
- [StudioNet explorer](https://explorer-studio.genlayer.com)
- [Finalized deployment](https://explorer-studio.genlayer.com/tx/0xe9f8e279b361d9219499899d2539cb1aa2bb195eb0b8bfaaa9164a034a72a4e6)
- [Public StudioNet RPC](https://studio.genlayer.com/api)

## Acceptance demo · incident 1

| Step | Expected | Observed at finality | Finalized transaction ID |
| --- | --- | --- | --- |
| Register | Open scoped fixture incident | Incident 1, payments-api / eu-west-1, UTC window 10:00–11:00 | [`0xf7e5a2a3b1bac2dd207950a13fd55c32cf53e32debeaa81125177bf1d4e65fed`](https://explorer-studio.genlayer.com/tx/0xf7e5a2a3b1bac2dd207950a13fd55c32cf53e32debeaa81125177bf1d4e65fed) |
| Pin app and provider updates | Same event and different recovery states produce a dispute | Revision 1 `DISPUTED`, `CONFLICTING_ASSERTIONS`. Both hashes verified. | [`0xd0aab8ee47a3879cc6a1a2aec99b8c6567a6d8f3e7c16d7d24979002958450ff`](https://explorer-studio.genlayer.com/tx/0xd0aab8ee47a3879cc6a1a2aec99b8c6567a6d8f3e7c16d7d24979002958450ff) |
| Try to close | Contract reverts | `Required milestone is blocking closure`. Incident still `OPEN`. | [`0x7ac5a39adde0a40f33705e573e07ac742c020a1e197ce134b2cf89b92ba773c4`](https://explorer-studio.genlayer.com/tx/0x7ac5a39adde0a40f33705e573e07ac742c020a1e197ce134b2cf89b92ba773c4) |
| Pin provider correction | New confirmed revision with prior findings preserved | Revision 2 `CONFIRMED`, `BOTH_CONFIRM`. All three hashes verified. Original provider update marked `SUPERSEDED`. Revision 1 still reads `DISPUTED`. | [`0x938c31e648ee76daf554dc087b3249425a239bd4986d683614860fd0c54dace9`](https://explorer-studio.genlayer.com/tx/0x938c31e648ee76daf554dc087b3249425a239bd4986d683614860fd0c54dace9) |
| Close with revision 2 | Contract permits closure | Incident 1 read `CLOSED` from `LATEST_FINAL`. | [`0xf6be224c4f743aaa604002a43c274a03e0f0470319daa860d6f88d4fcdad2b01`](https://explorer-studio.genlayer.com/tx/0xf6be224c4f743aaa604002a43c274a03e0f0470319daa860d6f88d4fcdad2b01) |

Fixture event, posting and capture times are synthetic. The cited event was **2026-06-18 10:42 UTC**. The app excerpt reads “Payments API restored in eu-west-1 at 10:42 UTC.” The first provider excerpt reads “Payments API was in partial recovery in eu-west-1 at 10:42 UTC.” The provider correction was posted at **11:10 UTC** and explicitly referenced `provider-partial`. The as-of and posted timestamps remain separate onchain.

## Open dashboard review · incident 2

| Expected | Observed at finality | Finalized transaction IDs |
| --- | --- | --- |
| Leave a browsable two-source dispute open | Incident 2 `OPEN`, revision 1 `DISPUTED` with two verified sources. This is the dashboard’s default incident. | [`0x89600d88453dce9275a80d4c5597705488e0ca6f8a1bf55efcfa1784ddddca0a`](https://explorer-studio.genlayer.com/tx/0x89600d88453dce9275a80d4c5597705488e0ca6f8a1bf55efcfa1784ddddca0a) · [`0x1ae3f5f23b06e6e2f11d821a8aa2f1742e630a0dd7ba49f9df3536ea8737f087`](https://explorer-studio.genlayer.com/tx/0x1ae3f5f23b06e6e2f11d821a8aa2f1742e630a0dd7ba49f9df3536ea8737f087) |

## Evidence and transition checks · incident 3

| Expected | Observed at finality | Finalized transaction ID |
| --- | --- | --- |
| Register separate fixture incident | Incident 3 `OPEN`. | [`0x634d2b61258a22e56d7d5982d87561f72dbcf854cec92cfdd8df5efb07f7a476`](https://explorer-studio.genlayer.com/tx/0x634d2b61258a22e56d7d5982d87561f72dbcf854cec92cfdd8df5efb07f7a476) |
| Reject closure when no revision exists | `A confirmed revision is required`. | [`0xb1e73fbb37eb1ea8897365579280a07e7aad870399a9ba06b7013b7bbdddae7e`](https://explorer-studio.genlayer.com/tx/0xb1e73fbb37eb1ea8897365579280a07e7aad870399a9ba06b7013b7bbdddae7e) |
| Exclude another region and event time from the milestone. Require evidence from both roles. | Revision 1 `INSUFFICIENT EVIDENCE`, `MISSING_SOURCE`. Provider us-east-1 marked `OUT_OF_SCOPE`. The provider’s 10:30 UTC assertion did not match the 10:42 milestone. | [`0x405d7a65bcf3ac73b3f7ee99325a453738f049487733d7812a417f0543f638fe`](https://explorer-studio.genlayer.com/tx/0x405d7a65bcf3ac73b3f7ee99325a453738f049487733d7812a417f0543f638fe) |
| Use event time from a delayed post and normalize its offset | Revision 2 `CONFIRMED`. Provider event `12:42:00+02:00` normalized to `10:42:00Z`. Posted independently at `11:12:00Z`. | [`0x8c6ae595bca2fc05802461b1176ac2df8423af038637a7de82826fc99b698adc`](https://explorer-studio.genlayer.com/tx/0x8c6ae595bca2fc05802461b1176ac2df8423af038637a7de82826fc99b698adc) |
| Reject closure from a different funded wallet | `Incident lead required`. | [`0x9f09e969994dabe68074552be995137dd0efe6cf92233cdd49d35481e8b2cb0d`](https://explorer-studio.genlayer.com/tx/0x9f09e969994dabe68074552be995137dd0efe6cf92233cdd49d35481e8b2cb0d) |
| Reject stale previous revision ID | `Stale revision`. | [`0x6c6d25afd7f33e8a98eb4ae89d181a4b4df9746a599ed52c4d5f88953ce0c4dc`](https://explorer-studio.genlayer.com/tx/0x6c6d25afd7f33e8a98eb4ae89d181a4b4df9746a599ed52c4d5f88953ce0c4dc) |
| Treat HTTP 503 as unverified | Revision 3 `INSUFFICIENT EVIDENCE`, `SNAPSHOT_UNVERIFIED`, with `UNREACHABLE` recorded. | [`0xd11c43139ede2ba60ea61bd1fbfe1e83386ed375944b100de6ceb761f96e7dc0`](https://explorer-studio.genlayer.com/tx/0xd11c43139ede2ba60ea61bd1fbfe1e83386ed375944b100de6ceb761f96e7dc0) |
| Treat changed bytes or a wrong SHA-256 as unverified | Revision 4 `INSUFFICIENT EVIDENCE`, `SNAPSHOT_UNVERIFIED`, with `HASH_MISMATCH` recorded. The replaced HTTP 503 reference remains in revision 3. | [`0xc12ecb11932f6a9a78fba5b6644e430d83a5a92c360874414a6caf8a41485634`](https://explorer-studio.genlayer.com/tx/0xc12ecb11932f6a9a78fba5b6644e430d83a5a92c360874414a6caf8a41485634) |
| Reject closure with insufficient evidence | `Required milestone is blocking closure`. | [`0xbca9ca8e9387816d7375e2bb644e3ac285942a1cc9116ab3d31addbd72426f1d`](https://explorer-studio.genlayer.com/tx/0xbca9ca8e9387816d7375e2bb644e3ac285942a1cc9116ab3d31addbd72426f1d) |

## Dashboard checks

All three Playwright checks passed. Desktop showed both verified source updates side by side, exposed pinned evidence and hashes, and opened the original disputed revision of the closed incident. Mobile stacked the two sources, exposed the blocking action, and fit the 390 px and 320 px viewports. Both read-only checks used public finalized state in browser contexts without a wallet.

A third test used a controlled injected EIP-1193 wallet adapter and a disposable StudioNet account. The dashboard displayed a pending revision, reloaded after finalization, exposed closure, and read incident 4 as closed. The actual writes finalized as follows.

| Expected | Observed at finality | Finalized transaction ID |
| --- | --- | --- |
| Register through the dashboard | Incident 4 created with the signing account as lead. | [`0x4fc04a982250437de4e5a72122202f64c301063b5216fb9b5daa05166955985c`](https://explorer-studio.genlayer.com/tx/0x4fc04a982250437de4e5a72122202f64c301063b5216fb9b5daa05166955985c) |
| Pin app and delayed provider confirmation through the dashboard | Revision 1 `CONFIRMED` after pending feedback. | [`0x5c255e2d150349db1a537732b2020dcb9d2eccd02e70ea8865e555082acd2ce7`](https://explorer-studio.genlayer.com/tx/0x5c255e2d150349db1a537732b2020dcb9d2eccd02e70ea8865e555082acd2ce7) |
| Close from the dashboard | Incident 4 read `CLOSED`. | [`0x2567a72c4e1321eecad5fb1ccd8857995b0902fcbd912b7aa8121dddb8648f92`](https://explorer-studio.genlayer.com/tx/0x2567a72c4e1321eecad5fb1ccd8857995b0902fcbd912b7aa8121dddb8648f92) |

`npm run build` completed and the production preview returned the built index.

## Local contract tests

`npm test` passed **16** tests with a Python boundary double. It executes both consensus callbacks against simulated independent fetches and checks that a well-formed false verdict, a fabricated excerpt and changed bytes all fail verification. It also covers authorized and unauthorized revisions, closure rules, terminal state, multiple milestones, official URL prefixes, malformed or missing evidence, retries, and valid replacement without deleting history. The hosted workflow above exercised the deployed GenVM and real consensus.

## Verification notes

The first StudioNet contract exposed an SDK field mismatch and finalized its evidence as insufficient. The current deployment uses the pinned GenVM runner’s `Response.status` and passed the acceptance and edge scenarios above. The earlier contract is retained by StudioNet. [Superseded deployment](https://explorer-studio.genlayer.com/tx/0x92d9427da2d1c6fcffe012c02dfc21658d9121d6c496deab0ddf0367ba6d1b77)

The published official direct-mode runner was attempted and failed before contract execution with a GenVM message decoding error. Local results above come from the repository's boundary test suite. Real non-fixture publisher feeds, redirects in the hosted validator configuration and a third-party wallet extension remain unverified. Publishers host the full snapshots. The contract retains the hashes, exact citations and time metadata.
