import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type FormEvent,
  type ReactNode,
} from 'react'
import { useAccount, useDisconnect, useSwitchChain } from 'wagmi'
import { encodeFunctionData, formatUnits, isAddressEqual, zeroAddress, type Address } from 'viem'
import { universalRewardsAbi } from './abi'
import { useV3Action, useV3Query, useV3Wallet } from './hooks'
import { v3PoolTypeLabels } from './metadata'
import { isV3ClaimExpired, shortAmount } from './presentation'
import { createV3Client, getV3Deployments, readV3Access, type V3Client, type V3Deployment } from './runtime'
import {
  buildV3Preview,
  createV3FundedPool,
  fundV3Budget,
  parseV3Amount,
  readV3Funding,
  readV3Studio,
  type V3Preview,
  type V3StudioDraft,
  type V3StudioSnapshot,
} from './studio'
import { approveV3Funding, createdV3PoolId, describeV3Error } from './transactions'
import { UNIT } from './units'
import { loadV3PresentationDocument, type V3PresentationDocument } from './poolPresentation'
import V3StudioDashboard from './V3StudioDashboard'
import V3EconomicPreflight from './V3EconomicPreflight'
import V3StudioPool, { type V3StudioPreviewProps } from './V3StudioPool'
import V3Treasury from './V3Treasury'
import V3TeamAccess from './V3TeamAccess'
import { assertOperatorSpending, canManageV3, operatorAccessAbi, operatorIsUnlimited, readOperatorSpending } from './operatorAccess'
import V3WalletError from './V3WalletError'
import {
  FundingDisclosure,
  FundingMethod,
  FundingSplit,
  RewardBudgetSection,
  StudioBar,
  WorkspaceBack,
  WorkspaceHeading,
} from './studioDashboardStyles'
import {
  V3Actions,
  V3Badge,
  V3Button,
  V3Card,
  V3Error,
  V3Field,
  V3Fields,
  V3Grid,
  V3Link,
  V3Metrics,
  V3Muted,
  V3Page,
  V3Section,
} from './styles'

const ZERO = BigInt(0)
const defaultDraft: V3StudioDraft = {
  name: '',
  description: '',
  poolType: 'community',
  artwork: '/images/collectHeroes/14.jpg',
  startLocal: '',
  durationDays: '7',
  threshold: '1',
  maxWallets: '20',
  maxNfts: '3',
  fundAsset: '',
  budget: '',
  intervalHours: '24',
  usdPerFundingUnit: '',
  collections: [],
  rewards: [],
}

function TransactionFeedback({
  transaction,
  deployment,
  onReceipt,
  purpose,
  client,
  getWallet,
}: {
  transaction: ReturnType<typeof useV3Action>
  deployment?: V3Deployment
  purpose?: string
  client: V3Client
  getWallet: ReturnType<typeof useV3Wallet>
  onReceipt: (receipt: NonNullable<Awaited<ReturnType<typeof transaction.recheck>>>) => void
}) {
  return (
    <V3Actions>
      <V3Muted role="status">
        {transaction.message && (purpose ? `${purpose} · ${transaction.message}` : transaction.message)}
      </V3Muted>
      {transaction.error && (
        <V3WalletError key={transaction.error} message={transaction.error} client={client} getWallet={getWallet} />
      )}
      {transaction.unconfirmed && (
        <V3Button
          type="button"
          $secondary
          disabled={transaction.busy}
          onClick={async () => {
            const receipt = await transaction.recheck()
            if (receipt) onReceipt(receipt)
          }}
        >
          Check confirmation
        </V3Button>
      )}
      {transaction.hash &&
        (deployment?.chainId === 137 ? (
          <V3Link href={`https://polygonscan.com/tx/${transaction.hash}`} rel="noreferrer" target="_blank">
            View Polygon transaction
          </V3Link>
        ) : (
          <V3Muted>Local transaction · {transaction.hash}</V3Muted>
        ))}
    </V3Actions>
  )
}

function fundingBalanceIssue(view: Awaited<ReturnType<typeof readV3Funding>>, amount: bigint, native: boolean) {
  if (native && view.nativeBalance <= amount) return 'Leave some POL in your wallet to cover the network fee.'
  if (!native && view.tokenBalance < amount) {
    const choosePol = isAddressEqual(view.token.address, view.wrappedNative) && view.nativeBalance > amount
    return choosePol
      ? `Your ${view.token.symbol} balance is too low. Choose POL above to fund this pool.`
      : `You have ${shortAmount(view.tokenBalance, view.token.decimals)} ${
          view.token.symbol
        }. Lower the deposit amount or add funds to your wallet.`
  }
}

