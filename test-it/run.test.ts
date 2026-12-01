import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import axios from 'axios'
import nock from 'nock'
import { run } from '../lib/run.ts'
import { resolveColumns, type DatasetSchemaField } from '../lib/columns.ts'
import { exportCommune } from '../lib/export.ts'

const DATASET_URL = 'http://datafair.test'
const BAN_URL = 'https://plateforme-bal.adresse.data.gouv.fr'
const BAN_PATH = '/api-depot-demo'

const schema: DatasetSchemaField[] = [
  { key: 'id_ban_commune', type: 'string' },
  { key: 'id_ban_toponyme', type: 'string' },
  { key: 'id_ban_adresse', type: 'string' },
  { key: 'commune_insee', type: 'integer' },
  { key: 'commune_nom', type: 'string' },
  { key: 'toponyme', type: 'string' },
  { key: 'numero', type: 'integer' },
  { key: 'x', type: 'number' },
  { key: 'y', type: 'number' },
  { key: 'long', type: 'number' },
  { key: 'lat', type: 'number' },
  { key: 'source', type: 'string' },
  { key: 'date_der_maj', type: 'string' },
  { key: 'certification_commune', type: 'boolean' }
]

const mapping = resolveColumns(schema)

const sourceCsv = '\uFEFF' + [
  '"id-commune-1"',
  '"id-toponyme-1"',
  '"id-adresse-1"',
  '1001',
  '"Saint-Brieuc"',
  '"Rue A"',
  '12',
  '273790.78',
  '6839893.99',
  '-2.7764964',
  '48.5189194',
  '"Source"',
  '"2026-05-04"',
  '1'
].join(',')

const expectedCsv = async (): Promise<string> => {
  const fakeAxios = {
    get: async () => ({ data: sourceCsv, headers: {} })
  } as any
  const { csv } = await exportCommune({
    axios: fakeAxios,
    datasetId: 'ds1',
    mapping,
    rawCommune: '1001',
    fallbackDate: '2026-01-01'
  })
  return csv
}

const sha256 = (text: string): string =>
  createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex')

const logFn = () => mock.fn(async (..._args: any[]) => {})
const makeLog = () => ({
  step: logFn(),
  info: logFn(),
  warning: logFn(),
  error: logFn(),
  debug: logFn(),
  task: logFn(),
  progress: logFn()
})

const makeContext = (overrides: Record<string, unknown> = {}) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'processing-bal-test-'))
  const log = makeLog()
  const context = {
    processingConfig: {
      dataset: { id: 'ds1', title: 'BAL' },
      environment: 'demo',
      token: '********',
      publish: true,
      contactName: 'Test',
      contactOrganisation: 'Test org'
    },
    secrets: { token: 'test-token' },
    processingId: 'processing-1',
    tmpDir,
    log,
    axios: axios.create({ baseURL: DATASET_URL }),
    ...overrides
  } as any
  return { context, log }
}

const mockDataset = () => {
  nock(DATASET_URL)
    .get('/api/v1/datasets/ds1')
    .reply(200, {
      id: 'ds1',
      title: 'BAL',
      updatedAt: '2026-01-01T00:00:00.000Z',
      schema
    })
  nock(DATASET_URL)
    .get('/api/v1/datasets/ds1/values/commune_insee')
    .query({ size: '1000' })
    .reply(200, [1001])
  nock(DATASET_URL)
    .get('/api/v1/datasets/ds1/lines')
    .query(query => {
      assert.equal(query.format, 'csv')
      assert.equal(query.header, 'false')
      assert.equal(query.size, '10000')
      assert.equal(query.commune_insee_eq, '1001')
      assert.ok(String(query.select ?? '').includes('id_ban_commune'))
      return true
    })
    .reply(200, sourceCsv)
}

const mockCurrentRevision404 = () =>
  nock(BAN_URL)
    .get(`${BAN_PATH}/communes/01001/current-revision`)
    .matchHeader('Authorization', 'Token test-token')
    .reply(404)

const mockPendingRevisions = (revisions: unknown[]) =>
  nock(BAN_URL)
    .get(`${BAN_PATH}/communes/01001/revisions`)
    .query({ status: 'pending' })
    .matchHeader('Authorization', 'Token test-token')
    .reply(200, revisions)

