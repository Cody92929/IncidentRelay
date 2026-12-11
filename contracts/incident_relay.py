# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }

from genlayer import *
from datetime import datetime, timedelta, timezone
import hashlib
import json
import re


ROLES = ("app", "provider")
STATES = {
    "impact": ("IMPACTED", "NO_IMPACT"),
    "mitigation": ("MITIGATED", "MITIGATION_IN_PROGRESS"),
    "restoration": ("RESTORED", "PARTIAL_RECOVERY", "UNAVAILABLE"),
}
FIXTURE_ORIGIN = "https://httpbingo.org/"
FIXTURE_PREFIX = FIXTURE_ORIGIN + "base64/"
FIXTURE_MISSING = FIXTURE_ORIGIN + "status/503"
TIMESTAMP = re.compile(
    r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(Z|[+-](?:0\d|1\d|2[0-3]):[0-5]\d)"
)
SLUG = re.compile(r"[a-z0-9][a-z0-9-]{0,47}")
ORIGIN_PATH = re.compile(r"https://([a-z0-9-]+(?:\.[a-z0-9-]+)+)/([A-Za-z0-9._~/-]+)")
SHA256 = re.compile(r"[0-9a-f]{64}")
MAX_SNAPSHOTS = 16
MAX_REVISIONS = 12


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=True, separators=(",", ":"))


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON field")
        result[key] = value
    return result


def decode(value):
    return json.loads(value, object_pairs_hook=unique_object)


def fields(value, required, optional=()):
    if type(value) is not dict or not set(required) <= value.keys() or value.keys() - set(required) - set(optional):
        raise ValueError("Unexpected or missing fields")


def slug(value):
    if type(value) is not str or not SLUG.fullmatch(value):
        raise ValueError("Expected a lowercase slug")
    return value


def label(value, limit):
    if type(value) is not str or not value.strip() or len(value) > limit:
        raise ValueError("Invalid text")
    if any(ord(char) < 32 or 127 <= ord(char) <= 159 for char in value):
        raise ValueError("Control characters are not allowed")
    return value


def utc(value):
    match = TIMESTAMP.fullmatch(value) if type(value) is str else None
    if not match:
        raise ValueError("Use ISO 8601 with seconds and an explicit offset")
    stamp, offset = match.groups()
    if offset == "-00:00":
        raise ValueError("Unknown UTC offset")
    parsed = datetime.fromisoformat(stamp)
    if offset != "Z":
        delta = timedelta(hours=int(offset[1:3]), minutes=int(offset[4:6]))
        parsed = parsed - delta if offset[0] == "+" else parsed + delta
    return parsed.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")


def public_path(value):
    match = ORIGIN_PATH.fullmatch(value) if type(value) is str else None
    if not match or len(value) > 1000:
        raise ValueError("Use a canonical public HTTPS path")
    host, path = match.groups()
    if not re.fullmatch(r"[a-z]{2,63}", host.rsplit(".", 1)[1]):
        raise ValueError("Public DNS name required")
    if host.endswith((".local", ".internal", ".localhost", ".lan", ".test", ".invalid", ".example", ".onion")):
        raise ValueError("Public DNS name required")
    if "//" in path or any(part in (".", "..") for part in path.split("/")):
        raise ValueError("Invalid URL path")
    return host


def source_policies(raw, fixtures):
    policies = decode(raw)
    if type(policies) is not list or len(policies) > 20:
        raise ValueError("Expected up to 20 official source policies")
    result = {}
    hosts = {}
    for item in policies:
        fields(item, ("id", "label", "role", "prefix"))
        key = slug(item["id"])
        prefix = item["prefix"]
        host = public_path(prefix)
        role = item["role"]
        if key in result or key.startswith("fixture-") or role not in ROLES or not prefix.endswith("/"):
            raise ValueError("Invalid source policy")
        if host == "httpbingo.org" or (host in hosts and hosts[host] != role):
            raise ValueError("Official roles require distinct publisher hosts")
        hosts[host] = role
        result[key] = dict(item, label=label(item["label"], 60), fixture=False)
    if fixtures:
        for role, name in (("app", "App team"), ("provider", "Infrastructure provider")):
            key = "fixture-" + role
            result[key] = dict(id=key, label=name, role=role, prefix=FIXTURE_PREFIX, fixture=True)
    return result


def validate_url(url, policy):
    if policy["fixture"]:
        if type(url) is str and (
            url == FIXTURE_MISSING or (
                url.startswith(FIXTURE_PREFIX)
                and re.fullmatch(r"[A-Za-z0-9_-]{4,2600}={0,2}", url[len(FIXTURE_PREFIX):])
            )
        ):
            return
        raise ValueError("URL is outside the fixture allowlist")
    public_path(url)
    if not url.startswith(policy["prefix"]) or url == policy["prefix"]:
        raise ValueError("URL is outside the source allowlist")


