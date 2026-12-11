# IncidentRelay

## Working architecture

- A GenLayer Intelligent Contract is the source of truth for incident registration, append-only evidence revisions, milestone verdicts and closure. StudioNet chain 61999 is the deployment target.
- The GenLayerJS demo runner sends actual transactions, waits for finality, checks execution and reads finalized state. It exercises the dispute, denied close, clarification, successful close and evidence edge cases.
- The web dashboard reads the same finalized state over public RPC. An injected wallet signs writes. Pending and failed transaction activity is shown separately from the finalized incident and revision history.
- Evidence is an immutable public JSON snapshot from a publisher-specific HTTPS prefix allowlisted at deployment. The lead supplies the URL, captured UTC time and SHA-256 of the exact response bytes. The dashboard links the snapshot and shows the pinned hash. The caller-provided capture timestamp is a provenance assertion. The validators authenticate the fetched bytes against their pin.
- This slice supports publishers that expose the documented structured snapshot schema directly. The demo uses controlled fixture snapshots served from self-contained public URLs. There is no free-form prose extraction. Text is treated as data and only used for exact citations.

## Data and decisions

| Entity | Fields |
| --- | --- |
| Source policy | Immutable ID, label, role, allowed HTTPS path prefix, fixture flag |
| Incident | Sequential ID, lead address, title, component, region, UTC review window, both source IDs, required milestone targets, state |
| Snapshot reference | Sequential per-incident ID, source ID, URL, capture time, SHA-256, optional replaced failed reference |
| Snapshot update | Publisher role from the document, component, region, milestone, asserted state, event and publication time, exact source excerpt, optional explicit correction reference |
| Revision | Sequential per-incident ID, active evidence manifest and verification results, verified updates, verdicts and exact citations |
| Verdict | Milestone target, status, stable reason and citations grouped by role |

The contract normalizes ISO 8601 offsets to UTC seconds. Milestones compare only matching component, region, milestone and exact event instant in the review window. Posting time is used to validate chronology and determine whether a same-role correction came later. A correction must explicitly identify the earlier update ID and match its scope and event time. Updates from different instants or regions are retained for review and cannot dispute a milestone they do not match.

A required milestone is confirmed when both roles agree on its target and no active matching updates conflict. Conflicting assertions with both roles represented are disputed. Other cases are insufficient, including any active evidence that could not be verified. An explicitly linked replacement can retire a previously unusable reference from the active manifest. Every earlier revision and all references stay visible.

Every validator independently fetches all active URLs in the nondeterministic block, checks HTTP status and raw SHA-256, parses a bounded schema and reproduces the canonical outcome including exact excerpts from the fetched records. The custom Equivalence Principle compares that entire stable output. No model interprets fetched text or proposes a root cause.

## Roles and transitions

- The deployment defines public source policies and whether fixture sources are enabled.
- Any account may register a scoped incident and becomes its lead. Only that lead can revise or close it. Public viewers read without a wallet.
- An open incident receives immutable revisions with optimistic concurrency via its expected previous revision ID. Closure requires the current revision ID and every required milestone confirmed. A closed incident is terminal.
- Clients wait for FINALIZED and successful execution before offering the next write. Contract writes enforce the current revision precondition and all closure requirements in consensus state.

## Acceptance criteria

1. Deploy to StudioNet and record successful finalization plus the contract address and transaction IDs.
2. Register a fixture incident, pin app and provider snapshots for the same event, and finalize a disputed revision. A close attempt must fail.
3. Add a pinned provider clarification that explicitly corrects its earlier assertion. Finalize the confirmed revision, preserve the disputed revision, and close by transaction.
4. Check UTC offsets and delayed posting, a different region, another event time, missing evidence, altered bytes, and an unreachable source.
5. Verify unauthorized writes, stale revisions and terminal-state transitions fail. Check equivalence rejects well-formed false decisions or fabricated citations.
6. Show a clear next action, both publishers' evidence, and pending, finalized and failed transaction states on narrow and wide screens. Check wallet-free finalized reads.
7. Record observed results, finalized transaction IDs and any unverified behavior in VERIFICATION.md.