function FundingPanel({
  client,
  deployment,
  account,
  poolId,
  writeAllowed,
  setPending,
}: {
  client: V3Client
  deployment: V3Deployment
  account?: Address
  poolId: bigint
  writeAllowed: boolean
  setPending: (pending: boolean) => void
}) {
  const getWallet = useV3Wallet(deployment?.chainId)
  const [deposit, setDeposit] = useState<string>()
  const [purpose, setPurpose] = useState<string>()
  const [funding, setFunding] = useState(false)
  const fundingLock = useRef(false)
  const [paymentMethod, setPaymentMethod] = useState<'native' | 'token'>()
  const [error, setError] = useState('')
  const load = useCallback(
    () => readV3Funding(client, deployment, poolId, account),
    [client, deployment, poolId, account],
  )
  const result = useV3Query(`${deployment.address}:${poolId}:${account ?? ''}`, load, 20_000)
  const view = result.data
  const transaction = useV3Action(client, deployment, getWallet, account)
  const pending = funding || transaction.busy || transaction.unconfirmed
  useEffect(() => {
    setPending(pending)
    return () => setPending(false)
  }, [pending, setPending])
  const locked = !writeAllowed || !getWallet || pending
  const remaining = view ? view.pool.funding.budget - view.pool.funding.deposited : ZERO
  const ended = view ? view.pool.timestamp >= view.pool.config.end : false
  const claimsExpired = view ? isV3ClaimExpired(view.pool) : false
  const loadAutomation = useCallback(async () => {
    const response = await fetch('/api/v3/replenish?status=1', { cache: 'no-store' })
    if (!response.ok) throw new Error('Automatic funding status is unavailable.')
    return response.json() as Promise<{ mode: 'disabled' | 'starting' | 'running'; firstPool?: string }>
  }, [])
  const automation = useV3Query(`${deployment.address}:v3-funding-automation`, loadAutomation, 15_000)
  const automationMode =
    automation.data?.firstPool && BigInt(automation.data.firstPool) <= poolId ? automation.data.mode : 'disabled'
  const amountText = deposit ?? (view?.token.decimals != null ? formatUnits(remaining, view.token.decimals) : '')
  const value = () => {
    if (!view || view.token.decimals === null) throw new Error('The funding asset decimals could not be verified.')
    const amount = parseV3Amount(amountText, view.token.decimals, 'deposit amount')
    if (amount > remaining) throw new Error('The deposit exceeds the remaining funding budget.')
    return amount
  }
  let selectedAmount: bigint | undefined
  try {
    if (view && remaining > ZERO) selectedAmount = value()
  } catch {
    // Custom amount errors are reported when the form is submitted.
  }
  const hasNativeOption = Boolean(
    view && !view.treasuryBacked && isAddressEqual(view.token.address, view.wrappedNative),
  )
  const comparableAmount = selectedAmount ?? remaining
  const payNative = Boolean(
    view &&
      hasNativeOption &&
      (paymentMethod === 'native' ||
        (!paymentMethod && (view.nativeBalance > comparableAmount || view.tokenBalance < comparableAmount))),
  )
  const fundingSymbol = payNative ? 'POL' : view?.token.symbol
  const buttonAmount =
    selectedAmount !== undefined && view?.token.decimals != null ? formatUnits(selectedAmount, view.token.decimals) : ''
  const requiresApproval = Boolean(
    view && !view.treasuryBacked && selectedAmount !== undefined && !payNative && view.allowance < selectedAmount,
  )
  const balanceIssue =
    view && !view.treasuryBacked && selectedAmount !== undefined
      ? fundingBalanceIssue(view, selectedAmount, payNative)
      : undefined
  const loadAllowance = useCallback(async () => {
    if (!view?.treasuryBacked || !account) return undefined
    return readOperatorSpending(client, deployment, account, view.token.address)
  }, [account, client, deployment, view])
  const allocationAllowance = useV3Query(
    deployment.authority && account && view?.treasuryBacked ? `${deployment.address}:${account}:${view.token.address}:budget` : '',
    loadAllowance,
    15_000,
  )
  const exceedsAllowance = selectedAmount !== undefined && allocationAllowance.data !== undefined
    && selectedAmount > allocationAllowance.data.remaining
  const depositBudget = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!view || view.token.decimals === null || locked || fundingLock.current || ended || exceedsAllowance) return
    const form = event.currentTarget
    fundingLock.current = true
    setFunding(true)
    setError('')
    try {
      const amount = value()
      const fresh = await load()
      if (
        fresh.pool.funding.budget - fresh.pool.funding.deposited < amount ||
        fresh.pool.timestamp >= fresh.pool.config.end
      ) {
        throw new Error('The available budget changed. Review the updated amount before funding.')
      }
      if (fresh.treasuryBacked) {
        if (account) await assertOperatorSpending(client, deployment, account, [{ token: fresh.token.address, ceiling: amount }])
        setPurpose('Reserve additional funding from treasury')
        const data = encodeFunctionData({
          abi: universalRewardsAbi,
          functionName: 'allocateTreasuryBudget',
          args: [poolId, amount],
        })
        if (await transaction.run({ to: deployment.address, data })) {
          setDeposit(undefined)
          allocationAllowance.refresh()
        }
        return
      }
      const issue = fundingBalanceIssue(fresh, amount, payNative)
      if (issue) throw new Error(issue)
      if (!payNative && fresh.allowance < amount) {
        setPurpose(`Approve ${view.token.symbol} spending`)
        if (!(await transaction.run(approveV3Funding(deployment, view.token.address, amount)))) return
      }
      setPurpose(`Deposit ${formatUnits(amount, view.token.decimals)} ${fundingSymbol}`)
      if (await transaction.run(fundV3Budget(deployment, poolId, amount, payNative))) setDeposit(undefined)
    } catch (failure) {
      setError(describeV3Error(failure))
      const input = form.querySelector<HTMLInputElement>('[name="deposit-amount"]')
      if (input && input.getClientRects().length) input.focus()
    } finally {
      result.refresh()
      setFunding(false)
      fundingLock.current = false
    }
  }

  return (
    <RewardBudgetSection id="v3-reward-budget" aria-label="Funding and treasury">
      <header>
        <h2>Reward budget · Pool #{poolId.toString()}</h2>
      </header>
      {result.loading && !view && <V3Muted role="status">Reading the funding plan…</V3Muted>}
      {result.error && (
        <V3Actions>
          <V3Error role="status">{result.error}</V3Error>
          <V3Button type="button" $secondary onClick={result.refresh}>
            Retry
          </V3Button>
        </V3Actions>
      )}
      {view && (
        <>
          <V3Card>
            <div>
              <V3Badge>
                {ended
                  ? 'Finished'
                  : view.treasuryBacked
                  ? remaining === ZERO
                    ? 'Treasury budget fully reserved'
                    : 'Treasury budget partly reserved'
                  : view.pool.funding.deposited === ZERO
                  ? 'Awaiting deposit'
                  : remaining === ZERO
                  ? 'Budget fully deposited'
                  : 'Budget partially deposited'}
              </V3Badge>
              <V3Metrics>
                <div>
                  <dt>Funding source</dt>
                  <dd>{view.treasuryBacked ? 'Central Treasury' : 'Wallet deposit'}</dd>
                </div>
                <div>
                  <dt>Total lifetime budget</dt>
                  <dd>
                    {shortAmount(view.pool.funding.budget, view.token.decimals)} {view.token.symbol}
                  </dd>
                </div>
                <div>
                  {allocationAllowance.data && !operatorIsUnlimited(allocationAllowance.data.remaining) && view.token.decimals != null && (
                    <>
                      <dt>Your remaining allowance</dt>
                      <dd>{formatUnits(allocationAllowance.data.remaining, view.token.decimals)} {view.token.symbol}</dd>
                      {selectedAmount !== undefined && !exceedsAllowance && (
                        <><dt>Remaining after allocation</dt><dd>{formatUnits(allocationAllowance.data.remaining - selectedAmount, view.token.decimals)} {view.token.symbol}</dd></>
                      )}
                    </>
                  )}
                  <dt>{view.treasuryBacked ? 'Reserved from Treasury' : 'Deposited from wallet'}</dt>
                  <dd>
                    {shortAmount(view.pool.funding.deposited, view.token.decimals)} {view.token.symbol}
                  </dd>
                </div>
                <div>
                  <dt>Spent on rewards</dt>
                  <dd>
                    {shortAmount(view.pool.funding.spent, view.token.decimals)} {view.token.symbol}
                  </dd>
                </div>
                <div>
                  <dt>{ended ? 'Returned to treasury' : 'Available for future purchases'}</dt>
                  <dd>
                    {shortAmount(
                      ended
                        ? view.pool.funding.recovered
                        : view.pool.funding.deposited - view.pool.funding.spent - view.pool.funding.recovered,
                      view.token.decimals,
                    )}{' '}
                    {view.token.symbol}
                  </dd>
                </div>
              </V3Metrics>
              {!ended && remaining > ZERO && (
                <form method="post" aria-label="Deposit reward budget" onSubmit={depositBudget}>
                  {hasNativeOption && (
                    <FundingMethod disabled={locked} aria-describedby="v3-deposit-help">
                      <legend>Pay with</legend>
                      <label data-selected={payNative}>
                        <input
                          type="radio"
                          name="funding-method"
                          value="native"
                          checked={payNative}
                          onChange={() => {
                            setPaymentMethod('native')
                            setError('')
                          }}
                        />
                        <span>
                          <strong>POL</strong>
                          <small>{shortAmount(view.nativeBalance, 18)} POL available</small>
                        </span>
                      </label>
                      <label data-selected={!payNative}>
                        <input
                          type="radio"
                          name="funding-method"
                          value="token"
                          checked={!payNative}
                          onChange={() => {
                            setPaymentMethod('token')
                            setError('')
                          }}
                        />
                        <span>
                          <strong>{view.token.symbol}</strong>
                          <small>
                            {shortAmount(view.tokenBalance, view.token.decimals)} {view.token.symbol} available
                          </small>
                        </span>
                      </label>
                    </FundingMethod>
                  )}
                  {exceedsAllowance && <V3Error role="alert">This exceeds your remaining Treasury allowance.</V3Error>}
                  {balanceIssue ? (
                    <V3Error role="status" id="v3-deposit-help">
                      {balanceIssue}
                    </V3Error>
                  ) : (
                    <V3Muted id="v3-deposit-help">
                      {view.treasuryBacked
                        ? 'Confirm an internal allocation from the available treasury balance.'
                        : payNative
                        ? `The contract wraps your POL into ${view.token.symbol} during the deposit. One wallet confirmation.`
                        : requiresApproval
                        ? `Confirm ${view.token.symbol} spending permission first, then confirm the deposit.`
                        : `Confirm the ${view.token.symbol} deposit from your wallet.`}
                    </V3Muted>
                  )}
                  <FundingDisclosure>
                    <summary>Change deposit amount</summary>
                    <V3Field>
                      Amount to deposit · {fundingSymbol}
                      <input
                        name="deposit-amount"
                        inputMode="decimal"
                        value={amountText}
                        disabled={locked}
                        aria-invalid={Boolean(error)}
                        aria-describedby={error ? 'v3-deposit-error' : 'v3-deposit-help'}
                        onChange={(event) => {
                          setDeposit(event.target.value)
                          setError('')
                        }}
                      />
                    </V3Field>
                  </FundingDisclosure>
                  <V3Button
                    type="submit"
                    disabled={locked || view.token.decimals === null || Boolean(balanceIssue) || exceedsAllowance}
                    aria-describedby="v3-deposit-help"
                  >
                    {funding
                      ? 'Funding in progress…'
                      : buttonAmount
                      ? `${view.treasuryBacked ? 'Reserve' : 'Fund'} ${buttonAmount} ${fundingSymbol}`
                      : 'Fund budget'}
                  </V3Button>
                  {error && (
                    <V3Error role="alert" id="v3-deposit-error">
                      {error}
                    </V3Error>
                  )}
                </form>
              )}
              <div>
                <h3>Reward allocation</h3>
                {!ended && (
                  <V3Muted role="status">
                    {view.pool.funding.paused
                      ? 'Automatic reward purchases are paused.'
                      : automation.error
                      ? 'Automatic funding status is unavailable.'
                      : automationMode === 'running'
                      ? `The worker fills these reserves on schedule using your deposited ${view.token.symbol}.`
                      : automationMode === 'starting'
                      ? 'Waiting for the reward worker to check in.'
                      : 'Automatic reward purchases are offline here. Manual controls are available below.'}
                  </V3Muted>
                )}
                <FundingSplit>
                  {view.lanes.map((lane) => (
                    <li key={lane.reward.token}>
                      <strong>
                        {lane.reward.symbol} · {lane.split.allocationBps / 100}%
                      </strong>
                      <span>
                        {shortAmount(lane.reward.inventory, lane.reward.decimals)} {lane.reward.symbol} in reserve
                      </span>
                      {lane.blocker && <small>{lane.blocker}</small>}
                    </li>
                  ))}
                </FundingSplit>
              </div>
            </div>
          </V3Card>
          <FundingDisclosure>
            <summary>Advanced funding controls</summary>
            <V3Actions>
              {ended ? (
                <V3Button
                  type="button"
                  $secondary
                  disabled={
                    locked || view.pool.funding.deposited === view.pool.funding.spent + view.pool.funding.recovered
                  }
                  onClick={async () => {
                    setPurpose('Return unused funding')
                    const data = encodeFunctionData({
                      abi: universalRewardsAbi,
                      functionName: 'recoverBudget',
                      args: [poolId],
                    })
                    if (await transaction.run({ to: deployment.address, data })) result.refresh()
                  }}
                >
                  Return unused funding to treasury
                </V3Button>
              ) : (
                <V3Button
                  type="button"
                  $secondary
                  disabled={locked}
                  onClick={async () => {
                    setPurpose(view.pool.funding.paused ? 'Resume reward purchases' : 'Pause reward purchases')
                    const data = encodeFunctionData({
                      abi: universalRewardsAbi,
                      functionName: 'setFundingPaused',
                      args: [poolId, !view.pool.funding.paused],
                    })
                    if (await transaction.run({ to: deployment.address, data })) result.refresh()
                  }}
                >
                  {view.pool.funding.paused ? 'Resume replenishment' : 'Pause replenishment'}
                </V3Button>
              )}
            </V3Actions>
            <V3Grid>
              {view.lanes.map((lane) => (
                <V3Card key={lane.reward.token}>
                  <div>
                    <h3>
                      {lane.reward.symbol} rewards · {lane.split.allocationBps / 100}%
                    </h3>
                    <V3Muted>
                      Committed to NFTs ·{' '}
                      {shortAmount(claimsExpired ? ZERO : lane.reward.committed / UNIT, lane.reward.decimals)}{' '}
                      {lane.reward.symbol}
                    </V3Muted>
                    <V3Muted>
                      Purchased reserve · {shortAmount(lane.reward.inventory, lane.reward.decimals)}{' '}
                      {lane.reward.symbol}
                    </V3Muted>
                    {lane.blocker && <V3Error role="status">Swap blocked · {lane.blocker}</V3Error>}
                    {!ended && lane.quote && (
                      <V3Muted>
                        Next tranche · {shortAmount(lane.amount, view.token.decimals)} {view.token.symbol} · minimum{' '}
                        {shortAmount(lane.quote[1], lane.reward.decimals)} {lane.reward.symbol}
                      </V3Muted>
                    )}
                    {ended && !claimsExpired && (
                      <V3Button
                        type="button"
                        $secondary
                        disabled={locked}
                        onClick={async () => {
                          setPurpose(`Return uncommitted ${lane.reward.symbol}`)
                          const data = encodeFunctionData({
                            abi: universalRewardsAbi,
                            functionName: 'recoverSurplus',
                            args: [poolId, lane.reward.token],
                          })
                          if (await transaction.run({ to: deployment.address, data })) result.refresh()
                        }}
                      >
                        Return uncommitted {lane.reward.symbol}
                      </V3Button>
                    )}
                    {!ended && (
                      <V3Button
                        type="button"
                        $secondary
                        disabled={locked || !lane.quote || view.pool.funding.paused}
                        onClick={async () => {
                          if (!lane.quote) return
                          setPurpose(`Replenish ${lane.reward.symbol}`)
                          const data = encodeFunctionData({
                            abi: universalRewardsAbi,
                            functionName: 'replenish',
                            args: [
                              poolId,
                              lane.reward.token,
                              lane.epoch,
                              lane.quote[1],
                              view.pool.timestamp + BigInt(120),
                            ],
                          })
                          if (await transaction.run({ to: deployment.address, data })) result.refresh()
                        }}
                      >
                        Replenish {lane.reward.symbol}
                      </V3Button>
                    )}
                  </div>
                </V3Card>
              ))}
            </V3Grid>
          </FundingDisclosure>
        </>
      )}
      <TransactionFeedback
        transaction={transaction}
        deployment={deployment}
        client={client}
        getWallet={getWallet}
        purpose={purpose}
        onReceipt={result.refresh}
      />
    </RewardBudgetSection>
  )
}

