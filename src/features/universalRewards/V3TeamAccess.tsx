import { useCallback, useId, useRef, useState, type FormEvent } from 'react'
import styled from 'styled-components'
import { formatUnits, getAddress, isAddress, isAddressEqual, keccak256, zeroAddress, zeroHash, type Address } from 'viem'
import { useV3Action, useV3Query } from './hooks'
import { operatorAccessAbi, operatorCall, readOperatorSpending, type OperatorBudget } from './operatorAccess'
import type { V3Client, V3Deployment } from './runtime'
import { parseV3Amount, type V3StudioSnapshot } from './studio'
import { describeV3Error } from './transactions'
import { V3Actions, V3Button, V3Error, V3Field, V3Muted } from './styles'

const Frame = styled.div`
  display: grid;
  gap: 16px;
  max-width: 960px;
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
  padding-bottom: 8px;
`
const OwnerIdentity = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px 18px;
  strong { font-size: 1rem; }
  code { color: ${({ theme }) => theme.colors.textSubtle}; font-size: .88rem; }
`
const Member = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 10px 16px;
  padding: 12px 0;
  > div { flex: 1 1 215px; min-width: 0; }
  > button { justify-self: end; min-height: 40px; }
  border-bottom: 1px solid ${({ theme }) => theme.colors.cardBorder};
  &:last-child { border-bottom: 0; }
  code { overflow-wrap: anywhere; font-size: .82rem; }
  strong { display: block; margin-bottom: 3px; }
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
  &::backdrop { overscroll-behavior: contain; background: rgb(13 8 24 / .58); }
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

type Editor = { account?: Address; step: 'setup' | 'review' | 'revoke'; mode: 1 | 2; expires: string; budgets: string[] }
const blank: Editor = { step: 'setup', mode: 1, expires: '', budgets: [] }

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
  const [offset, setOffset] = useState(0n)
  const [editor, setEditor] = useState<Editor>(blank)
  const [address, setAddress] = useState('')
  const [budgets, setBudgets] = useState<{ token: string; amount: string }[]>([])
  const [error, setError] = useState('')
  const [nominee, setNominee] = useState('')
  const [collection, setCollection] = useState('')
  const [reading, setReading] = useState(false)
  const sheet = useRef<HTMLDialogElement>(null)
  const pendingVerification = useRef<() => Promise<boolean>>()
  const title = useId()
  const locked = !rightNetwork || action.busy || action.unconfirmed || reading
  const load = useCallback(async () => {
    if (!access) return undefined
    const block = await client.getBlock({ blockTag: 'latest' })
    const contract = { address: access, abi: operatorAccessAbi, blockNumber: block.number }
    const [[accounts, total], epoch, pendingOwner] = await Promise.all([
      client.readContract({ ...contract, functionName: 'operatorPage', args: [offset] }),
      client.readContract({ ...contract, functionName: 'epoch' }),
      client.readContract({ ...contract, functionName: 'pendingOwner' }),
    ])
    const operators = await Promise.all(accounts.map(async (operator) => {
      const [operatorEpoch, revision, expiresAt, mode] = await client.readContract({
        ...contract, functionName: 'operatorPolicy', args: [operator],
      })
      return { account: operator, revision, expiresAt, mode: epoch === operatorEpoch ? mode : 0 }
    }))
    return { operators, total, pendingOwner, timestamp: block.timestamp }
  }, [access, client, offset])
  const team = useV3Query(access ? `${access}:team:${offset}` : '', load, 15_000)
  const loadActivity = useCallback(async () => {
    if (!access || !editor.account) return []
    const toBlock = await client.getBlockNumber()
    const fromBlock = toBlock > 2_000n ? toBlock - 2_000n : 0n
    const events = await client.getContractEvents({
      address: access, abi: operatorAccessAbi, eventName: 'TreasuryCommitted',
      args: { operator: editor.account }, fromBlock, toBlock, strict: true,
    })
    return events.slice(-5).reverse()
  }, [access, client, editor.account])
  const activity = useV3Query(editor.account ? `${access}:${editor.account}:activity` : '', loadActivity)

  if (!access) return null
  const eligible = studio.supported.filter(({ decimals }) => decimals !== null)
  const confirmAccessChange = async () => {
    if (pendingVerification.current && !(await pendingVerification.current())) {
      throw new Error('The transaction confirmed. Refresh to verify the latest access state.')
    }
    pendingVerification.current = undefined
    team.refresh()
    refresh()
    sheet.current?.close()
  }
  const run = async (mutation: Parameters<typeof operatorCall>[1], verify?: () => Promise<boolean>) => {
    setError('')
    pendingVerification.current = verify
    try {
      if (await action.run(operatorCall(deployment, mutation))) await confirmAccessChange()
    } catch (failure) {
      setError(describeV3Error(failure))
    }
  }
  const recheck = async () => {
    setError('')
    try {
      if (await action.recheck()) await confirmAccessChange()
    } catch (failure) {
      setError(describeV3Error(failure))
    }
  }
  const progress = (
    <>
      {action.message && <V3Muted role="status">{action.message}</V3Muted>}
      {action.unconfirmed && (
        <V3Button type="button" $secondary disabled={action.busy} onClick={() => void recheck()}>
          Check confirmation
        </V3Button>
      )}
      {action.error && <V3Error role="alert">{action.error}</V3Error>}
    </>
  )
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
      if (editor.step === 'setup') {
        const active = await client.readContract({
          address: access, abi: operatorAccessAbi, functionName: 'canOperate', args: [operator],
        })
        if (!editor.account && active) throw new Error('This wallet already has access. Open its row to edit the policy.')
        setEditor({ ...editor, step: 'review' })
        return
      }
      await run({ functionName: 'setOperator', args: [operator, editor.mode, expiresAt, selected] }, async () => {
        const [policy, active] = await Promise.all([
          client.readContract({ address: access, abi: operatorAccessAbi, functionName: 'operatorPolicy', args: [operator] }),
          client.readContract({ address: access, abi: operatorAccessAbi, functionName: 'canOperate', args: [operator] }),
        ])
        return active && policy[2] === expiresAt && policy[3] === editor.mode
      })
    } catch (failure) {
      setError(describeV3Error(failure))
    }
  }

  return (
    <Frame aria-label="Team and access">
      <Panel>
        <OwnerIdentity><strong>Owner</strong><code>{studio.admin}</code></OwnerIdentity>
        {team.data?.pendingOwner && !isAddressEqual(team.data.pendingOwner, zeroAddress) && (
          <V3Muted>Pending owner · <code>{team.data.pendingOwner}</code></V3Muted>
        )}
        {team.data?.pendingOwner && isAddressEqual(team.data.pendingOwner, account) && (
          <V3Button type="button" disabled={locked} onClick={() => run({ functionName: 'acceptOwnership', args: [] })}>
            Accept ownership
          </V3Button>
        )}
      </Panel>
      {owner && (
        <>
          <Panel>
            <TeamHeading>
              <h2>Operators</h2>
              <V3Button type="button" disabled={locked} onClick={() => void open()}>Add operator</V3Button>
            </TeamHeading>
            {team.loading && <V3Muted role="status">Reading current access…</V3Muted>}
            {team.error && <V3Error role="alert">{team.error}</V3Error>}
            {team.data?.operators.length === 0 && <V3Muted>Authorized wallets will appear here.</V3Muted>}
            {team.data?.operators.map((operator) => {
              const status = !operator.mode ? 'Inactive' : operator.expiresAt && operator.expiresAt <= team.data!.timestamp
                ? 'Expired' : operator.mode === 2 ? 'Active · Unlimited budget' : 'Active · Limited budget'
              return (
                <Member key={operator.account}>
                  <div><strong>{status}</strong><code>{operator.account}</code></div>
                  <V3Button type="button" $secondary disabled={locked} onClick={() => void open(operator)}>Manage</V3Button>
                </Member>
              )
            })}
            <V3Actions>
              {offset > 0n && <V3Button type="button" $secondary onClick={() => setOffset(offset - 20n)}>Previous</V3Button>}
              {team.data && offset + 20n < team.data.total && (
                <V3Button type="button" $secondary onClick={() => setOffset(offset + 20n)}>Next</V3Button>
              )}
            </V3Actions>
          </Panel>
          <Panel>
            <details>
              <summary>Collection security</summary>
              <V3Field>Reviewed ERC-721 collection<input value={collection} onChange={(event) => setCollection(event.target.value)} /></V3Field>
              <V3Actions>
                <V3Button type="button" $secondary disabled={locked || !isAddress(collection)} onClick={async () => {
                  try {
                    const target = getAddress(collection)
                    const code = await client.getCode({ address: target })
                    if (!code) throw new Error('This address has no deployed code.')
                    await run({ functionName: 'setCollectionApproval', args: [target, keccak256(code)] })
                  } catch (failure) {
                    setError(describeV3Error(failure))
                  }
                }}>Approve runtime</V3Button>
                <V3Button type="button" $secondary disabled={locked || !isAddress(collection)}
                  onClick={() => run({ functionName: 'setCollectionApproval', args: [getAddress(collection), zeroHash] })}>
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
                  onClick={() => run({ functionName: 'nominateOwner', args: [getAddress(nominee)] })}>Nominate owner</V3Button>
                {team.data?.pendingOwner && !isAddressEqual(team.data.pendingOwner, zeroAddress) && (
                  <V3Button type="button" $secondary disabled={locked}
                    onClick={() => run({ functionName: 'nominateOwner', args: [zeroAddress] })}>Cancel nomination</V3Button>
                )}
              </V3Actions>
            </details>
          </Panel>
        </>
      )}
      {progress}
      {error && <V3Error role="alert">{error}</V3Error>}
      <Sheet ref={sheet} aria-labelledby={title} onCancel={(event) => { if (locked) event.preventDefault() }}>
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
            {editor.account && editor.step === 'setup' && (
              <V3Button type="button" $secondary disabled={locked}
                onClick={() => setEditor({ ...editor, step: 'revoke' })}>Revoke access</V3Button>
            )}
            <V3Button type="submit" disabled={locked}>
              {editor.step === 'review' ? editor.account ? 'Save policy' : 'Authorize operator' : editor.step === 'revoke' ? 'Confirm revocation' : 'Review access'}
            </V3Button>
          </V3Actions>
        </form>
      </Sheet>
    </Frame>
  )
}
