# IncidentRelay

IncidentRelay turns scoped app-team and infrastructure-provider updates into a source-backed postmortem timeline. The contract records exact citations, keeps every revision, and rejects closure until every required milestone is confirmed. The dashboard reads finalized StudioNet state over public RPC.

- [Open the live GitHub Pages demo](https://cody92929.github.io/IncidentRelay/)
- [Verified StudioNet contract](https://explorer-studio.genlayer.com/address/0x5035D9A2B208E7d092F5EB84d6f7d41147ea530D)
- [Architecture and acceptance criteria](PLAN.md)
- [Transaction IDs and verification results](VERIFICATION.md)

## Run the dashboard and tests

Use Node.js 22 or later and Python 3.12 or later.

```sh
npm ci
python -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
npm test
npm run dev
```

Open `http://localhost:3000` on the machine running the app. The default build uses the verified StudioNet deployment. Set `VITE_RELAY_CONTRACT` in `.env.local` to point the dashboard at another IncidentRelay deployment on StudioNet. A production build is available through `npm run build` and `npm run preview`.

Read-only review works without an extension or account. In the dashboard:

1. Open **Payments API recovery review** to see an open incident with a disputed restoration. Both publishers are explicitly marked as controlled fixtures.
2. Open **Payments API recovery** to see the closed acceptance demo. **Revision history** → **Revision 1** shows the original dispute. **Revision 2** shows the verified correction and confirmed restoration.
3. Use **Evidence** to inspect pinned URLs, capture timestamps, SHA-256 hashes and superseded updates. **Transactions** reads the verified demo transaction receipts from StudioNet.
4. To run your own workflow, connect a StudioNet wallet with test GEN and select **New incident**. The registering wallet becomes the lead. Add pinned snapshots and wait for the revision to finalize. The review exposes **Close incident** when the current finalized revision confirms every required milestone.

The checked-in Playwright suite reads the verified deployment. Start the app, install Chromium with `npx playwright install chromium`, then run `npm run test:browser`. An installed browser can be selected with `RELAY_CHROMIUM=/path/to/chromium`. If the network requires a Chromium proxy, set `RELAY_BROWSER_PROXY` to that proxy URL.

## Reproduce the StudioNet transactions

The command below uses a disposable account file with mode `0600` outside the repo. Have the local runner generate the account. Use StudioNet test GEN and a dedicated account for this demo.

```sh
relay_demo_dir=$(mktemp -d)
export RELAY_STUDIO_KEY_FILE="$relay_demo_dir/studionet.key"
export RELAY_TX_LOG="$relay_demo_dir/transactions.ndjson"

node scripts/studionet.mjs fund
npm run deploy:studio
```

Copy the finalized `deployment-read` address from the output. Run the main demo and edge cases against that address.

```sh
export STUDIO_CONTRACT_ADDRESS=0xYourFinalizedDeploymentAddress
npm run demo:studio
node scripts/studionet.mjs edges
node scripts/studionet.mjs review
```

The main demo registers the incident, finalizes a disputed revision, verifies a denied close, appends a correction whose own post time falls after the event, and closes the incident once restoration is confirmed. The edge runner checks missing, wrong-region, wrong-event, delayed, unreachable and altered evidence, plus denied transitions. The optional review command creates an open dispute for browsing. A submitted hash is logged before polling finality. Use `node scripts/studionet.mjs track <hash>` to resume polling a transaction. Set `RELAY_EXPECT_ERROR` to the exact expected contract error when tracking an intentional rejection.

A Playwright write check can use the same flow with `RELAY_TEST_WALLET_FILE` set to a funded disposable account file and `NODE_USE_ENV_PROXY=1` if Node requires a configured proxy. It submits a separate clearly named fixture incident using a controlled injected wallet adapter. Read-only browser tests run by default.

## Official source snapshots

An official deployment takes a JSON allowlist file with an app and infrastructure publisher. Each role uses a distinct public hostname. Set `RELAY_SOURCES_FILE` to the file and optionally `RELAY_DISABLE_FIXTURES=1` before deploying.

```json
[
  {
    "id": "app-status",
    "label": "App status",
    "role": "app",
    "prefix": "https://status.example.com/snapshots/"
  },
  {
    "id": "provider-status",
    "label": "Provider status",
    "role": "provider",
    "prefix": "https://provider.example.com/snapshots/"
  }
]
```

Publish immutable UTF-8 JSON at versioned HTTPS URLs within the allowlisted prefix. Use direct responses with no credentials, query strings, or redirects. Pin the exact response bytes and record when they were captured. All submitted fields and cited excerpts are public. Keep private incident details and secrets out of source documents and calldata.

```json
{
  "role": "provider",
  "updates": [
    {
      "id": "provider-restore",
      "component": "payments-api",
      "region": "eu-west-1",
      "milestone": "restoration",
      "state": "RESTORED",
      "event_at": "2026-06-18T12:42:00+02:00",
      "posted_at": "2026-06-18T11:10:00Z",
      "excerpt": "Correction: Payments API was fully restored in eu-west-1 at 10:42 UTC.",
      "corrects": "provider-partial"
    }
  ]
}
```

Both times accept ISO 8601 with seconds and a known offset. The event time is compared after normalization to UTC. The posting time can be later than the review window. Use globally stable update IDs within a publisher. A correction explicitly references an earlier same-role ID at the same event scope and has a later posting time. When it is a new assertion, omit `corrects`.

| Milestone | Target | Other accepted publisher states |
| --- | --- | --- |
| `impact` | `IMPACTED` | `NO_IMPACT` |
| `mitigation` | `MITIGATED` | `MITIGATION_IN_PROGRESS` |
| `restoration` | `RESTORED` | `PARTIAL_RECOVERY`, `UNAVAILABLE` |

Example off-chain pinning command. Record the actual capture time alongside the URL and digest.

```sh
curl --fail --proto '=https' 'https://provider.example.com/snapshots/version-3.json' -o snapshot.json
sha256sum snapshot.json
```

The dashboard also hashes a supplied local file in the browser. Public source text is displayed as plain text. Milestone decisions come from structured publisher assertions and never infer a root cause. GenVM executes the same fetch, hash, parse, and verdict routine for the leader and each validating node. A consensus mismatch leaves the write unresolved or failed. On an agreed bad HTTP result or hash mismatch, the revision records an insufficient finding with the exact verification code.

This slice supports up to eight required milestones, eight updates per snapshot, sixteen snapshot references and twelve revisions per incident. Evidence is evaluated as of the revision. Publishers are responsible for the availability and completeness of their public snapshots. The contract retains verified cited excerpts and revision manifests, while the publisher hosts the full bytes. An unusable active reference can be retried or replaced by an explicitly linked reference from the same source. Earlier revisions preserve the original reference and outcome.

## GenLayer references

- [Equivalence Principle and independent validation](https://docs.genlayer.com/developers/intelligent-contracts/equivalence-principle)
- [GenVM web requests](https://docs.genlayer.com/developers/intelligent-contracts/features/web-access)
- [GenLayerJS reads](https://docs.genlayer.com/developers/decentralized-applications/reading-data) and [writes](https://docs.genlayer.com/developers/decentralized-applications/writing-data)
- [StudioNet configuration](https://docs.genlayer.com/developers/networks) and [deployment](https://docs.genlayer.com/developers/intelligent-contracts/deploying)
