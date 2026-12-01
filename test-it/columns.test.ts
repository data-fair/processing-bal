import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveColumns, type DatasetSchemaField } from '../lib/columns.ts'

const communeCodeConcept = 'http://rdf.insee.fr/def/geo#codeCommune'
const streetConcept = 'http://schema.org/streetAddress'

const saintBrieucSchema: DatasetSchemaField[] = [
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

const grenobleSchema: DatasetSchemaField[] = [
  { key: 'id_ban_commune', type: 'string' },
  { key: 'id_ban_toponyme', type: 'string' },
  { key: 'id_ban_adresse', type: 'string' },
  { key: 'cle_interop', type: 'string' },
  { key: 'commune_insee', type: 'integer', 'x-refersTo': communeCodeConcept },
  { key: 'commune_nom', type: 'string' },
  { key: 'voie_nom', type: 'string', 'x-refersTo': streetConcept },
  { key: 'numero', type: 'integer' },
  { key: 'suffixe', type: 'string' },
  { key: 'position', type: 'string' },
  { key: 'x', type: 'number' },
  { key: 'y', type: 'number' },
  { key: 'long', type: 'number' },
  { key: 'lat', type: 'number' },
  { key: 'source', type: 'string' },
  { key: 'date_der_maj', type: 'string' },
  { key: 'certification_commune', type: 'boolean' }
]

const oldBanSchema: DatasetSchemaField[] = [
  { key: 'id', type: 'string' },
  { key: 'id_fantoir', type: 'string' },
  { key: 'numero', type: 'string' },
  { key: 'rep', type: 'string' },
  { key: 'nom_voie', type: 'string', 'x-refersTo': streetConcept },
  { key: 'code_insee', type: 'string', 'x-refersTo': communeCodeConcept },
  { key: 'nom_commune', type: 'string' },
  { key: 'x', type: 'number' },
  { key: 'y', type: 'number' },
  { key: 'lon', type: 'number' },
  { key: 'lat', type: 'number' },
  { key: 'certification_commune', type: 'boolean' },
  { key: 'type_position', type: 'string' },
  { key: 'source_position', type: 'string' },
  { key: 'source_nom_voie', type: 'string' }
]

test('BAL 1.5 names are used as-is when the dataset already follows the schema', () => {
  const { sources, missingRequired } = resolveColumns(saintBrieucSchema)
  assert.deepEqual(missingRequired, [])
  assert.equal(sources.commune_insee, 'commune_insee')
  assert.equal(sources.toponyme, 'toponyme')
  assert.equal(sources.suffixe, 'suffixe')
  assert.equal(sources.date_der_maj, 'date_der_maj')
  assert.equal(sources.certification_commune, 'certification_commune')
})

test('the street concept maps voie_nom to toponyme', () => {
  const { sources, missingRequired } = resolveColumns(grenobleSchema)
  assert.deepEqual(missingRequired, [])
  assert.equal(sources.toponyme, 'voie_nom')
  assert.equal(sources.commune_insee, 'commune_insee')
})

test('legacy BAN aliases are recognized, and missing BAN ids are reported', () => {
  const { sources, missingRequired } = resolveColumns(oldBanSchema)
  assert.equal(sources.commune_insee, 'code_insee')
  assert.equal(sources.commune_nom, 'nom_commune')
  assert.equal(sources.toponyme, 'nom_voie')
  assert.equal(sources.suffixe, 'rep')
  assert.equal(sources.position, 'type_position')
  assert.equal(sources.long, 'lon')
  assert.equal(sources.lat, 'lat')
  assert.equal(sources.source, 'source_position')
  assert.deepEqual(missingRequired.sort(), ['id_ban_commune', 'id_ban_toponyme'])
})

test('an explicit commune column overrides concept and aliases', () => {
  const { sources } = resolveColumns(oldBanSchema, { communeColumn: 'code_insee' })
  assert.equal(sources.commune_insee, 'code_insee')
})

test('a configured column that does not exist is rejected', () => {
  assert.throws(
    () => resolveColumns(saintBrieucSchema, { communeColumn: 'code_commune' }),
    /does not exist in the dataset schema/
  )
})

test('the exact BAL name wins over a concept carried by another column', () => {
  const schema: DatasetSchemaField[] = [
    ...grenobleSchema,
    { key: 'toponyme', type: 'string' }
  ]
  const { sources } = resolveColumns(schema)
  assert.equal(sources.toponyme, 'toponyme')
})
