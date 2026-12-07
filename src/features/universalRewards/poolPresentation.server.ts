import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { keccak256, stringToHex } from 'viem'
import {
  emptyV3PresentationDocument,
  loadLegacyV3Presentation,
  localPresentationScope,
  MAX_PRESENTATION_BYTES,
  MAX_PRESENTATION_POOLS,
  mergeV3PresentationDocuments,
  presentationRevision,
  validateV3PresentationDocument,
  type V3PresentationDocument,
  type V3PresentationRecord,
} from './poolPresentation'
import type { V3Deployment } from './runtime'

export function localV3PresentationFile(deployment: V3Deployment) {
  const scope = keccak256(stringToHex(localPresentationScope(deployment))).slice(2)
  return join(process.cwd(), '.coincollect-fork', 'studio-presentations', `${scope}.json`)
}

function readLocalFile(file: string) {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

function decodeDocument(raw: string | null, deployment: V3Deployment) {
  if (raw === null) return emptyV3PresentationDocument(deployment)
  if (Buffer.byteLength(raw) > MAX_PRESENTATION_BYTES) throw new Error('Presentation storage limit exceeded.')
  return validateV3PresentationDocument(JSON.parse(raw), deployment)
}

export function readLocalV3PresentationDocument(deployment: V3Deployment) {
  return decodeDocument(readLocalFile(localV3PresentationFile(deployment)), deployment)
}

function presentationKey(deployment: V3Deployment) {
  return `coincollect:pool-presentation:1:${deployment.chainId}:${deployment.address.toLowerCase()}:${deployment.runtimeHash.toLowerCase()}`
}

async function presentationRedis(command: readonly (string | number)[]): Promise<unknown> {
  const endpoint = process.env.V3_PRESENTATION_REDIS_REST_URL
  const token = process.env.V3_PRESENTATION_REDIS_REST_TOKEN
  if (!endpoint || !token || new URL(endpoint).protocol !== 'https:') {
    throw new Error('Public presentation storage is unavailable.')
  }
  const response = await fetch(endpoint, {
    method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3500),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  })
  if (!response.ok) throw new Error('Public presentation storage did not respond.')
  const body = await response.json()
  if (body.error || !Object.hasOwn(body, 'result')) throw new Error('Invalid presentation storage response.')
  return body.result
}

async function readProductionFile(deployment: V3Deployment) {
  const result = await presentationRedis(['GET', presentationKey(deployment)])
  if (result === null || typeof result === 'string') return result
  throw new Error('Invalid stored presentation.')
}

export async function readPublishedV3Presentation(deployment: V3Deployment) {
  return deployment.chainId === 31337
    ? readLocalV3PresentationDocument(deployment)
    : decodeDocument(await readProductionFile(deployment), deployment)
}

export async function readPublicV3Presentation(deployment: V3Deployment) {
  if (deployment.chainId === 31337) return readLocalV3PresentationDocument(deployment)
  const [legacy, published] = await Promise.all([
    loadLegacyV3Presentation(deployment),
    readPublishedV3Presentation(deployment).catch(() => undefined),
  ])
  return published ? mergeV3PresentationDocuments(legacy, published) : legacy
}

const compareAndSet = `
local current = redis.call('GET', KEYS[1])
if (current or '') ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2])
return 1
`

export class V3PresentationConflict extends Error {}

function replacement(deployment: V3Deployment, raw: string | null, record: V3PresentationRecord, revision: string) {
  const document = decodeDocument(raw, deployment)
  const previous = document.pools.find((row) => row.poolId === record.poolId)
  if (presentationRevision(previous) !== revision) {
    throw new V3PresentationConflict('Presentation changed in another session. Reopen the editor and try again.')
  }
  const updated: V3PresentationRecord = { ...record, revision: `0x${randomBytes(32).toString('hex')}` }
  const next = { ...document, pools: [...document.pools.filter((row) => row.poolId !== record.poolId), updated] }
  const json = JSON.stringify(next)
  if (next.pools.length > MAX_PRESENTATION_POOLS || Buffer.byteLength(json) > MAX_PRESENTATION_BYTES) {
    throw new V3PresentationConflict('The presentation registry has reached its size limit.')
  }
  return { next, json }
}

export async function publishV3Presentation(deployment: V3Deployment, record: V3PresentationRecord, revision: string) {
  if (deployment.chainId === 31337) {
    const file = localV3PresentationFile(deployment)
    const { next, json } = replacement(deployment, readLocalFile(file), record, revision)
    mkdirSync(dirname(file), { recursive: true })
    const temporary = `${file}.${randomBytes(12).toString('hex')}.tmp`
    try {
      writeFileSync(temporary, json, { flag: 'wx', mode: 0o600 })
      renameSync(temporary, file)
    } finally {
      rmSync(temporary, { force: true })
    }
    return next
  }
  const previous = await readProductionFile(deployment)
  const { next, json } = replacement(deployment, previous, record, revision)
  const result = await presentationRedis(['EVAL', compareAndSet, 1, presentationKey(deployment), previous ?? '', json])
  if (result !== 1) throw new V3PresentationConflict('Presentation changed in another session. Reopen the editor and try again.')
  return next
}
