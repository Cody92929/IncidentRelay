import { createClient, isSuccessful } from 'genlayer-js';
import { studionet } from 'genlayer-js/chains';

export const chain = studionet;
export const explorer = 'https://explorer-studio.genlayer.com';
export const transactionLink = hash => explorer + '/tx/' + hash;
export const contractLink = address => explorer + '/address/' + address;
export const reader = createClient({ chain });
export { createClient, isSuccessful };

export async function quote(client, method) {
  const policy = await client.getCurrentFeePolicy();
  if (!policy.enabled) return undefined;
  const web = method === 'revise';
  const budget = web ? 50_000_000_000_000_000n : 25_000_000_000_000_000n;
  const estimate = await client.estimateTransactionFees({
    leaderTimeunitsAllocation: web ? 180n : 90n,
    validatorTimeunitsAllocation: web ? 180n : 90n,
    executionBudgetPerRound: budget > policy.executionBudgetFloor ? budget : policy.executionBudgetFloor * 2n,
    totalMessageFees: 0n,
    appealRounds: 1n,
    rotations: [1n, 1n],
  });
  return { distribution: estimate.distribution, feeValue: estimate.feeValue };
}
