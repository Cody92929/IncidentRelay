import assert from 'node:assert/strict';
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { createClient, chain as studionet, quote, transactionLink } from '../web/studio.mjs';
import { ExecutionResult, TransactionHashVariant } from 'genlayer-js/types';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { app, provider, clarification, delayed, otherScope, down, altered, config } from './scenarios.mjs';

const [command, argument] = process.argv.slice(2);
const logFile = process.env.RELAY_TX_LOG;
const publicClient = createClient({ chain: studionet });
const addressPattern = /^0x[0-9a-f]{40}$/i;

async function accountAt(path) {
  if (process.env.STUDIO_PRIVATE_KEY) return privateKeyToAccount(process.env.STUDIO_PRIVATE_KEY);
  if (!path) throw new Error('Set STUDIO_PRIVATE_KEY or RELAY_STUDIO_KEY_FILE for a disposable StudioNet signer');
  try {
    return privateKeyToAccount((await readFile(path, 'utf8')).trim());
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const key = generatePrivateKey();
    await writeFile(path, key + '\n', { flag: 'wx', mode: 0o600 });
    return privateKeyToAccount(key);
  }
}

async function log(info) {
  const line = JSON.stringify(info);
  console.log(line);
  if (logFile) await appendFile(logFile, line + '\n');
}

async function finalized(label, hash, expected = true) {
  await log({ label, hash, result: 'submitted' });
  const tx = await publicClient.waitForFinalization({ hash, retries: 90, interval: 2000, fullTransaction: true });
  const leader = tx.consensus_data?.leader_receipt;
  const receipt = Array.isArray(leader) ? leader[0] : leader;
  const execution = tx.txExecutionResultName ?? receipt?.execution_result ?? tx.result;
  const successful = execution === ExecutionResult.FINISHED_WITH_RETURN
    || execution === 'SUCCESS' || execution === 'success';
  await log({
    label, hash, status: tx.statusName ?? tx.status, execution,
    vote: tx.resultName ?? tx.result, contract: tx.data?.contract_address ?? tx.to_address,
    receiptResult: receipt?.result,
    explorer: transactionLink(hash),
  });
  const shouldSucceed = expected === true;
  assert.equal(successful, shouldSucceed, label + ' execution');
  if (!shouldSucceed) {
    assert.equal(execution, ExecutionResult.FINISHED_WITH_ERROR, label + ' contract rejection');
    assert.ok(JSON.stringify(receipt?.result).includes(expected), label + ' exact contract error');
  }
  return tx;
}

async function fund(address, amount) {
  const result = await publicClient.request({ method: 'sim_fundAccount', params: [address, amount] });
  await log({ label: 'faucet', address, result, balance: String(await publicClient.getBalance({ address })) });
}