export interface V3StudioComposerProps {
  draft: V3StudioDraft
  studio: V3StudioSnapshot
  deployment: V3Deployment
  client: V3Client
  locked: boolean
  onChange: (next: Partial<V3StudioDraft>) => void
  launch: ReactNode
}

type V3StudioProps = {
  connect: ReactNode
  Composer: ComponentType<V3StudioComposerProps>
  Preview: ComponentType<V3StudioPreviewProps>
}

export default function V3Studio(props: V3StudioProps) {
  const deployments = useMemo(getV3Deployments, [])
  const [selected, setSelected] = useState<string>()
  const { address: connected } = useAccount()
  const loadDeployment = useCallback(async () => {
    const preferred = deployments.find((item) => item.primary)
    if (!connected || !deployments.some((item) => item.authority)) return preferred
    const client = createV3Client()
    const matches = await Promise.all(deployments.map((item) =>
      readV3Access(client, item, connected).catch(() => false),
    ))
    return (preferred && matches[deployments.indexOf(preferred)] ? preferred : deployments[matches.indexOf(true)]) ?? preferred
  }, [connected, deployments])
  const accessible = useV3Query(connected && !selected ? `studio-deployment:${connected}` : '', loadDeployment)
  const chooser = useRef<HTMLSelectElement>(null)
  const deploymentLabel = useId()
  const deployment = selected === undefined
    ? accessible.data ?? deployments.find((entry) => entry.primary || entry.id === undefined)
    : deployments.find((entry) => entry.id === selected)
  const deploymentChooser = deployments.length > 1 && (
    <V3Field>
      <span id={deploymentLabel}>Deployment</span>
      <select
        ref={chooser}
        name="deployment"
        aria-labelledby={deploymentLabel}
        value={deployment?.id}
        onChange={(event) => {
          setSelected(event.target.value)
          window.requestAnimationFrame(() => chooser.current?.focus())
        }}
      >
        {deployments.map(({ id, primary }) => (
          <option key={id} value={id}>{id?.toUpperCase()}{primary ? ' · Current' : ''}</option>
        ))}
      </select>
    </V3Field>
  )
  return <V3StudioWorkspace key={deployment?.address} {...props} deployment={deployment} deploymentChooser={deploymentChooser} />
}

