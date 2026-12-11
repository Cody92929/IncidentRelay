import base64
from hashlib import sha256
import json
import re

import pytest


CONTRACT = "contracts/incident_relay.py"
EVENT = "2026-06-18T10:42:00Z"
CAPTURED = "2026-06-18T11:30:00Z"
APP = "fixture-app"
PROVIDER = "fixture-provider"
FIXTURE = "https://httpbingo.org/base64/"


def registration(**changes):
    return dict(
        title="Payments API recovery", component="payments-api", region="eu-west-1",
        window_start="2026-06-18T12:00:00+02:00", window_end="2026-06-18T11:00:00Z",
        app=APP, provider=PROVIDER, milestones=[dict(kind="restoration", at=EVENT)],
    ) | changes


def update(identifier, state, **changes):
    return dict(
        id=identifier, component="payments-api", region="eu-west-1", milestone="restoration",
        state=state, event_at=EVENT, posted_at="2026-06-18T10:45:00Z",
        excerpt=f"Official assertion: {state}",
    ) | changes


def snapshot(vm, role, *updates):
    body = json.dumps(dict(role=role, updates=updates), separators=(",", ":"))
    url = FIXTURE + base64.urlsafe_b64encode(body.encode()).decode()
    vm.mock_web(re.escape(url), {"status": 200, "body": body})
    return dict(
        source=f"fixture-{role}", url=url, sha256=sha256(body.encode()).hexdigest(), captured_at=CAPTURED,
    )


def finding(contract, revision):
    return json.loads(contract.get_revision(1, revision))["findings"][0]


def deploy(deploy_contract, vm, lead):
    contract = deploy_contract(CONTRACT, "[]", True)
    vm.sender = lead
    assert contract.register_incident(json.dumps(registration())) == 1
    return contract


def test_conflict_followup_history_and_terminal_state(contract_vm, deploy_contract, alice):
    ct = deploy(deploy_contract, contract_vm, alice)
    app = snapshot(contract_vm, "app", update("app-restore", "RESTORED"))
    provider = snapshot(contract_vm, "provider", update("provider-partial", "PARTIAL_RECOVERY"))
    assert ct.revise(1, 0, json.dumps([app, provider])) == 1
    original = ct.get_revision(1, 1)
    verdict = finding(ct, 1)
    assert verdict["status"] == "DISPUTED"
    assert {item["excerpt"] for item in verdict["citations"]} == {
        "Official assertion: RESTORED", "Official assertion: PARTIAL_RECOVERY",
    }
    with contract_vm.expect_revert("Required milestone is blocking closure"):
        ct.close_incident(1, 1)
    followup = snapshot(contract_vm, "provider", update(
        "provider-correction", "RESTORED", posted_at="2026-06-18T11:10:00Z", corrects="provider-partial",
    ))
    assert ct.revise(1, 1, json.dumps([followup])) == 2
    assert finding(ct, 2)["status"] == "CONFIRMED"
    assert {item["id"] for item in finding(ct, 2)["citations"]} == {"app-restore", "provider-correction"}
    assert ct.get_revision(1, 1) == original
    assert ct.close_incident(1, 2) is None
    assert json.loads(ct.get_incident(1))["status"] == "CLOSED"
    with contract_vm.expect_revert("Incident is closed"):
        ct.revise(1, 2, "[]")
    with contract_vm.expect_revert("Incident is closed"):
        ct.close_incident(1, 2)


def test_delayed_post_other_region_and_instant(contract_vm, deploy_contract, alice):
    ct = deploy(deploy_contract, contract_vm, alice)
    app = snapshot(contract_vm, "app", update("app-restore", "RESTORED"))
    provider = snapshot(
        contract_vm, "provider",
        update("other-region", "PARTIAL_RECOVERY", region="us-east-1"),
        update("earlier-recovery", "PARTIAL_RECOVERY", event_at="2026-06-18T10:30:00Z"),
    )
    ct.revise(1, 0, json.dumps([app, provider]))
    assert finding(ct, 1)["reason"] == "MISSING_SOURCE"
    delayed = snapshot(contract_vm, "provider", update(
        "late-post", "RESTORED", event_at="2026-06-18T12:42:00+02:00", posted_at="2026-06-18T11:12:00Z",
    ))
    ct.revise(1, 1, json.dumps([delayed]))
    evidence = finding(ct, 2)
    assert evidence["status"] == "CONFIRMED"
    assert {r["id"] for r in evidence["citations"]} == {"app-restore", "late-post"}
    citation = next(r for r in evidence["citations"] if r["role"] == "provider")
    assert citation["event_at"] == EVENT and citation["posted_at"] == "2026-06-18T11:12:00Z"


