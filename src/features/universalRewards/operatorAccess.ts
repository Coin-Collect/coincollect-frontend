import { encodeFunctionData, isAddressEqual, maxUint256, parseAbi, type Address } from 'viem'
import type { V3Client, V3Deployment } from './runtime'

export const operatorAccessAbi = parseAbi([
  'function owner() view returns (address)',
  'function pendingOwner() view returns (address)',
  'function ledger() view returns (address)',
  'function vault() view returns (address)',
  'function epoch() view returns (uint64)',
  'function operatorPage(uint256 offset) view returns (address[] accounts, uint256 total)',
  'function canOperate(address account) view returns (bool)',
  'function operatorPolicy(address operator) view returns (uint64 epoch, uint64 revision, uint64 expiresAt, uint8 mode)',
  'function spending(address operator,address token) view returns (uint256 ceiling,uint256 used,uint256 remaining)',
  'function collectionRuntimeHash(address collection) view returns (bytes32)',
  'function collectionApproved(address collection) view returns (bool)',
  'function setCollectionApproval(address collection,bytes32 runtimeHash)',
  'function setOperator(address operator,uint8 mode,uint64 expiresAt,(address token,uint256 ceiling)[] budgets)',
  'function revokeOperator(address operator)',
  'function nominateOwner(address nominee)',
  'function acceptOwnership()',
  'event OperatorAuthorized(address indexed operator,uint8 mode,uint64 expiresAt,uint64 revision)',
  'event AllowanceSet(address indexed operator,address indexed token,uint256 ceiling,uint64 revision)',
  'event TreasuryCommitted(address indexed operator,address indexed token,address indexed component,uint256 amount)',
])
export const authorityRelationshipAbi = parseAbi([
  'function access() view returns (address)',
  'function admin() view returns (address)',
  'function treasury() view returns (address)',
  'function registry() view returns (address)',
  'function planner() view returns (address)',
  'function swapAdapter() view returns (address)',
])

export type OperatorBudget = { token: Address; ceiling: bigint }

export function operatorIsUnlimited(remaining: bigint) {
  return remaining === maxUint256
}

export async function canManageV3(
  client: V3Client, deployment: V3Deployment, account: Address, owner: Address, blockNumber?: bigint,
) {
  const authority = deployment.authority?.access.address
  if (!authority) return isAddressEqual(owner, account)
  return client.readContract({ address: authority, abi: operatorAccessAbi, functionName: 'canOperate', args: [account], blockNumber })
}

export async function readOperatorSpending(
  client: V3Client, deployment: V3Deployment, account: Address, token: Address, blockNumber?: bigint,
) {
  const authority = deployment.authority?.access.address
  if (!authority) return { ceiling: maxUint256, used: 0n, remaining: maxUint256 }
  const [ceiling, used, remaining] = await client.readContract({
    address: authority, abi: operatorAccessAbi, functionName: 'spending', args: [account, token], blockNumber,
  })
  return { ceiling, used, remaining }
}

export async function assertOperatorSpending(
  client: V3Client, deployment: V3Deployment, account: Address, budgets: readonly OperatorBudget[],
) {
  const total = new Map<Address, bigint>()
  for (const { token, ceiling } of budgets) {
    total.set(token, (total.get(token) ?? 0n) + ceiling)
  }
  await Promise.all(Array.from(total, async ([token, amount]) => {
    const { remaining } = await readOperatorSpending(client, deployment, account, token)
    if (amount > remaining) throw new Error('This amount exceeds your remaining Treasury allowance.')
  }))
}

type OperatorMutation =
  | { functionName: 'setOperator'; args: readonly [Address, number, bigint, readonly OperatorBudget[]] }
  | { functionName: 'revokeOperator' | 'nominateOwner'; args: readonly [Address] }
  | { functionName: 'acceptOwnership'; args: readonly [] }
  | { functionName: 'setCollectionApproval'; args: readonly [Address, `0x${string}`] }

export function operatorCall(deployment: V3Deployment, mutation: OperatorMutation) {
  const to = deployment.authority?.access.address
  if (!to) throw new Error('This deployment does not support Team & Access.')
  return { to, data: encodeFunctionData({ abi: operatorAccessAbi, ...mutation }) }
}
