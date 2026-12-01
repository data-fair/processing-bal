import { test } from 'node:test'
import assert from 'node:assert/strict'
import prepare from '../lib/prepare.ts'

const config = (overrides: Record<string, unknown> = {}) => ({
  dataset: { id: 'ds1', title: 'BAL' },
  environment: 'demo',
  token: 'new-token',
  publish: false,
  ...overrides
}) as any

test('prepare moves a new token to the secrets store and masks it', async () => {
  const result = await prepare({ processingConfig: config(), secrets: {} })
  assert.equal(result.secrets?.token, 'new-token')
  assert.equal(result.processingConfig?.token, '********')
})

test('prepare leaves an already masked token untouched', async () => {
  const result = await prepare({
    processingConfig: config({ token: '********' }),
    secrets: { token: 'existing-token' }
  })
  assert.equal(result.secrets?.token, 'existing-token')
  assert.equal(result.processingConfig?.token, '********')
})

test('prepare rejects a missing dataset', async () => {
  await assert.rejects(
    prepare({ processingConfig: config({ dataset: undefined }), secrets: {} }),
    /Source dataset is required/
  )
})

test('prepare rejects an empty token', async () => {
  await assert.rejects(
    prepare({ processingConfig: config({ token: '' }), secrets: {} }),
    /BAN API token is required/
  )
})