const mockCreateAndUpload = () => {
  nock(BAN_URL)
    .post(`${BAN_PATH}/communes/01001/revisions`, body => {
      assert.deepEqual(body, {
        context: {
          nomComplet: 'Test',
          organisation: 'Test org',
          extras: {
            dataFairDatasetId: 'ds1',
            processingId: 'processing-1'
          }
        }
      })
      return true
    })
    .matchHeader('Authorization', 'Token test-token')
    .reply(200, { id: 'rev1', status: 'pending' })

  nock(BAN_URL)
    .put(`${BAN_PATH}/revisions/rev1/files/bal`, body => {
      const text = Buffer.isBuffer(body) ? body.toString('utf8') : String(body)
      assert.match(text, /^id_ban_commune;/)
      assert.match(text, /;01001;/)
      return true
    })
    .matchHeader('Authorization', 'Token test-token')
    .reply(200, function (_uri, body) {
      const buffer = Buffer.isBuffer(body) ? body : Buffer.from(String(body))
      return {
        id: 'file1',
        type: 'bal',
        hash: createHash('sha256').update(buffer).digest('hex'),
        size: buffer.length
      }
    })
}

const mockCompute = (valid: boolean) =>
  nock(BAN_URL)
    .post(`${BAN_PATH}/revisions/rev1/compute`)
    .matchHeader('Authorization', 'Token test-token')
    .reply(200, {
      id: 'rev1',
      isReady: valid,
      status: 'pending',
      validation: valid
        ? { valid: true, format: '1.5', rowsCount: 1 }
        : { valid: false, format: '1.5', errors: ['invalid row'] }
    })

beforeEach(() => {
  nock.cleanAll()
  nock.disableNetConnect()
})

afterEach(() => {
  nock.cleanAll()
  nock.enableNetConnect()
})

test('deposits and publishes one BAL per commune', async () => {
  mockDataset()
  mockCurrentRevision404()

  mockCreateAndUpload()
  mockCompute(true)

  nock(BAN_URL)
    .post(`${BAN_PATH}/revisions/rev1/publish`)
    .matchHeader('Authorization', 'Token test-token')
    .reply(200, { id: 'rev1', status: 'published', isCurrent: true })

  const { context, log } = makeContext()
  await run(context)

  assert.ok(nock.isDone(), 'all expected BAN calls were made')
  assert.ok(log.info.mock.calls.some(call => String(call.arguments[0]).includes('published revision')))
  assert.ok(log.progress.mock.calls.length === 1)
})

test('does not create a revision when the current revision already matches', async () => {
  const csv = await expectedCsv()
  mockDataset()
  nock(BAN_URL)
    .get(`${BAN_PATH}/communes/01001/current-revision`)
    .matchHeader('Authorization', 'Token test-token')
    .reply(200, {
      id: 'rev0',
      status: 'published',
      isCurrent: true,
      files: [{ type: 'bal', hash: sha256(csv) }]
    })

  const { context, log } = makeContext()
  await run(context)

  assert.ok(nock.isDone(), 'no deposit call was made')
  assert.ok(log.info.mock.calls.some(call => String(call.arguments[0]).includes('unchanged')))
})

test('leaves the revision pending when publishing is disabled', async () => {
  mockDataset()
  mockCurrentRevision404()
  mockPendingRevisions([])
  mockCreateAndUpload()
  mockCompute(true)

  const { context, log } = makeContext({
    processingConfig: {
      dataset: { id: 'ds1', title: 'BAL' },
      environment: 'demo',
      token: '********',
      publish: false,
      contactName: 'Test',
      contactOrganisation: 'Test org'
    }
  })
  await run(context)

  assert.ok(nock.isDone(), 'the publish endpoint was not called')
  assert.ok(log.info.mock.calls.some(call => String(call.arguments[0]).includes('not published')))
})

test('does not deposit again when a valid pending revision already matches', async () => {
  const csv = await expectedCsv()
  mockDataset()
  mockCurrentRevision404()
  mockPendingRevisions([{
    id: 'rev0',
    status: 'pending',
    isReady: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    validation: { valid: true },
    files: [{ type: 'bal', hash: sha256(csv) }]
  }])

  const { context, log } = makeContext({
    processingConfig: {
      dataset: { id: 'ds1', title: 'BAL' },
      environment: 'demo',
      token: '********',
      publish: false,
      contactName: 'Test',
      contactOrganisation: 'Test org'
    }
  })
  await run(context)

  assert.ok(nock.isDone(), 'no deposit call was made')
  assert.ok(log.info.mock.calls.some(call => String(call.arguments[0]).includes('valid pending revision')))
})

test('fails the run and does not publish when BAL validation fails', async () => {
  mockDataset()
  mockCurrentRevision404()
  mockCreateAndUpload()
  mockCompute(false)

  const { context, log } = makeContext()
  await assert.rejects(run(context), /1 commune\(s\) failed/)
  assert.ok(log.error.mock.calls.some(call => String(call.arguments[0]).includes('validation failed')))
})