async function main() {
  const chainId = await publicClient.getChainId();
  assert.equal(chainId, 61999, 'Only StudioNet is supported');
  const readOnly = ['schema', 'read', 'track'].includes(command);
  const lead = readOnly ? null : await accountAt(process.env.RELAY_STUDIO_KEY_FILE);
  const client = lead ? createClient({ chain: studionet, account: lead }) : publicClient;
  if (command === 'fund') {
    await fund(lead.address, argument ? Number(argument) : 100_000_000_000_000_000_000);

    return;
  }
  if (command === 'track') {
    assert.match(argument ?? '', /^0x[0-9a-f]{64}$/i, 'Transaction hash required');
    await finalized('track', argument, process.env.RELAY_EXPECT_ERROR ?? true);
    return;
  }
  if (command === 'schema' || command === 'deploy') {
    const code = await readFile(new URL('../contracts/incident_relay.py', import.meta.url), 'utf8');
    if (command === 'schema') {
      console.log(JSON.stringify(await publicClient.getContractSchemaForCode(code), null, 2));
      return;
    }
    const official = process.env.RELAY_SOURCES_FILE ? await readFile(process.env.RELAY_SOURCES_FILE, 'utf8') : '[]';
    const withFixtures = process.env.RELAY_DISABLE_FIXTURES !== '1';
    const fees = await quote(client, 'deploy');
    if (fees) console.log('Deploy fee deposit (wei)', String(fees.feeValue));
    const hash = await client.deployContract({ code, args: [official, withFixtures], fees });
    const tx = await finalized('deploy', hash);
    const address = tx.data?.contract_address ?? tx.to_address;
    assert.match(address, addressPattern, 'Deployment address');
    const sources = await publicClient.readContract({
      address, functionName: 'get_sources', args: [], transactionHashVariant: TransactionHashVariant.LATEST_FINAL,
    });
    await log({ label: 'deployment-read', address, sources: JSON.parse(sources) });
    return;
  }
  const address = argument ?? process.env.STUDIO_CONTRACT_ADDRESS;
  assert.match(address ?? '', addressPattern, 'StudioNet contract address required');
  const read = async (functionName, ...args) => JSON.parse(await publicClient.readContract({
    address, functionName, args, transactionHashVariant: TransactionHashVariant.LATEST_FINAL,
  }));
  if (command === 'read') {
    console.log(JSON.stringify(await read('list_incidents', 0), null, 2));
    return;
  }
  async function write(label, functionName, args, expected = true, signer = client) {
    const fees = await quote(signer, functionName);
    return signer.writeContract({ address, functionName, args, value: 0n, fees })
      .then(hash => finalized(label, hash, expected));
  }
  async function register(title, label) {
    await write(label, 'register_incident', [JSON.stringify(config(title))]);
    const entries = await read('list_incidents', 0);
    const created = entries.find(item => item.lead === lead.address.toLowerCase() && item.title === title);
    assert.ok(created, 'Registered incident readable at final state');
    await log({ label: label + '-read', incident: created.id, title: created.title });
    return created.id;
  }
  async function revise(id, previous, evidence, status, label) {
    await write(label, 'revise', [id, previous, JSON.stringify(evidence)]);
    const revision = await read('get_revision', id, previous + 1);
    assert.equal(revision.findings[0].status, status, label + ' finding');
    await log({
      label: label + '-read', incident: id, revision: revision.id, finding: revision.findings[0].status,
      reason: revision.findings[0].reason, evidence: revision.verification.map(item => item.status),
      updates: revision.updates.map(item => [item.id, item.disposition, item.event_at, item.posted_at]),
    });
    return revision;
  }
  if (command === 'demo') {
    const incident = await register('Payments API recovery', 'register');
    await revise(incident, 0, [app, provider], 'DISPUTED', 'disputed-revision');
    await write('blocked-close', 'close_incident', [incident, 1], 'Required milestone is blocking closure');
    assert.equal((await read('get_incident', incident)).status, 'OPEN');
    await revise(incident, 1, [clarification], 'CONFIRMED', 'clarified-revision');
    assert.equal((await read('get_revision', incident, 1)).findings[0].status, 'DISPUTED');
    await write('close', 'close_incident', [incident, 2]);
    assert.equal((await read('get_incident', incident)).status, 'CLOSED');
    await log({ label: 'closed-read', incident, status: 'CLOSED' });
  } else if (command === 'edges') {
    const other = privateKeyToAccount(generatePrivateKey());
    await fund(other.address, 1_000_000_000_000_000_000);
    const foreign = createClient({ chain: studionet, account: other });
    const incident = await register('Evidence checks', 'edge-register');
    await write('close-without-revision', 'close_incident', [incident, 0], 'A confirmed revision is required');
    const missing = await revise(incident, 0, [app, otherScope], 'INSUFFICIENT EVIDENCE', 'scope-and-missing');
    assert.equal(missing.findings[0].reason, 'MISSING_SOURCE');
    assert.equal(missing.updates.find(item => item.id === 'provider-us').disposition, 'OUT_OF_SCOPE');
    const confirmed = await revise(incident, 1, [delayed], 'CONFIRMED', 'delayed-post');
    assert.equal(confirmed.findings[0].citations.find(item => item.role === 'provider').event_at, '2026-06-18T10:42:00Z');
    await write('unauthorized-close', 'close_incident', [incident, 2], 'Incident lead required', foreign);
    await write('stale-close', 'close_incident', [incident, 1], 'Stale revision');
    const unreachable = await revise(incident, 2, [down], 'INSUFFICIENT EVIDENCE', 'unreachable-source');
    assert.equal(unreachable.verification.at(-1).status, 'UNREACHABLE');
    const mismatch = await revise(incident, 3, [{ ...altered, replaces: 4 }], 'INSUFFICIENT EVIDENCE', 'altered-source');
    assert.equal(mismatch.verification.at(-1).status, 'HASH_MISMATCH');
    await write('insufficient-close', 'close_incident', [incident, 4], 'Required milestone is blocking closure');
  } else if (command === 'review') {
    const incident = await register('Payments API recovery review', 'review-register');
    await revise(incident, 0, [app, provider], 'DISPUTED', 'review-disputed');
  } else {
    throw new Error('Choose fund, schema, deploy, demo, edges, review, read, or track');
  }
}

main().catch(error => {
  console.error(error.shortMessage ?? error.message);
  if (error.cause) console.error(error.cause.shortMessage ?? error.cause.message);
  process.exitCode = 1;
});
