export const kindLabel = { impact: 'Impact', mitigation: 'Mitigation', restoration: 'Restoration' };
export const verdictLabel = {
  CONFIRMED: 'Confirmed', DISPUTED: 'Disputed', 'INSUFFICIENT EVIDENCE': 'Insufficient evidence',
};
export const reasonLabel = {
  BOTH_CONFIRM: 'Both sources confirm the required state for this event.',
  CONFLICTING_ASSERTIONS: 'The sources report different states for the same component, region and event time.',
  MISSING_SOURCE: 'At least one source has no verified update for this event.',
  SNAPSHOT_UNVERIFIED: 'One or more snapshots could not be verified.',
  UPDATE_UNVERIFIED: 'An update has an ambiguous ID or an invalid correction.',
  TARGET_UNCONFIRMED: 'The sources have yet to confirm the required state.',
};
export const snapshotLabel = {
  VERIFIED: 'Verified', UNREACHABLE: 'Unreachable', HASH_MISMATCH: 'Hash mismatch', INVALID_SNAPSHOT: 'Invalid snapshot',
};
export const dispositionLabel = {
  SUPERSEDED: 'Corrected', DUPLICATE: 'Repeated update', OUT_OF_SCOPE: 'Outside review scope',
  AMBIGUOUS_ID: 'Ambiguous update ID', INVALID_CORRECTION: 'Invalid correction',
};
export const stageLabel = { pending: 'Pending', finalized: 'Finalized', failed: 'Failed' };
export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
export const time = iso => iso ? iso.slice(11, 16) : '';
export const instant = iso => iso ? iso.replace('T', ' ').replace('Z', ' UTC') : '';
export const day = iso => iso
  ? new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(iso))
  : '';
export const human = value => String(value ?? '').toLowerCase().split('_').map(
  (part, index) => index === 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part,
).join(' ');
export const shortHash = value => String(value).slice(0, 8) + '…' + String(value).slice(-6);
export const safeUrl = value => /^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9._~\/=-]+$/.test(String(value)) ? esc(value) : '';
export const issueCode = id => 'IR-' + String(id).padStart(3, '0');
