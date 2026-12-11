import { createHash } from 'node:crypto';

export const eventAt = '2026-06-18T10:42:00Z';
export const captureAt = '2026-06-18T11:30:00Z';
export const config = (title) => ({
  title, component: 'payments-api', region: 'eu-west-1',
  window_start: '2026-06-18T10:00:00Z', window_end: '2026-06-18T11:00:00Z',
  app: 'fixture-app', provider: 'fixture-provider',
  milestones: [{ kind: 'restoration', at: eventAt }],
});

function update(id, state, excerpt, extra = {}) {
  return {
    id, component: 'payments-api', region: 'eu-west-1', milestone: 'restoration',
    state, event_at: eventAt, posted_at: '2026-06-18T10:45:00Z', excerpt, ...extra,
  };
}

export function fixture(role, updates) {
  const body = Buffer.from(JSON.stringify({ role, updates }), 'utf8');
  const token = body.toString('base64').replaceAll('+', '-').replaceAll('/', '_');
  return {
    source: 'fixture-' + role, url: 'https://httpbingo.org/base64/' + token,
    captured_at: captureAt, sha256: createHash('sha256').update(body).digest('hex'),
  };
}

export const app = fixture('app', [
  update('app-restore', 'RESTORED', 'Payments API restored in eu-west-1 at 10:42 UTC.'),
]);
export const provider = fixture('provider', [
  update('provider-partial', 'PARTIAL_RECOVERY', 'Payments API was in partial recovery in eu-west-1 at 10:42 UTC.'),
]);
export const clarification = fixture('provider', [
  update('provider-clarification', 'RESTORED',
    'Correction to provider-partial: Payments API was fully restored in eu-west-1 at 10:42 UTC.',
    { posted_at: '2026-06-18T11:10:00Z', corrects: 'provider-partial' }),
]);
export const delayed = fixture('provider', [
  update('provider-delayed', 'RESTORED', 'Payments API was fully restored in eu-west-1 at 10:42 UTC.',
    { event_at: '2026-06-18T12:42:00+02:00', posted_at: '2026-06-18T11:12:00Z' }),
]);
export const otherScope = fixture('provider', [
  update('provider-us', 'PARTIAL_RECOVERY', 'Payments API remained in partial recovery in us-east-1.',
    { region: 'us-east-1' }),
  update('provider-earlier', 'PARTIAL_RECOVERY', 'Payments API in eu-west-1 was partially recovered at 10:30 UTC.',
    { event_at: '2026-06-18T10:30:00Z' }),
]);
export const down = {
  source: 'fixture-provider', url: 'https://httpbingo.org/status/503',
  captured_at: captureAt, sha256: '0'.repeat(64),
};
export const altered = { ...provider, sha256: 'f'.repeat(64) };