def scope_key(update):
    return (update["component"], update["region"], update["milestone"], update["event_at"])


def extract(body, ref, policy):
    doc = decode(body.decode("utf-8"))
    fields(doc, ("role", "updates"))
    if doc["role"] != policy["role"] or type(doc["updates"]) is not list or not 1 <= len(doc["updates"]) <= 8:
        raise ValueError("Incorrect publisher role or update count")
    updates = []
    identifiers = set()
    for entry in doc["updates"]:
        fields(entry, ("id", "component", "region", "milestone", "state", "event_at", "posted_at", "excerpt"),
               ("corrects",))
        key = slug(entry["id"])
        event_at = utc(entry["event_at"])
        posted_at = utc(entry["posted_at"])
        if key in identifiers or not event_at <= posted_at <= ref["captured_at"]:
            raise ValueError("Duplicate update ID or impossible chronology")
        milestone = entry["milestone"]
        if milestone not in STATES or entry["state"] not in STATES[milestone]:
            raise ValueError("Unknown milestone state")
        update = {
            "id": key, "snapshot": ref["id"], "source": ref["source"], "role": policy["role"],
            "component": slug(entry["component"]), "region": slug(entry["region"]),
            "milestone": milestone, "state": entry["state"], "event_at": event_at,
            "posted_at": posted_at, "excerpt": label(entry["excerpt"], 400),
        }
        if "corrects" in entry:
            update["corrects"] = slug(entry["corrects"])
            if update["corrects"] == key:
                raise ValueError("An update cannot correct itself")
        updates.append(update)
        identifiers.add(key)
    return updates


def fetch_snapshot(ref, policy, fetch):
    try:
        response = fetch(ref["url"])
        if getattr(response, "status", None) != 200:
            return "UNREACHABLE", []
        body = response.body
    except Exception:
        return "UNREACHABLE", []
    if not isinstance(body, bytes) or len(body) > 16_384:
        return "INVALID_SNAPSHOT", []
    if hashlib.sha256(body).hexdigest() != ref["sha256"]:
        return "HASH_MISMATCH", []
    try:
        return "VERIFIED", extract(body, ref, policy)
    except (ValueError, TypeError, OverflowError, RecursionError):
        return "INVALID_SNAPSHOT", []


def decision(incident, refs, policies, fetch):
    verification = []
    updates = []
    for ref in refs:
        status, extracted = fetch_snapshot(ref, policies[ref["source"]], fetch)
        verification.append(dict(snapshot=ref["id"], source=ref["source"], status=status))
        updates.extend(extracted)
    updates.sort(key=lambda row: (row["posted_at"], row["snapshot"], row["id"]))

    # A publisher can repeat an identical update in a later snapshot. An ID reused
    # with different content invalidates its evidence until the publisher corrects it.
    by_id = {}
    ambiguous = set()
    for update in updates:
        identifier = (update["role"], update["id"])
        first = by_id.setdefault(identifier, update)
        if update != first:
            content = {key: value for key, value in update.items() if key != "snapshot"}
            original = {key: value for key, value in first.items() if key != "snapshot"}
            if content != original:
                ambiguous.add(identifier)
    corrected = {}
    for identifier, update in by_id.items():
        if identifier in ambiguous or "corrects" not in update:
            continue
        previous_id = (update["role"], update["corrects"])
        previous = by_id.get(previous_id)
        if (previous is not None and previous_id not in ambiguous
                and scope_key(previous) == scope_key(update)
                and previous["posted_at"] < update["posted_at"]):
            corrected[previous_id] = update["id"]

    active = []
    for update in updates:
        identifier = (update["role"], update["id"])
        in_scope = (
            update["component"] == incident["component"] and update["region"] == incident["region"]
            and incident["window_start"] <= update["event_at"] <= incident["window_end"]
        )
        update["correction_id"] = corrected.get(identifier, "")
        if identifier in ambiguous:
            update["disposition"] = "AMBIGUOUS_ID"
        elif update is not by_id[identifier]:
            update["disposition"] = "DUPLICATE"
        elif identifier in corrected:
            update["disposition"] = "SUPERSEDED"
        elif "corrects" in update and corrected.get((update["role"], update["corrects"])) != update["id"]:
            update["disposition"] = "INVALID_CORRECTION"
        elif not in_scope:
            update["disposition"] = "OUT_OF_SCOPE"
        else:
            update["disposition"] = "ACTIVE"
            active.append(update)

    findings = []
    evidence_problem = any(item["status"] != "VERIFIED" for item in verification)
    for target in incident["milestones"]:
        scope = (incident["component"], incident["region"], target["kind"], target["at"])
        matching = [update for update in active if scope_key(update) == scope]
        roles = {item["role"] for item in matching}
        states = {item["state"] for item in matching}
        status = "INSUFFICIENT EVIDENCE"
        if evidence_problem:
            reason = "SNAPSHOT_UNVERIFIED"
        elif any(scope_key(row) == scope and row["disposition"] in ("AMBIGUOUS_ID", "INVALID_CORRECTION")
                 for row in updates):
            reason = "UPDATE_UNVERIFIED"
        elif roles != set(ROLES):
            reason = "MISSING_SOURCE"
        elif len(states) > 1:
            status, reason = "DISPUTED", "CONFLICTING_ASSERTIONS"
        elif states == {target["target"]}:
            status, reason = "CONFIRMED", "BOTH_CONFIRM"
        else:
            reason = "TARGET_UNCONFIRMED"
        citations = [
            {key: item[key] for key in ("id", "snapshot", "source", "role", "state", "event_at", "posted_at", "excerpt")}
            for item in matching
        ]
        findings.append(dict(target, status=status, reason=reason, citations=citations))
    return canonical(dict(findings=findings, verification=verification, updates=updates))


