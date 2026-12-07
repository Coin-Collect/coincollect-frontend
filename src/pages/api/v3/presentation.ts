import type { NextApiRequest, NextApiResponse } from 'next'
import { createPublicClient, http, isAddress, isHex } from 'viem'
import { polygonReadRpcUrls } from 'config/polygonReadRpc'
import { canManageV3 } from 'features/universalRewards/operatorAccess'
import { universalRewardsAbi } from 'features/universalRewards/abi'
import {
  signedPresentationMessage,
  parseV3PoolId,
  validateV3Presentation,
  type V3PresentationRecord,
} from 'features/universalRewards/poolPresentation'
import {
  publishV3Presentation,
  readPublishedV3Presentation,
  V3PresentationConflict,
} from 'features/universalRewards/poolPresentation.server'
import { getV3Deployment, validateV3Deployment } from 'features/universalRewards/runtime'

export const config = { api: { bodyParser: { sizeLimit: '4kb' } } }

function requestCurrent(issuedAt: number) {
  const elapsed = Date.now() - issuedAt
  return Number.isSafeInteger(issuedAt) && elapsed >= -30_000 && elapsed <= 300_000
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const deployment = getV3Deployment(req.query?.deployment)
  const local = deployment?.chainId === 31337
  if (!deployment || (local && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? ''))) {
    return res.status(404).end()
  }
  res.setHeader('Cache-Control', 'no-store')

  if (req.method === 'GET') {
    try {
      return res.json(await readPublishedV3Presentation(deployment))
    } catch {
      return res.status(503).json({ error: 'The published presentation registry is temporarily unavailable.' })
    }
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).end()
  }
  const { poolId, revision, issuedAt, signature, presentation, author } = req.body ?? {}
  const id = parseV3PoolId(poolId)
  if (
    !id ||
    (revision !== 'initial' && !/^0x[0-9a-f]{64}$/.test(typeof revision === 'string' ? revision : '')) ||
    !requestCurrent(issuedAt) ||
    !isHex(signature, { strict: true }) ||
    typeof author !== 'string' || !isAddress(author)
  ) {
    return res.status(400).json({ error: 'The presentation request is invalid or expired.' })
  }

  let record: V3PresentationRecord
  try {
    record = { poolId: id.toString(), ...validateV3Presentation(presentation) }
  } catch (error) {
    return res.status(400).json({ error: (error as Error).message })
  }

  for (const url of polygonReadRpcUrls()) {
    try {
      const client = createPublicClient({ ccipRead: false, transport: http(url, { timeout: 3000, retryCount: 0, batch: true }) })
      const blockNumber = await client.getBlockNumber({ cacheTime: 0 })
      await validateV3Deployment(client, deployment, blockNumber)
      const ledger = { address: deployment.address, abi: universalRewardsAbi, blockNumber }
      const [total, admin, signed] = await Promise.all([
        client.readContract({ ...ledger, functionName: 'poolCount' }),
        client.readContract({ ...ledger, functionName: 'admin' }),
        client.verifyMessage({
          address: author,
          message: signedPresentationMessage(deployment, record, revision, issuedAt, author),
          signature,
          blockNumber,
        }),
      ])
      if (id > total) return res.status(404).json({ error: 'This pool does not exist on the selected ledger.' })
      if (!signed) return res.status(403).json({ error: 'A valid presentation signature is required.' })
      if (!(await canManageV3(client, deployment, author, admin, blockNumber))) {
        return res.status(403).json({ error: 'A current V3 Operator or Owner signature is required.' })
      }
    } catch {
      continue
    }
    if (!requestCurrent(issuedAt)) return res.status(400).json({ error: 'The presentation signature has expired.' })
    try {
      return res.json(await publishV3Presentation(deployment, record, revision))
    } catch (error) {
      if (error instanceof V3PresentationConflict) return res.status(409).json({ error: error.message })
      return res.status(503).json({ error: 'Could not confirm publication. Refresh before submitting another update.' })
    }
  }
  return res.status(503).json({ error: 'Could not verify the deployment. Try again.' })
}
