import { BAL_FIELDS, HARD_REQUIRED_FIELDS, type BalField } from './bal.ts'

export interface DatasetSchemaField {
  key: string
  type?: string
  title?: string
  'x-originalName'?: string
  'x-refersTo'?: string | string[]
}

export interface ColumnOverrides {
  communeColumn?: string
  toponymeColumn?: string
}

export interface ResolvedColumns {
  /** Source column for each BAL field that the dataset provides. */
  sources: Partial<Record<BalField, string>>
  /** Fields the dataset cannot provide: the deposit would be invalid. */
  missingRequired: BalField[]
}

/** Known names for each BAL field, most canonical first. */
const ALIASES: Record<BalField, string[]> = {
  id_ban_commune: ['id_ban_commune'],
  id_ban_toponyme: ['id_ban_toponyme'],
  id_ban_adresse: ['id_ban_adresse'],
  commune_insee: ['commune_insee', 'code_insee', 'code_commune', 'insee', 'insee_commune'],
  commune_nom: ['commune_nom', 'nom_commune', 'nom_de_la_commune', 'ville'],
  commune_deleguee_insee: ['commune_deleguee_insee', 'code_insee_commune_deleguee'],
  commune_deleguee_nom: ['commune_deleguee_nom', 'nom_commune_deleguee'],
  toponyme: ['toponyme', 'voie_nom', 'nom_voie', 'nom_de_la_voie', 'voie'],
  lieudit_complement_nom: ['lieudit_complement_nom', 'lieudit', 'complement_nom'],
  numero: ['numero', 'num'],
  suffixe: ['suffixe', 'rep', 'indice_repetition', 'indice_de_repetition'],
  position: ['position', 'type_position'],
  x: ['x'],
  y: ['y'],
  long: ['long', 'lon', 'longitude'],
  lat: ['lat', 'latitude'],
  cad_parcelles: ['cad_parcelles', 'cad_parcelle'],
  source: ['source', 'source_position', 'source_nom_voie'],
  date_der_maj: ['date_der_maj', 'date_derniere_maj', 'date_maj', 'date_derniere_mise_a_jour'],
  certification_commune: ['certification_commune']
}

/** data-fair concepts that identify a BAL field when the column name differs. */
const CONCEPTS: Partial<Record<BalField, string[]>> = {
  commune_insee: ['http://rdf.insee.fr/def/geo#codeCommune'],
  commune_nom: ['http://schema.org/City'],
  toponyme: ['http://schema.org/streetAddress'],
  numero: ['http://www.ontotext.com/proton/protonext#StreetNumber'],
  x: ['http://data.ign.fr/def/geometrie#coordX'],
  y: ['http://data.ign.fr/def/geometrie#coordY'],
  long: ['http://schema.org/longitude'],
  lat: ['http://schema.org/latitude'],
  cad_parcelles: ['http://dbpedia.org/ontology/codeLandRegistry']
}

const refersTo = (field: DatasetSchemaField, concept: string): boolean => {
  const value = field['x-refersTo']
  return Array.isArray(value) ? value.includes(concept) : value === concept
}

const pickConceptField = (
  schema: DatasetSchemaField[],
  field: BalField,
  concept: string
): DatasetSchemaField | undefined => {
  const candidates = schema.filter(item => refersTo(item, concept))
  if (!candidates.length) return undefined
  return candidates.find(item => ALIASES[field].includes(item.key)) ?? candidates[0]
}

/**
 * Resolve the source column of every BAL field:
 * explicit config > exact BAL name > data-fair concept > known alias.
 *
 * The explicit overrides are only the two columns that actually vary across the
 * client datasets: the commune code and the street name. Other fields fall back
 * to the BAL 1.5 names, the concepts, then the BAL 1.4/BAN aliases.
 */
export const resolveColumns = (
  schema: DatasetSchemaField[],
  overrides: ColumnOverrides = {}
): ResolvedColumns => {
  const keys = new Set(schema.map(item => item.key))
  const sources: Partial<Record<BalField, string>> = {}

  for (const field of BAL_FIELDS) {
    const explicit = field === 'commune_insee'
      ? overrides.communeColumn
      : field === 'toponyme'
        ? overrides.toponymeColumn
        : undefined

    if (explicit) {
      if (!keys.has(explicit)) {
        throw new Error(
          `Configured column "${explicit}" for "${field}" does not exist in the dataset schema. ` +
          `Available columns: ${[...keys].join(', ')}`
        )
      }
      sources[field] = explicit
      continue
    }

    if (keys.has(field)) {
      sources[field] = field
      continue
    }

    const concepts = CONCEPTS[field]
    if (concepts?.length) {
      const conceptField = concepts
        .map(concept => pickConceptField(schema, field, concept))
        .find(Boolean)
      if (conceptField) {
        sources[field] = conceptField.key
        continue
      }
    }

    const alias = ALIASES[field].find(key => keys.has(key))
    if (alias) sources[field] = alias
  }

  const missingRequired = HARD_REQUIRED_FIELDS.filter(field => !sources[field])
  return { sources, missingRequired }
}

/** Human-readable list of the source columns, used in error messages. */
export const describeSources = (sources: Partial<Record<BalField, string>>): string =>
  Object.entries(sources)
    .map(([field, source]) => `${field} <- ${source}`)
    .join(', ')
