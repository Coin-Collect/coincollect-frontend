import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import styled from 'styled-components'
import { formatUnits, getAddress, isAddress, isAddressEqual, keccak256, maxUint256, parseEventLogs, zeroAddress, zeroHash, type Address } from 'viem'
import { useV3Action, useV3Query } from './hooks'
import { operatorAccessAbi, operatorCall, readOperatorSpending, type OperatorBudget } from './operatorAccess'
import type { V3Client, V3Deployment } from './runtime'
import { parseV3Amount, type V3StudioSnapshot } from './studio'
import { describeV3Error, type readV3Receipt } from './transactions'
import { V3Actions, V3Button, V3Error, V3Field, V3Muted } from './styles'

const Frame = styled.div`
  display: grid;
  gap: 18px;
  max-width: 1050px;
  margin: 0 auto;
`
const Panel = styled.section`
  display: grid;
  gap: 12px;
  min-width: 0;
  padding: clamp(16px, 2.5vw, 24px);
  border: 1px solid ${({ theme }) => theme.colors.cardBorder};
  border-radius: 18px;
  background: ${({ theme }) => theme.colors.backgroundAlt};
  h2 { margin: 0; font-size: 1.25rem; font-weight: 750; }
  code { overflow-wrap: anywhere; }
  p { margin: 0; }
`
const TeamHeading = styled(V3Actions)`
  justify-content: space-between;
  align-items: center;
  margin: 0;
`
const OwnerPanel = styled(Panel)`
  border-inline-start: 4px solid ${({ theme }) => theme.colors.primary};
  background: linear-gradient(115deg, ${({ theme }) => theme.colors.backgroundAlt}, ${({ theme }) => theme.colors.background});
`
const OwnerHeading = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  > div { flex: 1 1 260px; min-width: 0; }
`
const Filters = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: end;
  gap: 12px;
  label { flex: 1 1 220px; }
  > div { display: flex; flex-wrap: wrap; gap: 6px; }
  @media (max-width: 620px) {
    > div { width: 100%; }
    > div > button { flex: 1 0 auto; padding-inline: 6px; font-size: .76rem; }
  }
`
const SmallButton = styled(V3Button)`
  padding: 8px 13px;
  min-height: 44px;
  border-radius: 10px;
  font-size: .85rem;
`
const FilterButton = styled(SmallButton)`
  &[aria-pressed='false'] { border-color: ${({ theme }) => theme.colors.cardBorder}; }
`
const Status = styled.span<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  width: fit-content;
  gap: 6px;
  padding: 4px 9px;
  border-radius: 999px;
  background: ${({ theme }) => theme.colors.background};
  color: ${({ theme, $active }) => $active ? theme.colors.text : theme.colors.textSubtle};
  border: 1px solid ${({ theme, $active }) => $active ? theme.colors.success : theme.colors.cardBorder};
  font-size: .76rem;
  font-weight: 700;
  &::before {
    content: '';
    width: 7px;
    height: 7px;
    background: ${({ theme, $active }) => $active ? theme.colors.success : theme.colors.textSubtle};
    border-radius: 50%;
  }
`
const Settings = styled(Panel)`
  details + details { border-top: 1px solid ${({ theme }) => theme.colors.cardBorder}; padding-top: 12px; }
  summary { width: fit-content; min-height: 44px; align-content: center; cursor: pointer; font-weight: 700; }
  details[open] > p { margin-bottom: 10px; }
`
const OwnerIdentity = styled.div`
  display: grid;
  gap: 6px;
  strong { font-size: 1rem; }
  code { color: ${({ theme }) => theme.colors.textSubtle}; font-size: .88rem; }
`
const Member = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px 16px;
  padding: 12px 0;
  border-bottom: 1px solid ${({ theme }) => theme.colors.cardBorder};
  &:last-child { border-bottom: 0; }
  > div { min-width: 0; }
  code { display: block; margin: 5px 0 2px; overflow-wrap: anywhere; font-size: .85rem; }
  @media (max-width: 620px) { grid-template-columns: minmax(0, 1fr); }
`
const RowActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`
const RosterFeedback = styled.div`
  &:empty { position: absolute; }
