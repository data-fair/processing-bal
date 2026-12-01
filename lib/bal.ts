/**
 * BAL 1.5 format constants and value normalization.
 *
 * The API Dépôt accepts one BAL file per commune. A file must use the semicolon
 * delimiter, UTF-8 encoding, and the BAL 1.5 column set. Values that come from
 * a data-fair dataset are typed (integers, booleans, dates), so a few of them
 * have to be rewritten to the textual form the BAL validator expects.
 */

export const BAL_FIELDS = [
  'id_ban_commune',
  'id_ban_toponyme',
  'id_ban_adresse',
  'commune_insee',
  'commune_nom',
  'commune_deleguee_insee',
  'commune_deleguee_nom',
  'toponyme',
  'lieudit_complement_nom',
  'numero',
  'suffixe',
  'position',
  'x',
  'y',
  'long',
  'lat',
  'cad_parcelles',
  'source',
  'date_der_maj',
  'certification_commune'
] as const

export type BalField = (typeof BAL_FIELDS)[number]

/** Fields that cannot be derived or defaulted: the dataset must provide them. */
export const HARD_REQUIRED_FIELDS: BalField[] = [
  'id_ban_commune',
  'id_ban_toponyme',
  'commune_insee',
  'commune_nom',
  'toponyme',
  'numero',
  'x',
  'y',
  'long',
  'lat',
  'source'
]

/** The API Dépôt rejects files above 50 MB (checked before the upload). */
export const BAL_FILE_MAX_BYTES = 50 * 1024 * 1024

/**
 * Normalize a commune code to the five-character INSEE form. Datasets often
 * infer a numeric type for this column, which drops leading zeros (`1001`
 * instead of `01001`); Corsica uses `2A`/`2B`.
 */
export const normalizeCommuneCode = (value: unknown): string => {
  const raw = String(value ?? '').trim()
  if (!raw) return ''

  // JSON or CSV numbers can arrive as "22278.0".
  const numeric = raw.replace(/\.0+$/, '')
  if (/^\d+$/.test(numeric)) {
    return numeric.length <= 5 ? numeric.padStart(5, '0') : numeric
  }

  const upper = raw.toUpperCase()
  if (/^2[AB]\d{1,3}$/.test(upper)) {
    return upper.slice(0, 2) + upper.slice(2).padStart(3, '0')
  }
  return upper
}

/** The BAL `date_der_maj` column expects `AAAA-MM-JJ`. */
export const normalizeDate = (value: unknown, fallback: string): string => {
  const raw = String(value ?? '').trim()
  if (!raw) return fallback

  const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/)
  if (iso) return iso[1]

  const french = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (french) return `${french[3]}-${french[2]}-${french[1]}`

  return raw
}

/** The BAL `certification_commune` column expects `1` or `0`. */
export const normalizeCertification = (value: unknown): string => {
  const raw = String(value ?? '').trim().toLowerCase()
  if (['1', 'true', 'oui', 'yes'].includes(raw)) return '1'
  return '0'
}

/** Trim and remove the NUL characters csv-stringify cannot represent. */
export const cleanValue = (value: unknown): string =>
  String(value ?? '').replace(/\0/g, '').trim()
