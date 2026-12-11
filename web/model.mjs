import { TransactionHashVariant } from 'genlayer-js/types';
import { chain, createClient, isSuccessful, reader, quote } from './studio.mjs';
import { deployment } from './deployment.mjs';

const configured = import.meta.env.VITE_RELAY_CONTRACT;
export const address = configured || deployment.address;
export const example = configured ? null : deployment.reviewIncident;
export const liveActivity = configured ? [] : deployment.activity;
export const enabled = /^0x[0-9a-f]{40}$/i.test(address || '');

export async function read(functionName, ...args) {
  const result = await reader.readContract({
    address, functionName, args,
    transactionHashVariant: TransactionHashVariant.LATEST_FINAL,
  });
  return JSON.parse(result);
}

export async function walletAccount(request = false) {
  const provider = window.ethereum;
  if (!provider) {
    if (request) throw new Error('Open this dashboard in a browser with a StudioNet-compatible wallet.');
    return '';
  }
  const accounts = await provider.request({ method: request ? 'eth_requestAccounts' : 'eth_accounts' });
  return accounts[0]?.toLowerCase() ?? '';
}

export async function submit(account, functionName, args) {
  const provider = window.ethereum;
  const chainId = '0x' + chain.id.toString(16);
  const activeChain = await provider.request({ method: 'eth_chainId' });
  if (Number(activeChain) !== chain.id) {
    const change = { method: 'wallet_switchEthereumChain', params: [{ chainId }] };
    try {
      await provider.request(change);
    } catch (error) {
      if (error.code !== 4902) throw error;
      await provider.request({
        method: 'wallet_addEthereumChain',
        params: [{
          chainId, chainName: 'GenLayer StudioNet', nativeCurrency: chain.nativeCurrency,
          rpcUrls: chain.rpcUrls.default.http, blockExplorerUrls: ['https://explorer-studio.genlayer.com'],
        }],
      });
      await provider.request(change);
    }
    const selected = await provider.request({ method: 'eth_chainId' });
    if (Number(selected) !== chain.id) throw new Error('Switch your wallet to GenLayer StudioNet.');
  }
  const client = createClient({ chain, account, provider });
  const fees = await quote(reader, functionName);
  return client.writeContract({ address, functionName, args, fees });
}

export async function receipt(hash) {
  const tx = await reader.getTransaction({ hash });
  if (!tx) return { stage: 'pending', detail: 'Waiting for the transaction to appear on StudioNet.' };
  const status = tx.statusName ?? tx.status;
  const execution = tx.txExecutionResultName;
  const result = tx.consensus_data?.leader_receipt;
  const leaderReceipt = Array.isArray(result) ? result[0] : result;
  const payload = leaderReceipt?.result?.payload;
  const outcome = typeof payload === 'string' ? payload : payload?.readable;
  if (status === 'FINALIZED') {
    return isSuccessful(tx)
      ? { stage: 'finalized', detail: 'Finalized on StudioNet.', result: outcome }
      : { stage: 'failed', detail: typeof outcome === 'string' ? outcome : (execution || 'Execution failed.'), result: outcome };
  }
  if (status === 'CANCELED') return { stage: 'failed', detail: 'Canceled on StudioNet.' };
  return {
    stage: 'pending',
    detail: status === 'ACCEPTED' ? 'Accepted. Waiting for finality.' : 'Waiting for StudioNet consensus.',
  };
}