function DraftAllowance({ client, deployment, account, asset, amount }: {
  client: V3Client
  deployment: V3Deployment
  account?: Address
  asset: V3StudioSnapshot['supported'][number]
  amount: string
}) {
  const load = useCallback(() => account ? readOperatorSpending(client, deployment, account, asset.address)
    : Promise.resolve(undefined), [account, asset.address, client, deployment])
  const allowance = useV3Query(account ? `${deployment.address}:${account}:${asset.address}:draft` : '', load, 15_000)
  if (!allowance.data || asset.decimals === null || operatorIsUnlimited(allowance.data.remaining)) return null
  const { remaining } = allowance.data
  let commitment = 0n
  try {
    if (amount.trim()) commitment = parseV3Amount(amount, asset.decimals, `${asset.symbol} allocation`)
  } catch {
    // The pool review reports invalid amount syntax before signing.
  }
  return (
    <small aria-live="polite">
      Your remaining allowance · {formatUnits(remaining, asset.decimals)} {asset.symbol}
      {commitment > remaining ? <><br />This allocation exceeds your allowance.</>
        : commitment > 0n ? <><br />After allocation · {formatUnits(remaining - commitment, asset.decimals)} {asset.symbol}</> : null}
    </small>
  )
}

function previewCommitments(preview: V3Preview) {
  if (preview.kind === 'direct') return preview.rewards.map(({ token, cap }) => ({ token, ceiling: cap }))
  return preview.treasuryFunded
    ? [{ token: preview.fundingAsset.address, ceiling: preview.funding.budget }]
    : []
}

