import type { AxiosInstance } from 'axios'
import { parse } from 'csv-parse/sync'
import { stringify } from 'csv-stringify/sync'
import {
  BAL_FIELDS,
  type BalField,
  cleanValue,
  normalizeCertification,
  normalizeCommuneCode,
  normalizeDate
} from './bal.ts'
import type { ResolvedColumns } from './columns.ts'

export interface ExportedBals {
  csv: string
  rows: number
}

const nextLink = (link?: string | string[]): string | undefined => {
  const value = Array.isArray(link) ? link.join(',') : link
  if (!value) return undefined
  for (const part of value.split(/,\s*(?=<)/)) {
    const match = part.match(/<([^>]+)>\s*;\s*rel="?next"?/)
    if (match) return match[1]
  }
  return undefined
}

/**
 * Export the rows of one commune from a data-fair dataset and rewrite them as a
 * BAL 1.5 CSV.
 *
 * `header=false` is used on purpose: the API's CSV serializer then returns bare
 * arrays in the `select` order, so the transform does not depend on the
 * `x-originalName` chosen for the headers. Pages are parsed one by one (each
 * one starts with a BOM) and a single BAL file is produced for the commune.
 */
export const exportCommune = async (options: {
  axios: AxiosInstance
  datasetId: string
  mapping: ResolvedColumns
  rawCommune: string
  fallbackDate: string
}): Promise<ExportedBals> => {
  const { axios, datasetId, mapping, rawCommune, fallbackDate } = options
  const communeColumn = mapping.sources.commune_insee
  if (!communeColumn) throw new Error('No source column was resolved for the commune code.')

  const selectedFields = BAL_FIELDS.filter(field => mapping.sources[field])
  const sourceIndex = new Map<BalField, number>()
  selectedFields.forEach((field, index) => sourceIndex.set(field, index))

  const search = new URLSearchParams({
    format: 'csv',
    header: 'false',
    size: '10000',
    select: selectedFields.map(field => mapping.sources[field]!).join(','),
    [`${communeColumn}_eq`]: rawCommune
  })

  const expectedCommune = normalizeCommuneCode(rawCommune)
  let url: string | undefined =
    `api/v1/datasets/${encodeURIComponent(datasetId)}/lines?${search.toString()}`
  const sourceRows: string[][] = []

  while (url) {
    const res = await axios.get(url, {
      responseType: 'text',
      transformResponse: [(data: unknown) => data]
    })
    const text = typeof res.data === 'string' ? res.data : String(res.data)
    const page = parse(text, {
      bom: true,
      delimiter: ',',
      skip_empty_lines: true
    }) as string[][]
    sourceRows.push(...page)
    url = nextLink(res.headers?.['link'])
  }

  if (!sourceRows.length) {
    throw new Error(`No row found for commune ${expectedCommune}.`)
  }

  let communeNom: string | undefined
  let idBanCommune: string | undefined
  const balRows: string[][] = []

  for (let index = 0; index < sourceRows.length; index++) {
    const row = sourceRows[index]
    const get = (field: BalField): string => {
      const position = sourceIndex.get(field)
      return position === undefined ? '' : cleanValue(row[position])
    }

    const rowCommune = normalizeCommuneCode(get('commune_insee'))
    if (rowCommune !== expectedCommune) {
      throw new Error(
        `Row ${index + 2} belongs to commune ${rowCommune || '(empty)'}, expected ${expectedCommune}. ` +
        'The commune filter was probably ignored.'
      )
    }

    const nom = get('commune_nom')
    if (!nom) throw new Error(`Row ${index + 2} has no commune name.`)
    if (communeNom === undefined) communeNom = nom
    else if (communeNom !== nom) {
      throw new Error(
        `Commune ${expectedCommune} has several names: "${communeNom}" and "${nom}".`
      )
    }

    const idCommune = get('id_ban_commune')
    if (!idCommune) throw new Error(`Row ${index + 2} has no id_ban_commune.`)
    if (idBanCommune === undefined) idBanCommune = idCommune
    else if (idBanCommune !== idCommune) {
      throw new Error(
        `Commune ${expectedCommune} has several id_ban_commune values: ` +
        `"${idBanCommune}" and "${idCommune}".`
      )
    }

    balRows.push(BAL_FIELDS.map(field => {
      switch (field) {
        case 'commune_insee':
          return expectedCommune
        case 'date_der_maj':
          return normalizeDate(get(field), fallbackDate)
        case 'certification_commune':
          return normalizeCertification(get(field))
        default:
          return get(field)
      }
    }))
  }

  const csv = stringify(balRows, {
    header: true,
    columns: [...BAL_FIELDS],
    delimiter: ';',
    quoted: false,
    record_delimiter: '\n'
  })

  return { csv, rows: balRows.length }
}