def test_unreachable_and_altered_evidence_can_be_replaced(contract_vm, deploy_contract, alice):
    ct = deploy(deploy_contract, contract_vm, alice)
    app = snapshot(contract_vm, "app", update("app-restore", "RESTORED"))
    provider = snapshot(contract_vm, "provider", update("provider-restored", "RESTORED"))
    broken = dict(provider, url="https://httpbingo.org/status/503")
    contract_vm.mock_web(re.escape(broken["url"]), {"status": 503, "body": ""})
    ct.revise(1, 0, json.dumps([app, broken]))
    assert finding(ct, 1)["status"] == "INSUFFICIENT EVIDENCE"
    attempt = dict(provider, sha256="a" * 64, replaces=2)
    ct.revise(1, 1, json.dumps([attempt]))
    results = [json.loads(ct.get_revision(1, n))["verification"][-1]["status"] for n in (1, 2)]
    assert results == ["UNREACHABLE", "HASH_MISMATCH"]
    assert finding(ct, 2)["reason"] == "SNAPSHOT_UNVERIFIED"
    with contract_vm.expect_revert("Required milestone is blocking closure"):
        ct.close_incident(1, 2)
    ct.revise(1, 2, json.dumps([dict(provider, replaces=3)]))
    assert finding(ct, 3)["status"] == "CONFIRMED"
    with contract_vm.expect_revert("Only an active unverified reference"):
        ct.revise(1, 3, json.dumps([dict(provider, replaces=1, sha256="b" * 64)]))


def test_retry_failed_fetch(contract_vm, deploy_contract, alice):
    ct = deploy(deploy_contract, contract_vm, alice)
    app = snapshot(contract_vm, "app", update("app-restore", "RESTORED"))
    provider = snapshot(contract_vm, "provider", update("provider-restored", "RESTORED"))
    contract_vm.clear_mocks()
    ct.revise(1, 0, json.dumps([app, provider]))
    assert finding(ct, 1)["status"] == "INSUFFICIENT EVIDENCE"
    snapshot(contract_vm, "app", update("app-restore", "RESTORED"))
    snapshot(contract_vm, "provider", update("provider-restored", "RESTORED"))
    ct.revise(1, 1, "[]")
    assert finding(ct, 2)["status"] == "CONFIRMED"


def test_lead_permissions_and_stale_transitions(contract_vm, deploy_contract, alice, bob):
    ct = deploy(deploy_contract, contract_vm, alice)
    with contract_vm.expect_revert("A confirmed revision is required"):
        ct.close_incident(1, 0)
    with contract_vm.prank(bob):
        assert json.loads(ct.get_incident(1))["status"] == "OPEN"
        with contract_vm.expect_revert("Incident lead required"):
            ct.revise(1, 0, "[]")
        with contract_vm.expect_revert("Incident lead required"):
            ct.close_incident(1, 0)
    with contract_vm.expect_revert("Stale revision"):
        ct.close_incident(1, 1)
    with contract_vm.expect_revert("Stale revision"):
        ct.revise(1, 1, "[]")
    with contract_vm.expect_revert("Revision not found"):
        ct.get_revision(1, 1)
    assert json.loads(ct.get_incident(1))["revision"] == 0


@pytest.mark.parametrize("url", [
    "https://httpbingo.org.evil.org/base64/abcdef", "https://httpbingo.org/base64/../redirect/1",
    "https://httpbingo.org/base64/abc%2Fdef", "https://httpbingo.org/redirect/1",
    "http://httpbingo.org/base64/abcdef", "https://httpbingo.org/base64/abcdef?url=https://example.com",
])
def test_allowlist_rejects_untrusted_urls(contract_vm, deploy_contract, alice, url):
    ct = deploy(deploy_contract, contract_vm, alice)
    with contract_vm.expect_revert("URL is outside the fixture allowlist"):
        ct.revise(1, 0, json.dumps([dict(source=APP, url=url, sha256="a" * 64, captured_at=CAPTURED)]))


def test_wrong_role_malformed_and_bad_time_are_insufficient(contract_vm, deploy_contract, alice):
    ct = deploy(deploy_contract, contract_vm, alice)
    matching = snapshot(contract_vm, "app", update("app-1", "RESTORED"))
    late = snapshot(contract_vm, "provider", update("provider-1", "RESTORED", posted_at="2026-06-18T11:31:00Z"))
    malformed = '{"role":"provider","updates":[],"updates":[]}'
    url = FIXTURE + base64.urlsafe_b64encode(malformed.encode()).decode()
    contract_vm.mock_web(re.escape(url), {"status": 200, "body": malformed})
    ct.revise(1, 0, json.dumps([
        matching, dict(matching, source=PROVIDER), late,
        dict(late, url=url, sha256=sha256(malformed.encode()).hexdigest()),
    ]))
    results = json.loads(ct.get_revision(1, 1))["verification"]
    assert [item["status"] for item in results] == ["VERIFIED"] + ["INVALID_SNAPSHOT"] * 3
    assert finding(ct, 1)["status"] == "INSUFFICIENT EVIDENCE"


