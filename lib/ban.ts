import type { AxiosInstance } from 'axios'
import type { LogFunctions } from '@data-fair/lib-common-types/processings.js'

const BASE_URLS = {
  production: 'https://plateforme-bal.adresse.data.gouv.fr/api-depot',
  demo: 'https://plateforme-bal.adresse.data.gouv.fr/api-depot-demo'
} as const

export type BanEnvironment = keyof typeof BASE_URLS

export interface BanRevisionFile {
  id?: string
  type?: string
  hash?: string
  size?: number
}

export interface BanValidation {
  valid?: boolean
  format?: string
  errors?: string[]
  warnings?: string[]
  parseErrors?: unknown[]
  rowsCount?: number
}

export interface BanRevision {
  id: string
  codeCommune?: string
  clientId?: string
  status?: 'pending' | 'published'
  isReady?: boolean
  isCurrent?: boolean
  createdAt?: string
  publishedAt?: string | null
  validation?: BanValidation | null
  files?: BanRevisionFile[] | BanRevisionFile | null
}

export interface RevisionContext {
  nomComplet?: string
  organisation?: string
  extras?: Record<string, unknown>
}

export interface BanClient {
  getCurrentRevision: (codeCommune: string) => Promise<BanRevision | null>
  getPendingRevisions: (codeCommune: string) => Promise<BanRevision[]>
  createRevision: (codeCommune: string, context: RevisionContext) => Promise<BanRevision>
  uploadFile: (revisionId: string, csv: Buffer) => Promise<BanRevisionFile>
  computeRevision: (revisionId: string) => Promise<BanRevision>
  publishRevision: (revisionId: string) => Promise<BanRevision>
}

export const statusOf = (err: any): number | undefined =>
  err?.status ?? err?.response?.status

const revisionFiles = (revision: BanRevision): BanRevisionFile[] => {
  if (Array.isArray(revision.files)) return revision.files
  if (revision.files) return [revision.files]
  return []
}

/** Hash of the BAL file attached to a revision, if any. */
export const fileHash = (revision: BanRevision | null): string | undefined =>
  revision
    ? revisionFiles(revision).find(file => file.type === 'bal')?.hash
    : undefined

/** True when the revision was validated and can be published. */
export const isRevisionValid = (revision: BanRevision): boolean =>
  revision.validation?.valid === true && revision.isReady !== false

/** Retry a BAN POST on 429. POSTs are not retried by the worker's axios. */
const withRetry429 = async <T>(fn: () => Promise<T>, log: LogFunctions): Promise<T> => {
  const retries = 3
  const delayMs = 10000
  let attempt = 0
  while (true) {
    try {
      return await fn()
    } catch (err: any) {
      if (statusOf(err) !== 429 || attempt >= retries) throw err
      attempt++
      await log.warning(
        `BAN API rate limit reached, retrying in ${delayMs / 1000}s (${attempt}/${retries})`
      )
      await new Promise(resolve => setTimeout(resolve, delayMs))
    }
  }
}

export const createBanClient = (
  axios: AxiosInstance,
  token: string,
  environment: BanEnvironment,
  log: LogFunctions
): BanClient => {
  const baseURL = BASE_URLS[environment]
  if (!baseURL) throw new Error(`Unknown BAN environment "${environment}".`)

  const headers = { Authorization: `Token ${token}` }
  const requestConfig = {
    headers,
    // the API Dépôt is external to data-fair: allow its CDN redirects and give
    // the upload enough time on large commune files.
    maxRedirects: 5,
    timeout: 60000
  }

  return {
    getCurrentRevision: async (codeCommune) => {
      try {
        const res = await axios.get(
          `${baseURL}/communes/${encodeURIComponent(codeCommune)}/current-revision`,
          requestConfig
        )
        return res.data as BanRevision
      } catch (err: any) {
        if (statusOf(err) === 404) return null
        throw err
      }
    },

    getPendingRevisions: async (codeCommune) => {
      const res = await axios.get(
        `${baseURL}/communes/${encodeURIComponent(codeCommune)}/revisions?status=pending`,
        requestConfig
      )
      return Array.isArray(res.data) ? res.data as BanRevision[] : []
    },

    createRevision: (codeCommune, context) =>
      withRetry429(async () => {
        const res = await axios.post(
          `${baseURL}/communes/${encodeURIComponent(codeCommune)}/revisions`,
          { context },
          requestConfig
        )
        return res.data as BanRevision
      }, log),

    uploadFile: async (revisionId, csv) => {
      const res = await axios.put(
        `${baseURL}/revisions/${encodeURIComponent(revisionId)}/files/bal`,
        csv,
        {
          ...requestConfig,
          timeout: 120000,
          maxBodyLength: Infinity,
          maxContentLength: Infinity,
          headers: {
            ...headers,
            'Content-Type': 'text/csv',
            'Content-Length': String(csv.length)
          }
        }
      )
      return res.data as BanRevisionFile
    },

    computeRevision: (revisionId) =>
      withRetry429(async () => {
        const res = await axios.post(
          `${baseURL}/revisions/${encodeURIComponent(revisionId)}/compute`,
          undefined,
          requestConfig
        )
        return res.data as BanRevision
      }, log),

    publishRevision: (revisionId) =>
      withRetry429(async () => {
        const res = await axios.post(
          `${baseURL}/revisions/${encodeURIComponent(revisionId)}/publish`,
          undefined,
          requestConfig
        )
        return res.data as BanRevision
      }, log)
  }
}