`
const Sheet = styled.dialog`
  width: min(540px, calc(100vw - 32px));
  max-height: min(87dvh, 760px);
  margin: auto;
  padding: 24px;
  border: 1px solid ${({ theme }) => theme.colors.cardBorder};
  border-radius: 22px;
  background: ${({ theme }) => theme.card.background};
  color: ${({ theme }) => theme.colors.text};
  overflow: auto;
  overscroll-behavior: contain;
  &::backdrop { overflow: hidden; overscroll-behavior: contain; background: rgb(13 8 24 / .58); }
  form { display: grid; gap: 16px; }
  h1 { font-size: 1.45rem; margin: 0 0 14px; }
  fieldset { border: 0; padding: 0; display: grid; gap: 10px; }
  legend { font-weight: 700; margin-bottom: 8px; }
  label { cursor: pointer; }
  input[type='radio'] { margin-right: 8px; accent-color: ${({ theme }) => theme.colors.primary}; }
  details { padding: 8px 0; }
  details[open] summary { margin-bottom: 12px; }
  summary { cursor: pointer; font-weight: 700; }
  @media (max-width: 600px) {
    margin: auto 0 0;
    width: 100%;
    max-width: none;
    border-radius: 22px 22px 0 0;
    padding: 20px 16px max(20px, env(safe-area-inset-bottom));
  }
`
const BudgetLine = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
  gap: 8px;
  align-items: end;
`
const Brief = styled.div`
  border-inline-start: 3px solid ${({ theme }) => theme.colors.primary};
  padding: 3px 0 3px 12px;
  overflow-wrap: anywhere;
  dl { display: grid; gap: 8px; margin: 0; }
  dt { font-weight: 700; }
  dd { margin: 0; }
`

type Editor = { account?: Address; revision?: bigint; priorMode?: number; step: 'setup' | 'review' | 'revoke'; mode: 1 | 2; expires: string; budgets: string[] }
type Receipt = Awaited<ReturnType<typeof readV3Receipt>>
type VerifyAccess = (receipt: Receipt) => Promise<boolean>
const blank: Editor = { step: 'setup', mode: 1, expires: '', budgets: [] }
const operatorFilters = ['All', 'Active', 'Inactive', 'Archived'] as const
const operatorPageSize = 20

function readArchive(key: string): Record<string, string> {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? '{}')
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) return saved
  } catch {
    // The roster stays available when browser storage is disabled.
  }
  return {}
}

function expirationText(expiresAt: bigint) {
  if (!expiresAt) return 'No expiration'
  return new Date(Number(expiresAt) * 1000).toLocaleString()
}