function V3StudioWorkspace({
  connect,
  Composer,
  Preview,
  deployment,
  deploymentChooser,
}: V3StudioProps & { deployment?: V3Deployment; deploymentChooser: ReactNode }) {
  const client = useMemo(createV3Client, [])
  const wallet = useAccount()
  const account = wallet.isConnected ? wallet.address : undefined
  const { chainId } = wallet
  const { disconnect, isPending: disconnecting, error: disconnectError } = useDisconnect()
  const getWallet = useV3Wallet(deployment?.chainId)
  const { switchChain } = useSwitchChain()
  const [draft, setDraft] = useState<V3StudioDraft>(defaultDraft)
  const [preview, setPreview] = useState<V3Preview>()
  const [mode, setMode] = useState<'dashboard' | 'create' | 'treasury' | 'team' | bigint>('dashboard')
  const [savedPresentations, setSavedPresentations] = useState<{
    document: V3PresentationDocument
    checkedAt: number
  }>()
  const workspace = useRef<HTMLHeadingElement>(null)
  const [reviewError, setReviewError] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const [fundingPending, setFundingPending] = useState(false)
  const summary = useRef<HTMLParagraphElement>(null)
  const reviewHeading = useRef<HTMLHeadingElement>(null)
  const loadStudio = useCallback(async () => {
    if (!deployment) throw new Error('This environment has no V3 deployment.')
    return readV3Studio(client, deployment)
  }, [client, deployment])
  const studio = useV3Query(deployment?.address ?? '', loadStudio, 30_000)
  const treasuryWorkspace = mode === 'treasury' && Boolean(studio.data?.treasury?.v36)
  const owner = Boolean(account && studio.data && isAddressEqual(account, studio.data.admin))
  const authorityAddress = deployment?.authority?.access.address
  const studioOwner = studio.data?.admin
  const loadAccess = useCallback(async () => {
    if (!deployment || !authorityAddress || !account || !studioOwner) return undefined
    const blockNumber = await client.getBlockNumber()
    const [canOperate, pendingOwner, policy] = await Promise.all([
      canManageV3(client, deployment, account, studioOwner, blockNumber),
      client.readContract({ address: authorityAddress, abi: operatorAccessAbi, functionName: 'pendingOwner', blockNumber }),
      client.readContract({ address: authorityAddress, abi: operatorAccessAbi, functionName: 'operatorPolicy', args: [account], blockNumber }),
    ])
    return { canOperate, nominated: isAddressEqual(account, pendingOwner), hasPolicy: policy[1] > 0n }
  }, [account, authorityAddress, client, deployment, studioOwner])
  const access = useV3Query(authorityAddress && account && studioOwner ? `${authorityAddress}:${account}:${studioOwner}` : '', loadAccess, 10_000)
  const allowed = owner || Boolean(authorityAddress && account && access.data?.canOperate)
  const canViewTeam = owner || Boolean(access.data?.nominated || access.data?.hasPolicy)
  const refreshAccess = () => { studio.refresh(); access.refresh() }
  const treasuryOwner = Boolean(account && studio.data?.treasury && isAddressEqual(account, studio.data.treasury.owner))
  const fundingSource = draft.fundingSource ?? (studio.data?.treasury ? 'treasury' : 'wallet')
  const budgetToken = studio.data?.supported.find(
    ({ address }) => address.toLowerCase() === draft.fundAsset.toLowerCase(),
  )
  const directFunding = fundingSource === 'direct'
  const directAvailable = Boolean(studio.data?.treasury?.directRewards && (treasuryOwner || (deployment?.authority && allowed)))
  const conversionRewards =
    budgetToken && !directFunding
      ? draft.rewards
          .filter(({ address }) => address.toLowerCase() !== draft.fundAsset.toLowerCase())
          .map(
            ({ address }) =>
              studio.data?.supported.find((asset) => asset.address.toLowerCase() === address.toLowerCase())?.symbol,
          )
          .filter(Boolean)
      : []
  const writeAllowed = Boolean(allowed && deployment && chainId === deployment.chainId)
  const transaction = useV3Action(client, deployment, getWallet, account)
  const locked = transaction.busy || transaction.unconfirmed || reviewing
  const reviewedStart =
    preview &&
    (preview.config.start === ZERO
      ? 'On pool creation'
      : new Date(Number(preview.config.start) * 1000).toLocaleString())

  const loadPresentation = useCallback(() => {
    if (!deployment) return Promise.resolve(undefined)
    return loadV3PresentationDocument(deployment, true).then((document) => ({ document, checkedAt: Date.now() }))
  }, [deployment])
  const presentations = useV3Query(allowed && deployment ? deployment.address : '', loadPresentation, 30_000)
  const refreshPresentation = () => {
    setSavedPresentations(undefined)
    presentations.refresh()
  }
  const setPresentation = (document: V3PresentationDocument) => {
    setSavedPresentations({ document, checkedAt: Date.now() })
    presentations.refresh()
  }
  // A just-saved local document takes effect immediately, ahead of the next read.
  const latest = presentations.data
  const activePresentation =
    latest?.document && (!savedPresentations || latest.checkedAt > savedPresentations.checkedAt)
      ? latest.document
      : savedPresentations?.document ?? latest?.document

  const navigate = (next: typeof mode) => {
    setMode(next)
    window.requestAnimationFrame(() => workspace.current?.focus())
  }

  const update = (next: Partial<V3StudioDraft>) => {
    setDraft((previous) => ({ ...previous, ...next }))
    if (preview) setPreview(undefined)
    if (reviewError) setReviewError('')
  }

  const review = async () => {
    if (!deployment || !allowed || locked) return
    setReviewError('')
    setReviewing(true)
    try {
      const planned = await buildV3Preview(client, deployment, { ...draft, fundingSource })
      if (account) await assertOperatorSpending(client, deployment, account, previewCommitments(planned))
      setPreview(planned)
      window.requestAnimationFrame(() => reviewHeading.current?.focus())
    } catch (error) {
      setReviewError(describeV3Error(error))
      window.requestAnimationFrame(() => summary.current?.focus())
    } finally {
      setReviewing(false)
    }
  }

  const confirmCreated = (receipt: NonNullable<Awaited<ReturnType<typeof transaction.run>>>) => {
    if (!deployment) return
    try {
      const created = createdV3PoolId(receipt, deployment.address)
      setDraft(defaultDraft)
      setPreview(undefined)
      navigate(created)
    } catch (error) {
      setReviewError(describeV3Error(error))
    }
  }

  const create = async () => {
    if (!deployment || !preview || !account || !writeAllowed || locked) return
    setReviewError('')
    try {
      if (!(await canManageV3(client, deployment, account, preview.admin))) throw new Error('This wallet no longer has operator access.')
      await assertOperatorSpending(client, deployment, account, previewCommitments(preview))
      const receipt = await transaction.run(createV3FundedPool(deployment, preview))
      if (receipt) confirmCreated(receipt)
    } catch (error) {
      setReviewError(describeV3Error(error))
    }
  }

  return (
    <V3Page>
      <V3Section aria-label={treasuryWorkspace ? 'V3 Treasury workspace' : 'Pool Studio V3'}>
        <StudioBar>
          <div>
            <h1 ref={mode === 'dashboard' || mode === 'team' || treasuryWorkspace ? workspace : undefined} tabIndex={-1}>
              {treasuryWorkspace ? 'Central Treasury' : mode === 'team' ? 'Team & Access' : 'Pool Studio V3'}
            </h1>
            <V3Muted>
              {treasuryWorkspace
                ? 'Manage the assets that fund your reward pools.'
                : mode === 'team' ? 'Manage the wallets that operate this deployment.' : 'Create and manage your NFT reward pools.'}
              {authorityAddress && allowed && !owner && <><br />Connected as Operator</>}
            </V3Muted>
          </div>
          <V3Actions>
            {(treasuryWorkspace || mode === 'team') && (
              <V3Button type="button" $secondary onClick={() => navigate('dashboard')}>
                Back to pools
              </V3Button>
            )}
            {mode === 'dashboard' && studio.data?.treasury && (allowed || treasuryOwner) && (
              <V3Button type="button" $secondary onClick={() => navigate('treasury')}>
                Treasury
              </V3Button>
            )}
            {authorityAddress && canViewTeam && mode === 'dashboard' && (
              <V3Button type="button" $secondary onClick={() => navigate('team')}>Team &amp; Access</V3Button>
            )}
            {allowed && mode === 'dashboard' && (
              <V3Button type="button" disabled={locked} onClick={() => navigate('create')}>
                New pool
              </V3Button>
            )}
          </V3Actions>
        </StudioBar>
        {mode === 'dashboard' && deploymentChooser}
        {!deployment && <V3Muted role="status">V3 Studio has no active deployment in this environment.</V3Muted>}
        {deployment && !account && connect}
        {studio.loading && !studio.data && <V3Muted role="status">Checking the V3 deployment…</V3Muted>}
        {studio.error && (
          <V3Actions>
            <V3Error role="status">{studio.error}</V3Error>
            <V3Button type="button" $secondary onClick={studio.refresh}>
              Retry
            </V3Button>
          </V3Actions>
        )}
        {account && studio.data && !allowed && !canViewTeam && !access.loading && mode !== 'treasury' && (
          <V3Card aria-label="CoinCollect admin wallet required">
            <div>
              <h2>{authorityAddress ? 'Connect an authorized wallet' : 'Connect the CoinCollect admin wallet'}</h2>
              <V3Muted role="status">
                Connected account · <code>{account}</code>
                <br />
                CoinCollect admin · <code>{studio.data.admin}</code>
              </V3Muted>
              <V3Muted>
                Select the admin account in {wallet.connector?.name || 'your wallet'}. To use a different wallet
                extension, disconnect here, then connect with that wallet.
              </V3Muted>
              <V3Actions>
                <V3Button type="button" $secondary disabled={disconnecting} onClick={() => disconnect()}>
                  {disconnecting ? 'Disconnecting…' : 'Disconnect wallet'}
                </V3Button>
              </V3Actions>
              {disconnectError && <V3Error role="alert">{describeV3Error(disconnectError)}</V3Error>}
            </div>
          </V3Card>
        )}
        {(allowed || access.data?.nominated) && deployment && chainId !== deployment.chainId && (
          <V3Actions>
            <V3Muted role="status">Switch your wallet to the V3 settlement network.</V3Muted>
            <V3Button type="button" $secondary onClick={() => switchChain({ chainId: deployment.chainId })}>
              Switch network
            </V3Button>
          </V3Actions>
        )}
        {mode === 'treasury' && studio.data?.treasury && deployment && (allowed || treasuryOwner) && (
          <>
            {!treasuryWorkspace && (
              <WorkspaceBack type="button" $secondary onClick={() => navigate('dashboard')}>
                Back to pools
              </WorkspaceBack>
            )}
            <V3Treasury
              client={client}
              deployment={deployment}
              studio={studio.data}
              account={account}
              onChange={studio.refresh}
              getWallet={getWallet}
              rightNetwork={chainId === deployment.chainId}
              operational={allowed}
            />
          </>
        )}
        {mode === 'team' && canViewTeam && deployment && account && studio.data && (
          <V3TeamAccess client={client} deployment={deployment} studio={studio.data} account={account}
            getWallet={getWallet} rightNetwork={chainId === deployment.chainId} refresh={refreshAccess} />
        )}
        {allowed && deployment && studio.data && mode !== 'treasury' && mode !== 'team' && (
          <>
            <div hidden={mode !== 'dashboard'}>
              <V3StudioDashboard
                active={mode === 'dashboard'}
                client={client}
                deployment={deployment}
                presentation={activePresentation}
                open={navigate}
                create={() => navigate('create')}
              />
            </div>
            {mode !== 'dashboard' && (
              <WorkspaceBack
                type="button"
                $secondary
                disabled={locked || fundingPending}
                onClick={() => navigate('dashboard')}
              >
                Back to pools
              </WorkspaceBack>
            )}
            {mode === 'create' && (
              <>
                <WorkspaceHeading ref={workspace} tabIndex={-1}>
                  Create a pool
                </WorkspaceHeading>
                <Composer
                  draft={draft}
                  studio={studio.data}
                  deployment={deployment}
                  client={client}
                  locked={locked}
                  onChange={update}
                  launch={
                    <>
                      {studio.data.treasury && (
                        <>
                          <FundingMethod
                            disabled={locked}
                            aria-describedby={conversionRewards.length ? 'v3-funding-conversion' : undefined}
                          >
                            <legend>Funding source</legend>
                            {directAvailable && (
                              <label data-selected={directFunding}>
                                <input
                                  type="radio"
                                  name="funding-source"
                                  value="direct"
                                  checked={directFunding}
                                  onChange={() => update({ fundingSource: 'direct' })}
                                />
                                <span>
                                  <strong>Direct Treasury rewards</strong>
                                  <small>Enter an amount for each reward token already in Treasury.</small>
                                </span>
                              </label>
                            )}
                            <label data-selected={fundingSource === 'treasury'}>
                              <input
                                type="radio"
                                name="funding-source"
                                value="treasury"
                                checked={fundingSource === 'treasury'}
                                onChange={() => update({ fundingSource: 'treasury' })}
                              />
                              <span>
                                <strong>Central Treasury</strong>
                                <small>Reserve the selected budget token from Treasury when you create the pool.</small>
                              </span>
                            </label>
                            <label data-selected={fundingSource === 'wallet'}>
                              <input
                                type="radio"
                                name="funding-source"
                                value="wallet"
                                checked={fundingSource === 'wallet'}
                                onChange={() => update({ fundingSource: 'wallet' })}
                              />
                              <span>
                                <strong>Wallet deposit</strong>
                                <small>
                                  Deposit the selected budget token from your wallet after creating the pool.
                                </small>
                              </span>
                            </label>
                          </FundingMethod>
                          {directFunding && (
                            <V3Fields disabled={locked}>
                              <legend>Reward amounts from Treasury</legend>
                              {!draft.rewards.length && (
                                <V3Muted>Select the reward tokens above to enter their amounts.</V3Muted>
                              )}
                              {draft.rewards.map(({ address }) => {
                                const key = address.toLowerCase()
                                const asset = studio.data?.supported.find(
                                  (token) => token.address.toLowerCase() === key,
                                )
                                if (!asset) return null
                                const balanceId = `reward-available-${key}`
                                return (
                                  <V3Field key={key}>
                                    {asset.symbol} amount
                                    <input
                                      name={`direct-amount-${key}`}
                                      inputMode="decimal"
                                      autoComplete="off"
                                      required
                                      aria-describedby={balanceId}
                                      value={draft.directRewardAmounts?.[key] ?? ''}
                                      onChange={(event) =>
                                        update({
                                          directRewardAmounts: {
                                            ...draft.directRewardAmounts,
                                            [key]: event.target.value,
                                          },
                                        })
                                      }
                                    />
                                    <small id={balanceId}>
                                      Available in Treasury ·{' '}
                                      {shortAmount(asset.balance?.available ?? ZERO, asset.decimals)} {asset.symbol}
                                    </small>
                                    {authorityAddress && !owner && <DraftAllowance client={client} deployment={deployment}
                                      account={account} asset={asset} amount={draft.directRewardAmounts?.[key] ?? ''} />}
                                  </V3Field>
                                )
                              })}
                            </V3Fields>
                          )}
                          {conversionRewards.length > 0 && (
                            <V3Muted id="v3-funding-conversion">
                              This pool uses {budgetToken?.symbol} to buy {conversionRewards.join(', ')} through
                              approved routes. Reward shares split the budget across the selected tokens.
                            </V3Muted>
                          )}
                          {fundingSource === 'treasury' && (
                            <>
                              {authorityAddress && !owner && budgetToken && <DraftAllowance client={client}
                                deployment={deployment} account={account} asset={budgetToken} amount={draft.budget} />}
                              <V3Field>
                                Purchase strategy
                                <select
                                  name="purchase-strategy"
                                  value={draft.purchaseMode ?? 'automatic'}
                                  disabled={locked}
                                  onChange={(event) =>
                                    update({ purchaseMode: event.target.value as V3StudioDraft['purchaseMode'] })
                                  }
                                >
                                  <option value="automatic">
                                    Automatic · consolidate when safe, otherwise use bounded windows
                                  </option>
                                  <option value="consolidated">
                                    Consolidated · buy the lifetime allocation when safe
                                  </option>
                                  <option value="adaptive">Adaptive · replenish when inventory is low</option>
                                </select>
                              </V3Field>
                            </>
                          )}
                        </>
                      )}
                      <V3Button type="button" disabled={locked} onClick={() => void review()}>
                        {reviewing
                          ? directFunding
                            ? 'Checking Treasury balances…'
                            : 'Checking on-chain routes…'
                          : 'Review pool plan'}
                      </V3Button>
                      {reviewError && (
                        <V3Error tabIndex={-1} ref={summary} role="alert">
                          {reviewError}
                        </V3Error>
                      )}
                    </>
                  }
                />
                {preview?.kind === 'direct' && (
                  <V3Card>
                    <div>
                      <h2 ref={reviewHeading} tabIndex={-1}>
                        Review direct Treasury rewards
                      </h2>
                      <V3Muted>
                        The following amounts enter the pool’s reward inventory when it is created. Your wallet pays the
                        network fee.
                      </V3Muted>
                      <V3Metrics>
                        <div>
                          <dt>Pool type</dt>
                          <dd>{v3PoolTypeLabels[draft.poolType ?? 'community']}</dd>
                        </div>
                        <div>
                          <dt>Starts</dt>
                          <dd>{reviewedStart}</dd>
                        </div>
                        {preview.rewards.map(({ token, symbol, cap, decimals }) => (
                          <div key={token}>
                            <dt>{symbol} reserved reward</dt>
                            <dd>
                              {formatUnits(cap, decimals)} {symbol}
                            </dd>
                          </div>
                        ))}
                      </V3Metrics>
                      <V3Button type="button" disabled={locked || !writeAllowed} onClick={() => void create()}>
                        Create pool and reserve rewards
                      </V3Button>
                    </div>
                  </V3Card>
                )}
                {preview?.kind === 'purchase' && (
                  <V3Card>
                    <div>
                      <h2 ref={reviewHeading} tabIndex={-1}>
                        Review funding and rewards
                      </h2>
                      <V3Muted>
                        {preview.treasuryFunded
                          ? 'This transaction reserves funds from Central Treasury. Your wallet pays the network fee.'
                          : 'Create the pool now, then deposit the budget from your wallet in a separate transaction.'}
                      </V3Muted>
                      {preview.usdPerDay !== undefined && (
                        <V3Muted>Reference daily budget · {shortAmount(preview.usdPerDay, 6)} USD</V3Muted>
                      )}
                      <V3Metrics>
                        <div>
                          <dt>Pool type</dt>
                          <dd>{v3PoolTypeLabels[draft.poolType ?? 'community']}</dd>
                        </div>
                        <div>
                          <dt>Starts</dt>
                          <dd>{reviewedStart}</dd>
                        </div>
                        {preview.rewards.map((reward, index) => (
                          <div key={reward.token}>
                            <dt>{reward.symbol} reward cap</dt>
                            <dd>
                              {shortAmount(reward.cap, reward.decimals)} {reward.symbol}
                            </dd>
                            <dt>Allocated funding</dt>
                            <dd>
                              {shortAmount(reward.allocation, preview.fundingAsset.decimals)}{' '}
                              {preview.fundingAsset.symbol}
                            </dd>
                            <dt>{preview.consolidated ? 'Lifetime purchase minimum' : 'Next tranche minimum'}</dt>
                            <dd>
                              {shortAmount(reward.minimum, reward.decimals)} {reward.symbol}
                            </dd>
                            <dt>Approved route</dt>
                            <dd>
                              {reward.hops
                                ? `${reward.hops} hop${reward.hops === 1 ? '' : 's'}`
                                : 'Same asset · no swap'}
                            </dd>
                            {reward.legs?.map((leg) => (
                              <dd key={leg.adapter + leg.input}>
                                <code>
                                  {leg.input.slice(0, 8)} → {leg.output.slice(0, 8)}
                                </code>{' '}
                                via <code>{leg.adapter.slice(0, 8)}…</code>
                              </dd>
                            ))}
                            <dt>Quoted purchase size</dt>
                            <dd>
                              {shortAmount(reward.sampleInput, preview.fundingAsset.decimals)}{' '}
                              {preview.fundingAsset.symbol}
                            </dd>
                            {reward.approvedPaths > 0 && (
                              <dd>
                                {reward.approvedPaths} approved path{reward.approvedPaths === 1 ? '' : 's'} configured
                              </dd>
                            )}
                            <dt>Purchase gas estimate</dt>
                            <dd>{preview.economics.purchases[index].gas.toLocaleString('en-US')} gas</dd>
                          </div>
                        ))}
                      </V3Metrics>
                      <V3EconomicPreflight preview={preview} />
                      <V3Muted>
                        Spending is bounded by the funded balance, each allocation and each replenishment window.
                      </V3Muted>
                      {preview.strategyNote && <V3Muted>Adaptive purchases selected · {preview.strategyNote}</V3Muted>}
                      <V3Button type="button" disabled={locked || !writeAllowed} onClick={() => void create()}>
                        {preview.treasuryFunded
                          ? `Create pool and reserve ${formatUnits(
                              preview.funding.budget,
                              preview.fundingAsset.decimals,
                            )} ${preview.fundingAsset.symbol} from Treasury`
                          : 'Create V3 pool'}
                      </V3Button>
                    </div>
                  </V3Card>
                )}
              </>
            )}
            {mode !== 'dashboard' && (
              <TransactionFeedback
                transaction={transaction}
                onReceipt={confirmCreated}
                deployment={deployment}
                client={client}
                getWallet={getWallet}
              />
            )}
            {typeof mode === 'bigint' && account && (
              <>
                <WorkspaceHeading ref={workspace} tabIndex={-1}>
                  Manage pool #{mode.toString()}
                </WorkspaceHeading>
                <V3StudioPool
                  key={mode.toString()}
                  client={client}
                  deployment={deployment}
                  poolId={mode}
                  account={account}
                  writeAllowed={writeAllowed}
                  document={activePresentation}
                  setDocument={setPresentation}
                  refreshPresentation={refreshPresentation}
                  Preview={Preview}
                  renderFunding={(pool) =>
                    pool.funding.asset === zeroAddress ? (
                      <V3Metrics aria-label="Direct reward inventory">
                        {pool.rewards.map(({ token, symbol, inventory, decimals }) => (
                          <div key={token}>
                            <dt>{symbol} reward inventory</dt>
                            <dd>
                              {shortAmount(inventory, decimals)} {symbol}
                            </dd>
                          </div>
                        ))}
                      </V3Metrics>
                    ) : (
                      <FundingPanel
                        client={client}
                        deployment={deployment}
                        account={account}
                        poolId={mode}
                        writeAllowed={writeAllowed}
                        setPending={setFundingPending}
                      />
                    )
                  }
                />
              </>
            )}
          </>
        )}
      </V3Section>
    </V3Page>
  )
}
