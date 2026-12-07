import { getAddress, keccak256, type Hex } from 'viem'
import { parseV3DeploymentRegistry, validateV3Deployment, v3DeploymentPath, type V3Client, type V3Deployment } from './runtime'
import linksV311 from './linksV311.json'
import linksV312 from './linksV312.json'

const hash = ('0x' + 'ab'.repeat(32)) as `0x${string}`
const address = (number: number) => getAddress('0x' + number.toString(16).padStart(40, '0'))
const entry = (id: string, number: number) => ({
  id,
  chainId: 31337,
  address: address(number),
  runtimeHash: hash,
  treasury: { address: address(number + 10), runtimeHash: hash },
})
const current = entry('v3.10', 1)
const older = entry('v3.9', 2)
const defaultDeployment: V3Deployment = { address: current.address, runtimeHash: hash, chainId: 31337 }

test('retains the single-deployment configuration and bare URLs', () => {
  expect(parseV3DeploymentRegistry(undefined, defaultDeployment)).toEqual([defaultDeployment])
  expect(v3DeploymentPath('/nftpools/v3/1', defaultDeployment)).toBe('/nftpools/v3/1')
})

test('scopes the same pool ID across independently verified deployments', () => {
  const [legacy, primary] = parseV3DeploymentRegistry(JSON.stringify([older, current]), defaultDeployment)
  expect([legacy.primary, primary.primary]).toEqual([false, true])
  expect(v3DeploymentPath('/nftpools/v3/1', legacy)).toBe('/nftpools/v3/1?deployment=v3.9')
  expect(v3DeploymentPath('/nftpools/v3/1', primary)).toBe('/nftpools/v3/1?deployment=v3.10')
})

test.each([
  [older],
  [current, { ...older, chainId: 137 }],
  [current, { ...older, id: current.id }],
  [current, { ...older, address: current.address }],
  [current, { ...older, treasury: current.treasury }],
  [{ ...current, runtimeHash: '0x' + '00'.repeat(32) }, older],
].map((entries) => [JSON.stringify(entries)]))('rejects an ambiguous or mismatched registry', (registry) => {
  expect(() => parseV3DeploymentRegistry(registry, defaultDeployment)).toThrow()
})

test('requires exact non-overlapping V3.11 library identities without changing older profiles', () => {
  const modular = entry('v3.11', 3)
  const libraries = Object.fromEntries([
    'ManagedRewardPositions', 'DirectPositionsV311', 'RewardTransferV38',
    'LedgerFundingV311', 'TreasuryRewardFunding', 'PoolConfigurationV311',
  ].map((name, index) => [name, { address: address(30 + index), runtimeHash: hash }]))
  const parse = (record: typeof modular | (typeof modular & { libraries: typeof libraries })) =>
    parseV3DeploymentRegistry(JSON.stringify([record, current]), defaultDeployment)
  expect(parse({ ...modular, libraries })[0].libraries).toEqual(libraries)
  expect(() => parse(modular)).toThrow('complete linked library')
  expect(() => parse({ ...modular, libraries: { ...libraries, RewardTransferV38: libraries.LedgerFundingV311 } }))
    .toThrow('Duplicate V3.11 linked library')
  expect(parse({ ...modular, libraries })[1].libraries).toBeUndefined()
})

test('verifies both direct and transitive link offsets at the same block as Treasury', async () => {
  const ledgerName = 'UniversalRewardsV311'
  const modular = entry('v3.11', 3)
  const addresses = Object.fromEntries(Object.keys(linksV311).map((name, index) => [name, address(30 + index)]))
  addresses[ledgerName] = modular.address
  // Use synthetic bytecode so the test can change one link without a chain or RPC.
  const runtimes = Object.fromEntries(Object.entries(linksV311).map(([name, links]) => {
    const runtime = Buffer.alloc(16_000)
    for (const [target, offsets] of Object.entries(links) as [string, number[]][]) {
      for (const offset of offsets) Buffer.from(addresses[target].slice(2), 'hex').copy(runtime, offset)
    }
    return [addresses[name], ('0x' + runtime.toString('hex')) as Hex]
  }))
  runtimes[modular.treasury.address] = '0x12'
  const configured = () => ({
    ...modular,
    runtimeHash: keccak256(runtimes[modular.address]),
    treasury: { ...modular.treasury, runtimeHash: keccak256(runtimes[modular.treasury.address]) },
    libraries: Object.fromEntries(Object.keys(linksV311).filter((name) => name !== ledgerName).map((name) => [
      name, { address: addresses[name], runtimeHash: keccak256(runtimes[addresses[name]]) },
    ])),
  })
  const getCode = jest.fn(async (request: { address: string; blockNumber?: bigint }) => runtimes[request.address])
  const client = {
    getBlockNumber: async () => 100n,
    getChainId: async () => 31337,
    getCode,
    readContract: async ({ functionName }: { functionName: string }) =>
      functionName === 'ledger' ? modular.address : modular.treasury.address,
  } as unknown as V3Client
  await expect(validateV3Deployment(client, configured())).resolves.toBeUndefined()
  expect(getCode.mock.calls.every(([{ blockNumber }]) => blockNumber === 100n)).toBe(true)
  runtimes[addresses.DirectPositionsV311] = '0x12'
  await expect(validateV3Deployment(client, configured())).rejects.toThrow('linked address mismatch')
})

test('requires V3.12 authority components in addition to all linked libraries', () => {
  const team = entry('v3.12', 4)
  const libraries = Object.fromEntries(Object.keys(linksV312).filter((name) => name !== 'UniversalRewardsV312')
    .map((name, index) => [name, { address: address(30 + index), runtimeHash: hash }]))
  const authority = {
    access: { address: address(50), runtimeHash: hash },
    registry: { address: address(51), runtimeHash: hash },
    planner: { address: address(52), runtimeHash: hash },
  }
  const parse = (value: object) => parseV3DeploymentRegistry(JSON.stringify([value, current]), defaultDeployment)
  expect(() => parse({ ...team, libraries })).toThrow('authority registry')
  expect(() => parse({ ...team, libraries, authority: { ...authority, planner: authority.access } }))
    .toThrow('Duplicate V3.12')
  expect(parse({ ...team, libraries, authority })[0].authority).toEqual(authority)
})
