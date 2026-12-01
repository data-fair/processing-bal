import type { AxiosInstance } from 'axios'
import type { DatasetSchemaField } from './columns.ts'

export interface DatasetSummary {
  id: string
  title?: string
  updatedAt?: string
  finalizedAt?: string
  schema?: DatasetSchemaField[]
}

export const fetchDataset = async (axios: AxiosInstance, datasetId: string): Promise<DatasetSummary> => {
  const res = await axios.get(`api/v1/datasets/${encodeURIComponent(datasetId)}`)
  const dataset = res.data as DatasetSummary
  if (!Array.isArray(dataset?.schema)) {
    throw new Error(`Dataset ${datasetId} has no schema.`)
  }
  return dataset
}

/**
 * Distinct commune codes in the source dataset. The values endpoint is
 * capped at 1000 entries; a BAL deposit is per commune, so a larger count
 * means the dataset should be split or filtered.
 */
export const fetchCommuneCodes = async (
  axios: AxiosInstance,
  datasetId: string,
  column: string
): Promise<string[]> => {
  const res = await axios.get(
    `api/v1/datasets/${encodeURIComponent(datasetId)}/values/${encodeURIComponent(column)}?size=1000`
  )
  const values = Array.isArray(res.data) ? res.data : []
  if (values.length >= 1000) {
    throw new Error(
      `The column "${column}" has at least 1000 distinct values. ` +
      'Split the source dataset or add a filter before depositing one BAL per commune.'
    )
  }

  const codes = values
    .map(value => String(value ?? '').trim())
    .filter(Boolean)
  return [...new Set(codes)]
}
