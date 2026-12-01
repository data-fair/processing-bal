import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parse } from 'csv-parse/sync'
import { BAL_FIELDS } from '../lib/bal.ts'
import { resolveColumns, type DatasetSchemaField } from '../lib/columns.ts'
import { exportCommune } from '../lib/export.ts'

const schema: DatasetSchemaField[] = [
  { key: 'id_ban_commune', type: 'string' },
  { key: 'id_ban_toponyme', type: 'string' },
  { key: 'id_ban_adresse', type: 'string' },
  { key: 'toponyme', type: 'string' },
  { key: 'numero', type: 'integer' },
  { key: 'suffixe', type: 'string' },
  { key: 'date_der_maj', type: 'string' },
  { key: 'commune_insee', type: 'integer' },
  { key: 'commune_nom', type: 'string' },
  { key: 'x', type: 'number' },
  { key: 'y', type: 'number' },
  { key: 'long', type: 'number' },
  { key: 'lat', type: 'number' },
  { key: 'source', type: 'string' },
  { key: 'certification_commune', type: 'boolean' },
  { key: 'position', type: 'string' }
]

const mapping = resolveColumns(schema)
const selectedFields = BAL_FIELDS
  .filter(field => mapping.sources[field])
  .map(field => mapping.sources[field]!)

const firstUrl = 'api/v1/datasets/ds1/lines?format=csv&header=false&size=10000&select=' +
  encodeURIComponent(selectedFields.join(',')) + '&commune_insee_eq=1001'

const csvRow = (values: Record<string, unknown>): string =>
  selectedFields.map(field => {
    const value = values[field]
    if (value === undefined || value === null) return ''
    if (typeof value === 'string') return `"${value.replace(/"/g, '""')}"`
    if (typeof value === 'boolean') return value ? '1' : '0'
    return String(value)
  }).join(',')

const row = (overrides: Record<string, unknown> = {}): string => csvRow({
  id_ban_commune: 'cbe9f6eb-b6b2-42b0-9501-582d92717336',
  id_ban_toponyme: 'e33f867e-0a9c-4791-b271-0480c595592d',
  id_ban_adresse: '308fd5ba-fedd-4f36-b54e-b04a80173b21',
  toponyme: "Rue de l'Église; Nord",
  numero: 29,
  commune_insee: 1001,
  commune_nom: 'Saint-Brieuc',
  x: 273790.78,
  y: 6839893.99,
  long: -2.7764964,
  lat: 48.5189194,
  source: 'Saint-Brieuc Armor Agglomération',
  date_der_maj: '2026-05-04T12:00:00.000Z',
  certification_commune: true,
  position: 'parcelle',
  ...overrides
})

const fakeAxios = (pages: Record<string, { data: string, headers?: Record<string, string> }>) => {
  const calls: string[] = []
  return {
    calls,
    axios: {
      get: async (url: string) => {
        calls.push(url)
        const page = pages[url]
        if (!page) throw new Error(`unexpected url ${url}`)
        return page
      }
    } as any
  }
}

test('exportCommune paginates and rewrites one BAL 1.5 file', async () => {
  const { axios, calls } = fakeAxios({
    [firstUrl]: {
      data: '\uFEFF' + row() + '\n',
      headers: { link: '<http://datafair.test/next>; rel=next' }
    },
    'http://datafair.test/next': {
      data: '\uFEFF' + row({
        id_ban_adresse: 'autre-adresse',
        toponyme: 'Rue B',
        date_der_maj: '',
        certification_commune: false
      }) + '\n'
    }
  })

  const { csv, rows } = await exportCommune({
    axios,
    datasetId: 'ds1',
    mapping,
    rawCommune: '1001',
    fallbackDate: '2026-01-01'
  })

  assert.equal(rows, 2)
  assert.deepEqual(calls, [firstUrl, 'http://datafair.test/next'])

  const parsed = parse(csv, { columns: true, delimiter: ';', bom: true }) as Record<string, string>[]
  assert.equal(parsed.length, 2)
  assert.equal(parsed[0].commune_insee, '01001')
  assert.equal(parsed[0].commune_nom, 'Saint-Brieuc')
  assert.equal(parsed[0].toponyme, "Rue de l'Église; Nord")
  assert.equal(parsed[0].date_der_maj, '2026-05-04')
  assert.equal(parsed[0].certification_commune, '1')
  assert.equal(parsed[1].toponyme, 'Rue B')
  assert.equal(parsed[1].date_der_maj, '2026-01-01')
  assert.equal(parsed[1].certification_commune, '0')
  assert.match(csv, /^id_ban_commune;id_ban_toponyme;id_ban_adresse;commune_insee;/)
})

const exportWithRows = async (rows: string[]) => {
  const { axios } = fakeAxios({
    [firstUrl]: {
      data: '\uFEFF' + rows.join('\n') + '\n'
    }
  })
  return exportCommune({
    axios,
    datasetId: 'ds1',
    mapping,
    rawCommune: '1001',
    fallbackDate: '2026-01-01'
  })
}

test('exportCommune rejects a row from another commune', async () => {
  await assert.rejects(
    exportWithRows([row({ commune_insee: 22278 })]),
    /belongs to commune 22278, expected 01001/
  )
})

test('exportCommune rejects several commune names in one group', async () => {
  await assert.rejects(
    exportWithRows([
      row(),
      row({ commune_nom: 'Autre commune' })
    ]),
    /has several names/
  )
})

test('exportCommune rejects several BAN commune ids in one group', async () => {
  await assert.rejects(
    exportWithRows([
      row(),
      row({ id_ban_commune: 'autre-id-ban-commune' })
    ]),
    /has several id_ban_commune values/
  )
})