def test_failed_revision_and_invalid_registration_do_not_advance_ids(contract_vm, deploy_contract, alice):
    ct = deploy(deploy_contract, contract_vm, alice)
    for invalid in [
        registration(window_end="2026-06-18T11:00:00"), registration(window_end="2026-06-18T11:00:00-00:00"),
        registration(provider=APP), registration(milestones=[]),
        registration(milestones=[dict(kind="restoration", at="2026-06-18T11:01:00Z")]),
    ]:
        with contract_vm.expect_revert("Invalid incident"):
            ct.register_incident(json.dumps(invalid))
    assert ct.register_incident(json.dumps(registration())) == 2
    with contract_vm.expect_revert("Add new evidence"):
        ct.revise(1, 0, "[]")
    assert json.loads(ct.get_incident(1))["revision"] == 0


def test_validator_re_fetches_and_rejects_valid_json_forgery(contract_vm, deploy_contract, alice):
    ct = deploy(deploy_contract, contract_vm, alice)
    app = snapshot(contract_vm, "app", update("app-restore", "RESTORED"))
    provider = snapshot(contract_vm, "provider", update("provider-partial", "PARTIAL_RECOVERY"))
    ct.revise(1, 0, json.dumps([app, provider]))
    assert contract_vm.run_validator() is True

    revision = json.loads(ct.get_revision(1, 1))
    proposal = {key: revision[key] for key in ("findings", "verification", "updates")}
    proposal["findings"][0]["status"] = "CONFIRMED"
    assert contract_vm.run_validator(leader_result=json.dumps(proposal, sort_keys=True, separators=(",", ":"))) is False
    proposal["findings"][0]["status"] = "DISPUTED"
    proposal["findings"][0]["citations"][0]["excerpt"] = "Fabricated excerpt"
    assert contract_vm.run_validator(leader_result=json.dumps(proposal, sort_keys=True, separators=(",", ":"))) is False

    # Swap fetched bytes after the leader's result was captured, keeping the same URLs.
    contract_vm.clear_mocks()
    contract_vm.mock_web(re.escape(app["url"]), {"status": 200, "body": '{"shape":"valid JSON"}'})
    contract_vm.mock_web(re.escape(provider["url"]), {"status": 503, "body": ""})
    assert contract_vm.run_validator() is False


def test_all_required_milestones_must_confirm(contract_vm, deploy_contract, alice):
    ct = deploy_contract(CONTRACT, "[]", True)
    contract_vm.sender = alice
    ct.register_incident(json.dumps(registration(milestones=[
        dict(kind="restoration", at=EVENT),
        dict(kind="mitigation", at=EVENT),
    ])))
    app = snapshot(
        contract_vm, "app", update("app-restore", "RESTORED"),
        update("app-mitigation", "MITIGATED", milestone="mitigation"),
    )
    provider = snapshot(contract_vm, "provider", update("provider-restored", "RESTORED"))
    ct.revise(1, 0, json.dumps([app, provider]))
    revision = json.loads(ct.get_revision(1, 1))
    assert [(f["kind"], f["status"]) for f in revision["findings"]] == [
        ("mitigation", "INSUFFICIENT EVIDENCE"), ("restoration", "CONFIRMED"),
    ]
    with contract_vm.expect_revert("Required milestone is blocking closure"):
        ct.close_incident(1, 1)


def test_official_source_registry_and_path_boundary(contract_vm, deploy_contract, alice):
    policies = [
        dict(id="app-status", label="App status", role="app", prefix="https://status.example.com/pinned/"),
        dict(id="infra-status", label="Provider status", role="provider", prefix="https://infra.example.com/pinned/"),
    ]
    ct = deploy_contract(CONTRACT, json.dumps(policies), False)
    contract_vm.sender = alice
    assert set(json.loads(ct.get_sources())) == {"app-status", "infra-status"}
    with contract_vm.expect_revert("Invalid incident"):
        ct.register_incident(json.dumps(registration()))
    ct.register_incident(json.dumps(registration(app="app-status", provider="infra-status")))
    base = dict(source="app-status", sha256="a" * 64, captured_at=CAPTURED)
    for url in [
        "https://infra.example.com/pinned/app.json",
        "https://status.example.com/pinned-other/app.json",
        "https://status.example.com/pinned/../app.json",
    ]:
        with contract_vm.expect_revert("Invalid evidence"):
            ct.revise(1, 0, json.dumps([dict(base, url=url)]))