function localExpiration(expiresAt: bigint) {
  if (!expiresAt) return ''
  const expiry = new Date(Number(expiresAt) * 1000)
  return new Date(expiry.getTime() - expiry.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export default function V3TeamAccess({ client, deployment, account, studio, getWallet, rightNetwork, refresh }: {
  client: V3Client
  deployment: V3Deployment
  account: Address
  studio: V3StudioSnapshot
  getWallet: Parameters<typeof useV3Action>[2]
  rightNetwork: boolean
  refresh: () => void
}) {
  const access = deployment.authority?.access.address
  const owner = isAddressEqual(account, studio.admin)
  const action = useV3Action(client, deployment, getWallet, account)
  const [page, setPage] = useState(0)
  const [filter, setFilter] = useState<typeof operatorFilters[number]>('All')
  const [search, setSearch] = useState('')
  const [archive, setArchive] = useState<{ key: string; entries: Record<string, string> }>()
  const [rosterFeedback, setRosterFeedback] = useState('')
  const [editor, setEditor] = useState<Editor>(blank)
  const [address, setAddress] = useState('')
  const [budgets, setBudgets] = useState<{ token: string; amount: string }[]>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [nominee, setNominee] = useState('')
  const [collection, setCollection] = useState('')
  const [reading, setReading] = useState(false)
  const sheet = useRef<HTMLDialogElement>(null)
  const pendingVerification = useRef<VerifyAccess>()
  const confirmedReceipt = useRef<Receipt>()
  const [verifying, setVerifying] = useState(false)
  const [needsVerification, setNeedsVerification] = useState(false)
  const title = useId()
  const archiveKey = `coincollect:team-archive:${deployment.chainId}:${access?.toLowerCase()}:${studio.admin.toLowerCase()}`
  useEffect(() => {
    setArchive(owner ? { key: archiveKey, entries: readArchive(archiveKey) } : undefined)
    setRosterFeedback('')
  }, [archiveKey, owner])

  const locked = !rightNetwork || action.busy || action.unconfirmed || reading || verifying || needsVerification
  const load = useCallback(async () => {
    if (!access) return undefined
    const block = await client.getBlock({ blockTag: 'latest' })
    const contract = { address: access, abi: operatorAccessAbi, blockNumber: block.number }
    const pendingOwner = await client.readContract({ ...contract, functionName: 'pendingOwner' })
    const operators: { account: Address; revision: bigint; expiresAt: bigint; mode: number }[] = []
    if (owner) {
      const [epoch, [firstPage, total]] = await Promise.all([
        client.readContract({ ...contract, functionName: 'epoch' }),
        client.readContract({ ...contract, functionName: 'operatorPage', args: [0n] }),
      ])
      for (let offset = 0n; offset < total; offset += BigInt(operatorPageSize)) {
        const accounts = offset === 0n ? firstPage : (await client.readContract({
          ...contract, functionName: 'operatorPage', args: [offset],
        }))[0]
        const policies = await Promise.all(accounts.map(async (operator) => {
          const [operatorEpoch, revision, expiresAt, mode] = await client.readContract({
            ...contract, functionName: 'operatorPolicy', args: [operator],
          })
          return { account: operator, revision, expiresAt, mode: epoch === operatorEpoch ? mode : 0 }
        }))
        operators.push(...policies.filter((operator) => !isAddressEqual(operator.account, studio.admin)))
      }
    }
    return { operators, pendingOwner, timestamp: block.timestamp }
  }, [access, client, owner, studio.admin])
  const team = useV3Query(access ? `${access}:team:${studio.admin}:${owner}` : '', load, 15_000)
  const activityAccount = owner ? editor.account : account
  const loadActivity = useCallback(async () => {
    if (!access || !activityAccount) return []
    const toBlock = await client.getBlockNumber()
    const fromBlock = toBlock > 2_000n ? toBlock - 2_000n : 0n
    const events = await client.getContractEvents({
      address: access, abi: operatorAccessAbi, eventName: 'TreasuryCommitted',
      args: { operator: activityAccount }, fromBlock, toBlock, strict: true,
    })
    return events.slice(-5).reverse()
  }, [access, client, activityAccount])
  const activity = useV3Query(activityAccount ? `${access}:${activityAccount}:activity` : '', loadActivity, 15_000)
  const loadOwnPolicy = useCallback(async () => {
    if (!access || owner) return undefined
    const block = await client.getBlock()
    const contract = { address: access, abi: operatorAccessAbi, blockNumber: block.number }
    const [[policyEpoch, revision, expiresAt, mode], epoch, active] = await Promise.all([
      client.readContract({ ...contract, functionName: 'operatorPolicy', args: [account] }),
      client.readContract({ ...contract, functionName: 'epoch' }),
      client.readContract({ ...contract, functionName: 'canOperate', args: [account] }),
    ])
    if (!revision) return undefined
    const spending = await Promise.all(studio.supported.map(async (asset) => ({
      asset, ...await readOperatorSpending(client, deployment, account, asset.address, block.number),
    })))
    return { active, mode, expiresAt, revoked: policyEpoch !== epoch || mode === 0, spending }
  }, [access, account, client, deployment, owner, studio.supported])
  const own = useV3Query(access && !owner ? `${access}:${account}:own-policy` : '', loadOwnPolicy, 10_000)

  if (!access) return null
  const eligible = studio.supported.filter(({ decimals }) => decimals !== null)
  const roster = (team.data?.operators ?? []).map((operator) => {
    const expired = Boolean(operator.expiresAt && operator.expiresAt <= (team.data?.timestamp ?? 0n))
    const active = operator.mode !== 0 && !expired
    const archived = !active && archive?.key === archiveKey &&
      archive.entries[operator.account.toLowerCase()] === String(operator.revision)
    return { ...operator, active, archived, status: active ? 'Active' : operator.mode && expired ? 'Expired' : 'Inactive' }
  }).sort((a, b) => Number(b.active) - Number(a.active))
  const countByFilter = {
    All: roster.filter((operator) => !operator.archived).length,
    Active: roster.filter((operator) => operator.active).length,
    Inactive: roster.filter((operator) => !operator.active && !operator.archived).length,
    Archived: roster.filter((operator) => operator.archived).length,
  }
  const searchTerm = search.trim().toLowerCase()
  const matching = roster.filter((operator) => {
    if (!operator.account.toLowerCase().includes(searchTerm)) return false
    if (filter === 'Archived') return operator.archived
    if (operator.archived) return false
    return filter === 'All' || operator.active === (filter === 'Active')
  })
  const currentPage = Math.min(page, Math.max(0, Math.ceil(matching.length / operatorPageSize) - 1))
  const updateArchive = (operator: typeof roster[number]) => {
    if (!owner || operator.active) return
    const entries = readArchive(archiveKey)
    if (operator.archived) delete entries[operator.account.toLowerCase()]
    else entries[operator.account.toLowerCase()] = String(operator.revision)
    try {
      window.localStorage.setItem(archiveKey, JSON.stringify(entries))
      setArchive({ key: archiveKey, entries })
      setRosterFeedback(operator.archived ? 'Wallet restored to Inactive.' : 'Wallet moved to Archived.')
    } catch {
      setRosterFeedback('Browser storage is unavailable. The list was kept as is.')
    }
  }
  const copyWallet = async (wallet: Address) => {
    try {
      await navigator.clipboard.writeText(wallet)
      setRosterFeedback('Wallet address copied.')
    } catch {
      setRosterFeedback('Could not copy the wallet address. You can select and copy it.')
    }
  }
  const finishVerification = () => {
    pendingVerification.current = undefined
    confirmedReceipt.current = undefined
    setNeedsVerification(false)
    team.refresh()
    refresh()
    sheet.current?.close()
  }
  const confirmAccessChange = async (receipt: Receipt) => {
    confirmedReceipt.current = receipt
    setVerifying(true)
    try {
      if (pendingVerification.current && !(await pendingVerification.current(receipt))) {
        throw new Error('Access changed again after confirmation. Review the current on-chain policy.')
      }
      finishVerification()
      setMessage('Access change verified on-chain.')
    } catch (failure) {
      setNeedsVerification(true)
      setError(describeV3Error(failure))
    } finally {
      setVerifying(false)
    }
  }
  const run = async (mutation: Parameters<typeof operatorCall>[1], verify?: VerifyAccess) => {
    setError('')
    setMessage('')
    pendingVerification.current = verify
    const receipt = await action.run(operatorCall(deployment, mutation))
    if (receipt) await confirmAccessChange(receipt)
  }
  const recheck = async () => {
    setError('')
    const receipt = confirmedReceipt.current ?? await action.recheck()
    if (receipt) await confirmAccessChange(receipt)
  }
  const progress = (
    <>
      {(message || verifying || action.message) && <V3Muted role="status">
        {message || (verifying ? 'Verifying access on-chain…' : needsVerification ? 'Transaction mined. Access still needs verification.' : action.message)}
      </V3Muted>}
      {(action.unconfirmed || needsVerification) && (
        <V3Actions>
          <V3Button type="button" $secondary disabled={action.busy || verifying} onClick={() => void recheck()}>
            Check confirmation
          </V3Button>
          {needsVerification && <V3Button type="button" $secondary disabled={verifying} onClick={finishVerification}>Close and refresh</V3Button>}
        </V3Actions>
      )}
      {action.error && <V3Error role="alert">{action.error}</V3Error>}
    </>
  )
  const verifyOwner = async (functionName: 'owner' | 'pendingOwner', expected: Address) =>
    isAddressEqual(await client.readContract({ address: access, abi: operatorAccessAbi, functionName }), expected)
  const setCollectionApproval = (target: Address, runtimeHash: `0x${string}`) => run({
    functionName: 'setCollectionApproval', args: [target, runtimeHash],
  }, async () => (await client.readContract({
    address: access, abi: operatorAccessAbi, functionName: 'collectionRuntimeHash', args: [target],
  })) === runtimeHash)
  const nominate = (target: Address) => run({
    functionName: 'nominateOwner', args: [target],
  }, () => verifyOwner('pendingOwner', target))
  const open = async (operator?: NonNullable<typeof team.data>['operators'][number]) => {
    if (!owner || locked) return
    setError('')
    setReading(true)
    try {
      const saved = operator?.mode === 1 ? await Promise.all(eligible.map(async (asset) => ({
        asset, ...(await readOperatorSpending(client, deployment, operator.account, asset.address)),
      }))) : []
      setEditor({
        ...blank,
        account: operator?.account,
        revision: operator?.revision,
        priorMode: operator?.mode,
        mode: operator?.mode === 2 ? 2 : 1,
        expires: operator?.expiresAt && operator.expiresAt > (team.data?.timestamp ?? 0n)
          ? localExpiration(operator.expiresAt) : '',
        budgets: saved.filter(({ ceiling }) => ceiling > 0n)
          .map(({ asset, used, remaining }) => `${asset.symbol} · ${formatUnits(used, asset.decimals!)} used · ${formatUnits(remaining, asset.decimals!)} remaining`),
      })
      setAddress(operator?.account ?? '')
      setBudgets(saved.filter(({ ceiling }) => ceiling > 0n)
        .map(({ asset, ceiling }) => ({ token: asset.address, amount: formatUnits(ceiling, asset.decimals!) })))
      sheet.current?.showModal()
      setSheetOpen(Boolean(sheet.current?.open))
    } catch (failure) {
      setError(describeV3Error(failure))
    } finally {
      setReading(false)
    }
  }
  const parse = () => {
    if (!isAddress(address.trim())) throw new Error('Enter a valid wallet address.')
    const operator = getAddress(address.trim())
    if (isAddressEqual(operator, zeroAddress) || isAddressEqual(operator, studio.admin)) {
      throw new Error('Enter a separate wallet for this operator.')
    }
    const expiresAt = editor.expires ? BigInt(Math.floor(Date.parse(editor.expires) / 1000)) : 0n
    if (expiresAt && expiresAt <= BigInt(Math.floor(Date.now() / 1000))) throw new Error('Choose a future expiration.')
    const selected: OperatorBudget[] = editor.mode === 2 ? [] : budgets.map(({ token, amount }) => {
      const asset = eligible.find((item) => item.address === token)
      if (!asset || asset.decimals === null) throw new Error('Select an approved token for each allowance.')
      return { token: asset.address, ceiling: parseV3Amount(amount, asset.decimals, `${asset.symbol} allowance`) }
    })
    if (new Set(selected.map(({ token }) => token)).size !== selected.length) {
      throw new Error('Set one allowance per token.')
    }
    return { operator, expiresAt, selected }
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!owner || locked) return
    setError('')
    try {
      if (editor.step === 'revoke' && editor.account) {
        const operator = editor.account
        await run({ functionName: 'revokeOperator', args: [operator] }, async () => !(await client.readContract({
          address: access, abi: operatorAccessAbi, functionName: 'canOperate', args: [operator],
        })))
        return
      }
      const { operator, expiresAt, selected } = parse()
      const [policyBefore, activeBefore] = await Promise.all([
        client.readContract({ address: access, abi: operatorAccessAbi, functionName: 'operatorPolicy', args: [operator] }),
        client.readContract({ address: access, abi: operatorAccessAbi, functionName: 'canOperate', args: [operator] }),
      ])
      if (editor.step === 'setup') {
        if (!editor.account && activeBefore) throw new Error('This wallet already has access. Open its row to edit the policy.')
        if (editor.account && (policyBefore[1] !== editor.revision || (editor.priorMode && policyBefore[3] !== editor.priorMode))) {
          throw new Error('This policy changed. Reopen the editor.')
        }
        setEditor({ ...editor, step: 'review', revision: policyBefore[1], priorMode: policyBefore[3] })
        return
      }
      if (policyBefore[1] !== editor.revision || policyBefore[3] !== editor.priorMode) {
        throw new Error('This policy changed. Reopen the editor.')
      }
      const expected = new Map(selected.map(({ token, ceiling }) => [token, ceiling]))
      await run({ functionName: 'setOperator', args: [operator, editor.mode, expiresAt, selected] }, async (receipt) => {
        const logs = receipt.logs.filter((log) => isAddressEqual(log.address, access))
        const [authorization] = parseEventLogs({ abi: operatorAccessAbi, eventName: 'OperatorAuthorized', logs })
        const limits = parseEventLogs({ abi: operatorAccessAbi, eventName: 'AllowanceSet', logs })
        const revision = policyBefore[1] + 1n
        if (!authorization || !isAddressEqual(authorization.args.operator, operator) ||
          authorization.args.revision !== revision || authorization.args.mode !== editor.mode ||
          authorization.args.expiresAt !== expiresAt || limits.length !== expected.size ||
          limits.some(({ args }) => !isAddressEqual(args.operator, operator) || args.revision !== revision ||
            args.ceiling !== expected.get(getAddress(args.token)))) return false

        const blockNumber = await client.getBlockNumber({ cacheTime: 0 })
        const contract = { address: access, abi: operatorAccessAbi, blockNumber }
        const [policy, active, ...spending] = await Promise.all([
          client.readContract({ ...contract, functionName: 'operatorPolicy', args: [operator] }),
          client.readContract({ ...contract, functionName: 'canOperate', args: [operator] }),
          ...studio.supported.map(async ({ address: token }) => ({
            token, ...await readOperatorSpending(client, deployment, operator, token, blockNumber),
          })),
        ])
        return active && policy[1] === revision && policy[2] === expiresAt && policy[3] === editor.mode &&
          spending.every(({ token, ceiling, used, remaining }) => {
            const limit = editor.mode === 2 ? maxUint256 : expected.get(token) ?? 0n
            return ceiling === limit && remaining === (editor.mode === 2 ? maxUint256 : used < limit ? limit - used : 0n)
          })
      })
    } catch (failure) {
      setError(describeV3Error(failure))
    }
  }

  return (
    <Frame aria-label="Team and access">
      <OwnerPanel aria-label="Deployment owner">
        <OwnerHeading>
          <OwnerIdentity>
            <h2>Owner</h2>
            <code>{studio.admin}</code>
            {owner && <V3Muted>Connected wallet</V3Muted>}
          </OwnerIdentity>
          <SmallButton type="button" $secondary onClick={() => void copyWallet(studio.admin)}>Copy address</SmallButton>
        </OwnerHeading>
        {team.data?.pendingOwner && !isAddressEqual(team.data.pendingOwner, zeroAddress) && (
          <V3Muted>Pending owner · <code>{team.data.pendingOwner}</code></V3Muted>
        )}
        {team.data?.pendingOwner && isAddressEqual(team.data.pendingOwner, account) && (
          <V3Button type="button" disabled={locked} onClick={() => run({ functionName: 'acceptOwnership', args: [] }, () => verifyOwner('owner', account))}>
            Accept ownership
          </V3Button>
        )}
      </OwnerPanel>
      <RosterFeedback role="status">{rosterFeedback && <V3Muted>{rosterFeedback}</V3Muted>}</RosterFeedback>
      {!owner && own.data && (
        <Panel aria-label="Your operator access">
          <OwnerIdentity><strong>{own.data.active ? 'Operator · Active' : own.data.revoked ? 'Operator · Inactive' : 'Operator · Expired'}</strong><code>{account}</code></OwnerIdentity>
          <V3Muted>{own.data.mode === 2 ? 'Unlimited budget' : own.data.mode === 1 ? 'Limited budget' : 'Access revoked'} · {expirationText(own.data.expiresAt)}</V3Muted>
          {own.data.spending.filter(({ ceiling, used }) => used > 0n || (ceiling > 0n && ceiling !== maxUint256)).map(({ asset, ceiling, used, remaining }) => {
            const display = (value: bigint) => asset.decimals === null ? value.toString() : formatUnits(value, asset.decimals)
            return <Member key={asset.address}><div><strong>{asset.symbol}</strong><V3Muted>
              {display(used)} used · {remaining === maxUint256 ? 'Unlimited' : `${display(remaining)} remaining`}
              {ceiling !== maxUint256 && ` · ${display(ceiling)} limit`}
            </V3Muted></div></Member>
          })}
          {!!activity.data?.length && <><h2>Recent Treasury activity</h2>{activity.data.map((log) => {
            const token = eligible.find(({ address: tokenAddress }) => isAddressEqual(tokenAddress, log.args.token))
            return <V3Muted key={`${log.transactionHash}:${log.logIndex}`}>
              {token?.decimals != null ? formatUnits(log.args.amount, token.decimals) : log.args.amount.toString()} {token?.symbol ?? 'base units'} committed · block {log.blockNumber.toString()}
            </V3Muted>
          })}</>}
          {activity.error && <V3Muted role="status">Recent Treasury activity is temporarily unavailable.</V3Muted>}
        </Panel>
      )}
      {!owner && own.error && <V3Error role="alert">{own.error}</V3Error>}
      {owner && (
        <>
          <Panel>
            <TeamHeading>
              <h2>Operators</h2>
              <V3Button type="button" disabled={locked} onClick={() => void open()}>Add operator</V3Button>
            </TeamHeading>
            <Filters>
              <V3Field>
                Search wallets
                <input type="search" name="operator-search" value={search} placeholder="Wallet address" onChange={(event) => {
                  setSearch(event.target.value)
                  setPage(0)
                }} />
              </V3Field>
              <div role="group" aria-label="Filter operators">
                {operatorFilters.map((value) => (
                  <FilterButton key={value} type="button" $secondary={filter !== value} aria-pressed={filter === value}
                    onClick={() => {
                      setFilter(value)
                      setPage(0)
                      setRosterFeedback('')
                    }}>
                    {value}{team.data && ` ${countByFilter[value]}`}
                  </FilterButton>
                ))}
              </div>
            </Filters>
            {filter === 'Archived' && <V3Muted>Archived wallets are hidden in this browser. You can restore them at any time.</V3Muted>}
            {team.loading && !team.data && <V3Muted role="status">Reading current access…</V3Muted>}
            {team.error && <V3Error role="alert">{team.error}</V3Error>}
            {team.data && !matching.length && <V3Muted>{searchTerm ? 'No matching wallets.' :
              filter === 'Archived' ? 'No archived wallets.' : filter === 'All' ? 'No operators to display.' : `No ${filter.toLowerCase()} operators.`}</V3Muted>}
            {matching.length > 0 && (
              <div role="list" aria-label="Operator wallets">
                {matching.slice(currentPage * operatorPageSize, (currentPage + 1) * operatorPageSize).map((operator) => (
                  <Member key={operator.account} role="listitem">
                    <div>
                      <Status $active={operator.active}>{operator.status}</Status>
                      <code>{operator.account}</code>
                      {operator.active && <V3Muted>
                        {operator.mode === 2 ? 'Unlimited budget' : 'Limited budget'} · {expirationText(operator.expiresAt)}
                      </V3Muted>}
                    </div>
                    <RowActions>
                      {!operator.archived && <SmallButton type="button" $secondary disabled={locked}
                        onClick={() => void open(operator)}>Manage</SmallButton>}
                      {!operator.active && <SmallButton type="button" $secondary disabled={archive?.key !== archiveKey}
                        onClick={() => updateArchive(operator)}>{operator.archived ? 'Restore' : 'Archive'}</SmallButton>}
                    </RowActions>
                  </Member>
                ))}
              </div>
            )}
            {matching.length > operatorPageSize && (
              <V3Actions>
                <SmallButton type="button" $secondary disabled={currentPage === 0}
                  onClick={() => setPage(currentPage - 1)}>Previous</SmallButton>
                <V3Muted>Page {currentPage + 1} of {Math.ceil(matching.length / operatorPageSize)}</V3Muted>
                <SmallButton type="button" $secondary disabled={(currentPage + 1) * operatorPageSize >= matching.length}
                  onClick={() => setPage(currentPage + 1)}>Next</SmallButton>
              </V3Actions>
            )}
          </Panel>
          <Settings aria-label="Deployment security">
            <details>
              <summary>Collection security</summary>
              <V3Field>Reviewed ERC-721 collection<input value={collection} onChange={(event) => setCollection(event.target.value)} /></V3Field>
              <V3Actions>
                <V3Button type="button" $secondary disabled={locked || !isAddress(collection)} onClick={async () => {
                  try {
                    const target = getAddress(collection)
                    const code = await client.getCode({ address: target })
                    if (!code) throw new Error('This address has no deployed code.')
                    await setCollectionApproval(target, keccak256(code))
                  } catch (failure) {
                    setError(describeV3Error(failure))
                  }
                }}>Approve runtime</V3Button>
                <V3Button type="button" $secondary disabled={locked || !isAddress(collection)}
                  onClick={() => setCollectionApproval(getAddress(collection), zeroHash)}>
                  Remove approval
                </V3Button>
              </V3Actions>
            </details>
            <details>
              <summary>Transfer ownership</summary>
              <V3Muted>All current Operator permissions end when the new Owner accepts.</V3Muted>
              <V3Field>Incoming owner<input value={nominee} onChange={(event) => setNominee(event.target.value)} /></V3Field>
              <V3Actions>
                <V3Button type="button" $secondary disabled={locked || !isAddress(nominee)}
                  onClick={() => nominate(getAddress(nominee))}>Nominate owner</V3Button>
                {team.data?.pendingOwner && !isAddressEqual(team.data.pendingOwner, zeroAddress) && (
                  <V3Button type="button" $secondary disabled={locked}
                    onClick={() => nominate(zeroAddress)}>Cancel nomination</V3Button>
                )}
              </V3Actions>
            </details>
          </Settings>
        </>
      )}
      {!sheetOpen && progress}
      {!sheetOpen && error && <V3Error role="alert">{error}</V3Error>}
      <Sheet ref={sheet} aria-labelledby={title} onClose={() => setSheetOpen(false)} onCancel={(event) => { if (locked) event.preventDefault() }}>
        <h1 id={title}>{editor.step === 'revoke' ? 'Revoke operator access' : editor.account ? 'Manage operator' : 'Add operator'}</h1>
        <form onSubmit={submit}>
          {editor.step === 'setup' ? (
            <>
              <V3Field>Wallet address<input required name="operator-address" value={address}
                disabled={Boolean(editor.account) || locked} autoComplete="off" spellCheck={false}
                onChange={(event) => setAddress(event.target.value)} /></V3Field>
              <Brief><strong>Full operational access</strong><V3Muted>Create pools, allocate rewards and run Treasury swaps. The Owner controls withdrawals and security settings.</V3Muted></Brief>
              <fieldset disabled={locked}>
                <legend>Spending</legend>
                <label><input type="radio" checked={editor.mode === 1} onChange={() => setEditor({ ...editor, mode: 1 })} />Limited budget</label>
                <label><input type="radio" checked={editor.mode === 2} onChange={() => setEditor({ ...editor, mode: 2 })} />Unlimited budget</label>
              </fieldset>
              {editor.mode === 2 ? <V3Muted>An unlimited operator can commit available Treasury assets to reward pools and swaps. Grant this access only to a wallet you trust to spend those assets.</V3Muted> : (
                <>
                  {budgets.map((budget, index) => (
                    <BudgetLine key={index}>
                      <V3Field>Token<select name="operator-token" required value={budget.token} disabled={locked} onChange={(event) =>
                        setBudgets(budgets.map((row, i) => i === index ? { ...row, token: event.target.value } : row))}>
                        <option value="">Select token</option>
                        {eligible.filter((asset) => asset.address === budget.token || !budgets.some((row) => row.token === asset.address))
                          .map((asset) => <option key={asset.address} value={asset.address}>{asset.symbol}</option>)}
                      </select></V3Field>
                      <V3Field>Cumulative limit<input name="operator-allowance" inputMode="decimal" required value={budget.amount}
                        disabled={locked} onChange={(event) =>
                          setBudgets(budgets.map((row, i) => i === index ? { ...row, amount: event.target.value } : row))} /></V3Field>
                      <V3Button type="button" $secondary aria-label="Remove allowance" disabled={locked}
                        onClick={() => setBudgets(budgets.filter((_, i) => index !== i))}>Remove</V3Button>
                    </BudgetLine>
                  ))}
                  <V3Button type="button" $secondary disabled={locked || budgets.length >= eligible.length}
                    onClick={() => setBudgets([...budgets, { token: '', amount: '' }])}>Add token allowance</V3Button>
                </>
              )}
              <details><summary>Expiration</summary><V3Field>Expires at<input type="datetime-local" value={editor.expires}
                disabled={locked} onChange={(event) => setEditor({ ...editor, expires: event.target.value })} /></V3Field></details>
              {editor.budgets.map((line) => <V3Muted key={line}>{line}</V3Muted>)}
              {activity.data?.map((log) => {
                const token = eligible.find(({ address: tokenAddress }) => isAddressEqual(tokenAddress, log.args.token))
                return <V3Muted key={`${log.transactionHash}:${log.logIndex}`}>
                  {token?.decimals != null ? formatUnits(log.args.amount, token.decimals) : log.args.amount.toString()} {token?.symbol ?? 'base units'} committed · block {log.blockNumber.toString()}
                </V3Muted>
              })}
            </>
          ) : editor.step === 'review' ? (
            <Brief><dl>
              <div><dt>Wallet</dt><dd><code>{address}</code></dd></div>
              <div><dt>Access</dt><dd>Full operational access · {editor.mode === 2 ? 'Unlimited budget' : 'Limited budget'}</dd></div>
              {editor.mode === 1 && budgets.map((row) => (
                <div key={row.token}><dt>{eligible.find(({ address: token }) => token === row.token)?.symbol ?? row.token}</dt><dd>{row.amount} cumulative limit</dd></div>
              ))}
              <div><dt>Expiration</dt><dd>{editor.expires ? new Date(editor.expires).toLocaleString() : 'No expiration'}</dd></div>
              <div><dt>Network and deployment</dt><dd>Chain {deployment.chainId} · {deployment.id}<br /><code>{deployment.address}</code></dd></div>
            </dl></Brief>
          ) : <V3Muted>Revoke access for {editor.account}. Existing pools, budgets and participant rewards stay available.</V3Muted>}
          {progress}
          {error && <V3Error role="alert">{error}</V3Error>}
          <V3Actions>
            <V3Button type="button" $secondary disabled={locked} onClick={() => editor.step === 'setup'
              ? sheet.current?.close() : setEditor({ ...editor, step: 'setup' })}>{editor.step === 'setup' ? 'Cancel' : 'Back'}</V3Button>
            {editor.account && editor.priorMode && editor.step === 'setup' ? (
              <V3Button type="button" $secondary disabled={locked}
                onClick={() => setEditor({ ...editor, step: 'revoke' })}>Revoke access</V3Button>
            ) : null}
            <V3Button type="submit" disabled={locked}>
              {editor.step === 'review' ? editor.account ? 'Save policy' : 'Authorize operator' : editor.step === 'revoke' ? 'Confirm revocation' : 'Review access'}
            </V3Button>
          </V3Actions>
        </form>
      </Sheet>
    </Frame>
  )
}