class IncidentRelay(gl.Contract):
    sources: str
    incident_count: u32
    incidents: TreeMap[u32, str]
    revisions: TreeMap[str, str]
    snapshots: TreeMap[str, str]

    def __init__(self, policies_json: str, fixtures: bool):
        try:
            self.sources = canonical(source_policies(policies_json, fixtures))
        except (ValueError, TypeError) as error:
            raise gl.vm.UserError(str(error))
        self.incident_count = u32(0)

    def _incident(self, incident_id: u32):
        if incident_id < 1 or incident_id > self.incident_count:
            raise gl.vm.UserError("Incident not found")
        return decode(self.incidents[incident_id])

    def _assert_open_lead(self, entry, expected_revision):
        if entry["lead"] != gl.message.sender_address.as_hex.lower():
            raise gl.vm.UserError("Incident lead required")
        if entry["status"] != "OPEN":
            raise gl.vm.UserError("Incident is closed")
        if entry["revision"] != expected_revision:
            raise gl.vm.UserError("Stale revision")

    @gl.public.view
    def get_sources(self) -> str:
        return self.sources

    @gl.public.view
    def list_incidents(self, before: u32) -> str:
        newest = int(self.incident_count) if before == 0 else min(int(before) - 1, int(self.incident_count))
        return canonical([self._incident(u32(index)) for index in range(newest, max(0, newest - 20), -1)])

    @gl.public.view
    def get_incident(self, incident_id: u32) -> str:
        return canonical(self._incident(incident_id))

    @gl.public.view
    def get_revision(self, incident_id: u32, revision_id: u32) -> str:
        incident = self._incident(incident_id)
        if revision_id < 1 or revision_id > incident["revision"]:
            raise gl.vm.UserError("Revision not found")
        return self.revisions[f"{incident_id}/{revision_id}"]

    @gl.public.write
    def register_incident(self, config_json: str) -> u32:
        try:
            if len(config_json) > 6000:
                raise ValueError("Incident input is too large")
            config = decode(config_json)
            fields(config, ("title", "component", "region", "window_start", "window_end", "app", "provider", "milestones"))
            policies = decode(self.sources)
            app, provider = policies[config["app"]], policies[config["provider"]]
            if app["role"] != "app" or provider["role"] != "provider" or app["fixture"] != provider["fixture"]:
                raise ValueError("Select an app source and provider of the same evidence mode")
            start, end = utc(config["window_start"]), utc(config["window_end"])
            if start >= end or type(config["milestones"]) is not list or not 1 <= len(config["milestones"]) <= 8:
                raise ValueError("Set an ordered review window and one to eight required milestones")
            milestones = []
            seen = set()
            for item in config["milestones"]:
                fields(item, ("kind", "at"))
                kind = item["kind"]
                at = utc(item["at"])
                if kind not in STATES or not start <= at <= end or (kind, at) in seen:
                    raise ValueError("Invalid or duplicate milestone target")
                seen.add((kind, at))
                milestones.append(dict(kind=kind, at=at, target=STATES[kind][0]))
            milestones.sort(key=lambda item: (item["at"], item["kind"]))
            incident = dict(
                id=int(self.incident_count) + 1, title=label(config["title"], 100),
                component=slug(config["component"]), region=slug(config["region"]),
                window_start=start, window_end=end, app=app["id"], provider=provider["id"],
                fixture=app["fixture"], milestones=milestones, lead=gl.message.sender_address.as_hex.lower(),
                status="OPEN", revision=0, snapshot_count=0,
            )
        except (ValueError, KeyError, TypeError, OverflowError, RecursionError) as error:
            raise gl.vm.UserError(f"Invalid incident: {error}")
        incident_id = u32(incident["id"])
        self.incidents[incident_id] = canonical(incident)
        self.incident_count = incident_id
        return incident_id

    @gl.public.write
    def revise(self, incident_id: u32, expected_revision: u32, evidence_json: str) -> u32:
        incident = self._incident(incident_id)
        self._assert_open_lead(incident, expected_revision)
        if expected_revision >= MAX_REVISIONS:
            raise gl.vm.UserError("Revision limit reached")
        previous = decode(self.get_revision(incident_id, expected_revision)) if expected_revision else {}
        active_refs = {item["id"]: item for item in previous.get("refs", [])}
        unusable = {item["snapshot"] for item in previous.get("verification", []) if item["status"] != "VERIFIED"}
        all_refs = [
            decode(self.snapshots[f"{incident_id}/{index}"]) for index in range(1, incident["snapshot_count"] + 1)
        ]
        identity = {(item["source"], item["url"], item["sha256"]) for item in all_refs}
        policies = decode(self.sources)
        additions = []
        try:
            if len(evidence_json) > 24_000:
                raise ValueError("Evidence input is too large")
            evidence = decode(evidence_json)
            if type(evidence) is not list or len(all_refs) + len(evidence) > MAX_SNAPSHOTS:
                raise ValueError("Evidence must be a list within the snapshot limit")
            if not evidence and (not expected_revision or not unusable):
                raise ValueError("Add new evidence or retry an unverified snapshot")
            for item in evidence:
                fields(item, ("source", "url", "captured_at", "sha256"), ("replaces",))
                source = item["source"]
                if source not in (incident["app"], incident["provider"]):
                    raise ValueError("Source is not registered for this incident")
                url, digest = item["url"], item["sha256"]
                validate_url(url, policies[source])
                if type(digest) is not str or not SHA256.fullmatch(digest) or (source, url, digest) in identity:
                    raise ValueError("Invalid hash or duplicate evidence reference")
                ref = dict(id=len(all_refs) + len(additions) + 1, source=source, url=url, sha256=digest,
                           captured_at=utc(item["captured_at"]))
                if "replaces" in item:
                    old = item["replaces"]
                    if (type(old) is not int or old not in unusable or old not in active_refs
                            or active_refs[old]["source"] != source):
                        raise ValueError("Only an active unverified reference from the same source can be replaced")
                    del active_refs[old]
                    ref["replaces"] = old
                identity.add((source, url, digest))
                active_refs[ref["id"]] = ref
                additions.append(ref)
        except (ValueError, TypeError, OverflowError, RecursionError) as error:
            raise gl.vm.UserError(f"Invalid evidence: {error}")
        refs = list(active_refs.values())

        def evaluate():
            return decision(incident, refs, policies, gl.nondet.web.get)

        def validate(proposal):
            independently_derived = evaluate()
            return isinstance(proposal, gl.vm.Return) and proposal.calldata == independently_derived

        outcome = decode(gl.vm.run_nondet_unsafe(evaluate, validate))
        revision_id = int(expected_revision) + 1
        outcome.update(id=revision_id, parent=int(expected_revision), refs=refs)
        for ref in additions:
            self.snapshots[f"{incident_id}/{ref['id']}"] = canonical(ref)
        self.revisions[f"{incident_id}/{revision_id}"] = canonical(outcome)
        incident["revision"] = revision_id
        incident["snapshot_count"] += len(additions)
        self.incidents[incident_id] = canonical(incident)
        return u32(revision_id)

    @gl.public.write
    def close_incident(self, incident_id: u32, expected_revision: u32) -> None:
        incident = self._incident(incident_id)
        self._assert_open_lead(incident, expected_revision)
        if expected_revision == 0:
            raise gl.vm.UserError("A confirmed revision is required")
        revision = decode(self.get_revision(incident_id, expected_revision))
        if any(item["status"] != "CONFIRMED" for item in revision["findings"]):
            raise gl.vm.UserError("Required milestone is blocking closure")
        incident["status"] = "CLOSED"
        self.incidents[incident_id] = canonical(incident)
