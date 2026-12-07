/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from 'next'
import { runV3Automation } from 'features/universalRewards/automation'
import handler from '../pages/api/v3/replenish'

jest.mock('features/universalRewards/automation', () => ({ runV3Automation: jest.fn() }))
jest.mock('features/universalRewards/runtime', () => ({ getV3Deployment: () => ({ chainId: 137 }) }))

const env = process.env
const secret = 'release-test-secret'

beforeEach(() => {
  process.env = {
    ...env,
    NEXT_PUBLIC_LOCAL_FORK: '0',
    COINCOLLECT_V3_AUTOMATION: 'polygon',
    COINCOLLECT_V3_ENABLE_POLYGON_EXECUTION: '1',
    COINCOLLECT_V3_AUTOMATION_FIRST_POOL: '1',
    CRON_SECRET: secret,
    VERCEL: '1',
  }
})

afterEach(() => { process.env = env })

async function request(method: string, status = false) {
  const res = { setHeader: jest.fn(), status: jest.fn(), json: jest.fn() }
  res.status.mockReturnValue(res)
  await handler({
    method,
    headers: { authorization: `Bearer ${secret}`, host: 'preview.example.com' },
    query: status ? { status: '1' } : {},
  } as NextApiRequest, res as unknown as NextApiResponse)
  return res
}

it.each(['preview', 'development', undefined])('fails closed on Vercel target %s with production flags set', async (target) => {
  if (target === undefined) delete process.env.VERCEL_ENV
  else process.env.VERCEL_ENV = target
  const res = await request('POST')
  expect(res.status).toHaveBeenCalledWith(503)
  expect(runV3Automation).not.toHaveBeenCalled()
})

it('exposes readiness on an authorized production target without starting execution', async () => {
  process.env.VERCEL_ENV = 'production'
  const res = await request('GET', true)
  expect(res.status).toHaveBeenCalledWith(200)
  expect(res.json).toHaveBeenCalledWith({ mode: 'starting', firstPool: '1' })
  expect(runV3Automation).not.toHaveBeenCalled()
})
