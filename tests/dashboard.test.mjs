import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createPublicClient, createWalletClient, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { chain } from '../web/studio.mjs';
import { app, delayed } from '../scripts/scenarios.mjs';

const origin = process.env.RELAY_BROWSER_TEST_ORIGIN ?? 'http://127.0.0.1:3000';
const keyFile = process.env.RELAY_TEST_WALLET_FILE;
const proxyServer = process.env.RELAY_BROWSER_PROXY;
let browser;

before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.RELAY_CHROMIUM || undefined,
    args: proxyServer
      ? ['--proxy-server=' + proxyServer, '--proxy-bypass-list=127.0.0.1;localhost;[::1]']
      : [],
  });
});

after(async () => { await browser?.close(); });

async function open(width, height) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  page.setDefaultTimeout(25_000);
  return { context, page };
}

async function assertNoOverflow(page) {
  const dimensions = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  assert.ok(dimensions.content <= dimensions.viewport, JSON.stringify(dimensions));
}

test('desktop compares real pinned sources, opens evidence and reads immutable revisions', async () => {
  const { context, page } = await open(1440, 900);
  try {
    await page.goto(origin);
    await page.getByRole('heading', { name: 'Payments API recovery review' }).waitFor();
    await page.getByText('Closure blocked', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Connect wallet' }).count(), 1);
    const [appCard, providerCard] = await Promise.all([
      page.locator('.source-grid .app').boundingBox(), page.locator('.source-grid .provider').boundingBox(),
    ]);
    assert.equal(appCard.y, providerCard.y);
    assert.ok(appCard.x < providerCard.x);
    assert.equal(await page.getByRole('link', { name: 'Open pinned update' }).count(), 2);
    assert.equal(await page.getByRole('button', { name: 'Close incident', exact: true }).count(), 0);
    await page.getByRole('navigation', { name: 'Incident sections' }).getByRole('button', { name: /^Evidence/ }).click();
    await page.getByText(app.sha256, { exact: true }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Open pinned snapshot' }).count(), 2);
    await page.locator('button[data-incident="1"]').click();
    await page.getByText('Incident closed', { exact: true }).waitFor();
    await page.getByText('Both sources confirm the required state for this event.').waitFor();
    await page.getByRole('button', { name: 'Revision history' }).click();
    await page.getByRole('button', { name: /Revision 1 Earlier findings/ }).click();
    await page.getByText('Viewing revision 1', { exact: true }).waitFor();
    await page.getByText('The sources report different states for the same component, region and event time.').waitFor();
    await page.getByRole('button', { name: 'Go to latest revision' }).click();
    await page.getByText('Incident closed', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Transactions', exact: true }).click();
    await page.locator('.activity-row').filter({ hasText: 'Acceptance demo · Denied close' })
      .getByText('Required milestone is blocking closure', { exact: true }).waitFor();
    await page.locator('.activity-row').filter({ hasText: 'Acceptance demo · Denied close' })
      .getByText('Failed', { exact: true }).waitFor();
    await page.locator('.activity-row').filter({ hasText: 'Acceptance demo · Close incident' })
      .getByText('Finalized', { exact: true }).waitFor();
    await assertNoOverflow(page);
  } finally {
    await context.close();
  }
});

test('mobile stacks source cards, exposes the next action and navigates through the drawer', async () => {
  const { context, page } = await open(390, 844);
  try {
    await page.goto(origin);
    await page.getByRole('heading', { name: 'Payments API recovery review' }).waitFor();
    await page.getByRole('button', { name: 'Add evidence', exact: false }).waitFor();
    const [appCard, providerCard] = await Promise.all([
      page.locator('.source-grid .app').boundingBox(), page.locator('.source-grid .provider').boundingBox(),
    ]);
    assert.equal(appCard.x, providerCard.x);
    assert.ok(appCard.y < providerCard.y);
    await assertNoOverflow(page);
    await page.getByRole('button', { name: 'Toggle incident navigation' }).click();
    await page.locator('button[data-incident="1"]').click();
    await page.getByText('Incident closed', { exact: true }).waitFor();
    await page.setViewportSize({ width: 320, height: 700 });
    await assertNoOverflow(page);
  } finally {
    await context.close();
  }
});

test('controlled injected wallet signs live register, evidence and close transactions', {
  skip: !keyFile,
  timeout: 540_000,
}, async () => {
  const { context, page } = await open(1240, 850);
  const account = privateKeyToAccount((await readFile(keyFile, 'utf8')).trim());
  const wallet = createWalletClient({ account, chain, transport: http() });
  const publicClient = createPublicClient({ chain, transport: http() });
  const hashes = [];

  try {
    await page.exposeFunction('relayTestWallet', async ({ method, params }) => {
      if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [account.address];
      if (method === 'eth_chainId') return '0xf22f';
      if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
      if (method === 'eth_sendTransaction') {
        const call = params[0];
        const hash = await wallet.sendTransaction({
          to: call.to, data: call.data, value: BigInt(call.value ?? 0),
          gas: call.gas ? BigInt(call.gas) : undefined,
          gasPrice: call.gasPrice ? BigInt(call.gasPrice) : undefined,
          nonce: call.nonce ? Number(call.nonce) : undefined,
          type: 'legacy',
        });
        hashes.push(hash);
        return hash;
      }
      return publicClient.request({ method, params });
    });
    await page.addInitScript(() => {
      window.ethereum = { request: window.relayTestWallet, on() {} };
    });
    const title = 'Browser fixture verification ' + Date.now();
    await page.goto(origin);
    await page.getByRole('heading', { name: 'Payments API recovery review' }).waitFor();

    await page.getByRole('button', { name: /New incident/ }).click();
    let dialog = page.getByRole('dialog');
    await dialog.getByLabel('Incident title').fill(title);
    await dialog.getByLabel('Component').fill('payments-api');
    await dialog.getByLabel('Region').fill('eu-west-1');
    await dialog.getByLabel('Review start').fill('2026-06-18T10:00:00Z');
    await dialog.getByLabel('Review end').fill('2026-06-18T11:00:00Z');
    await dialog.getByLabel('Event time').fill('2026-06-18T10:42:00Z');
    await dialog.getByRole('button', { name: 'Register incident' }).click();
    await page.getByRole('heading', { name: title }).waitFor({ timeout: 180_000 });

    await page.getByRole('button', { name: /Add evidence/ }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /Add snapshot/ }).click();
    for (const [index, evidence] of [app, delayed].entries()) {
      const fields = dialog.locator('fieldset').nth(index);
      await fields.getByLabel('Publisher').selectOption(evidence.source);
      await fields.getByLabel('Captured time').fill(evidence.captured_at);
      await fields.getByLabel('Public snapshot URL').fill(evidence.url);
      await fields.getByLabel('SHA-256', { exact: true }).fill(evidence.sha256);
    }
    await dialog.getByRole('button', { name: 'Submit revision' }).click();
    await page.locator('.local-action').getByText('Pending', { exact: true }).waitFor();
    await page.getByText('Ready to close', { exact: true }).waitFor({ timeout: 180_000 });

    await page.getByRole('button', { name: /Close incident/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Close incident' }).click();
    await page.getByText('Incident closed', { exact: true }).waitFor({ timeout: 180_000 });
    assert.equal(hashes.length, 3);
    console.log(JSON.stringify({ title, incident: new URL(page.url()).searchParams.get('incident'), transactions: hashes }));
  } finally {
    await context.close();
  }
});
