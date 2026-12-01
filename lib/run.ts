import { createHash } from 'node:crypto'
import type { ProcessingContext } from '@data-fair/lib-common-types/processings.js'
import type { ProcessingConfig } from '#types/processingConfig/index.ts'
import {
  BAL_FILE_MAX_BYTES,
  type BalField,
  normalizeCommuneCode
} from './bal.ts'
import { resolveColumns } from './columns.ts'
import { fetchCommuneCodes, fetchDataset } from './dataset.ts'
import { exportCommune } from './export.ts'
import {
  createBanClient,
  fileHash,
  isRevisionValid
} from './ban.ts'
import { isStopped, resetStop } from './state.ts'

const isValidCommuneCode = (code: string): boolean =>
  /^(?:\d{5}|2[AB]\d{3})$/.test(code)

const formatBytes = (bytes: number): string =>
  bytes < 1024 * 1024
    ? `${bytes} B`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`

export const run = async (context: ProcessingContext<ProcessingConfig>): Promise<void> => {
  const { processingConfig, secrets, axios, log, processingId } = context
  resetStop()

  const token = secrets?.token
  if (!token) throw new Error('No BAN API token is configured.')

  const datasetId = processingConfig.dataset?.id
  if (!datasetId) throw new Error('No source dataset is configured.')

  await log.step('Reading source dataset')
  const dataset = await fetchDataset(axios, datasetId)
  const schema = dataset.schema ?? []
  const mapping = resolveColumns(schema, {
    communeColumn: processingConfig.communeColumn,
    toponymeColumn: processingConfig.toponymeColumn
  })

  if (mapping.missingRequired.length) {
    const banIds = mapping.missingRequired.filter(field =>
      field === 'id_ban_commune' || field === 'id_ban_toponyme'
    ) as BalField[]
    if (banIds.length) {
      throw new Error(
        `BAL 1.5 requires the BAN identifiers ${banIds.join(' and ')}. ` +
        'The source dataset does not provide them, and BAL 1.4 is not supported by this plugin. ' +
        `Available columns: ${schema.map(field => field.key).join(', ')}`
      )
    }
    throw new Error(
      `The source dataset is missing fields required by BAL 1.5: ${mapping.missingRequired.join(', ')}. ` +
      `Available columns: ${schema.map(field => field.key).join(', ')}`
    )
  }

  const communeColumn = mapping.sources.commune_insee!
  const communeCodes = await fetchCommuneCodes(axios, dataset.id, communeColumn)
  if (!communeCodes.length) {
    throw new Error(`No commune code found in column "${communeColumn}".`)
  }

  const fallbackDate = (dataset.updatedAt ?? dataset.finalizedAt ?? new Date().toISOString()).slice(0, 10)
  const environment = processingConfig.environment ?? 'production'
  const ban = createBanClient(axios, token, environment, log)
  const failures: string[] = []
  let unchanged = 0
  let published = 0
  let pending = 0

  await log.info(
    `Source dataset "${dataset.title ?? dataset.id}": ${communeCodes.length} commune(s), ` +
    `${processingConfig.publish ? 'deposit and publish' : 'deposit without publishing'}.`
  )

  for (let index = 0; index < communeCodes.length; index++) {
    if (isStopped()) {
      await log.warning(`Stop requested: ${communeCodes.length - index} commune(s) were not processed.`)
      break
    }

    const rawCode = communeCodes[index]
    const code = normalizeCommuneCode(rawCode)
    await log.progress('BAL deposit', index + 1, communeCodes.length)

    try {
      if (!isValidCommuneCode(code)) {
        throw new Error(`Invalid commune code "${rawCode}".`)
      }

      const { csv, rows } = await exportCommune({
        axios,
        datasetId: dataset.id,
        mapping,
        rawCommune: rawCode,
        fallbackDate
      })
      const buffer = Buffer.from(csv, 'utf8')
      if (buffer.length > BAL_FILE_MAX_BYTES) {
        throw new Error(
          `The BAL file is ${formatBytes(buffer.length)}, above the 50 MB limit of the API Dépôt.`
        )
      }
      const hash = createHash('sha256').update(buffer).digest('hex')

      const current = await ban.getCurrentRevision(code)
      if (fileHash(current) === hash) {
        unchanged++
        await log.info(`${code}: unchanged (the current revision already matches).`)
        continue
      }

      if (!processingConfig.publish) {
        const pendingRevisions = await ban.getPendingRevisions(code)
        const latestPending = pendingRevisions
          .filter(revision => revision.status !== 'published')
          .sort((a, b) =>
            (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0)
          )[0]
        if (latestPending && fileHash(latestPending) === hash && isRevisionValid(latestPending)) {
          unchanged++
          await log.info(`${code}: unchanged (a valid pending revision already matches).`)
          continue
        }
      }

      const revision = await ban.createRevision(code, {
        nomComplet: processingConfig.contactName,
        organisation: processingConfig.contactOrganisation,
        extras: {
          dataFairDatasetId: dataset.id,
          processingId
        }
      })
      if (!revision?.id) throw new Error('The BAN API did not return a revision id.')

      const uploaded = await ban.uploadFile(revision.id, buffer)
      if (uploaded.hash && uploaded.hash !== hash) {
        await log.warning(
          `${code}: the uploaded file hash differs from the local hash ` +
          `(${uploaded.hash} != ${hash}).`
        )
      }

      const computed = await ban.computeRevision(revision.id)
      if (!isRevisionValid(computed)) {
        const validation = computed.validation
        await log.error(
          `${code}: BAL validation failed ` +
          `(${validation?.format ?? 'unknown format'}, ${validation?.rowsCount ?? rows} rows).`,
          {
            errors: (validation?.errors ?? []).slice(0, 20),
            parseErrors: (validation?.parseErrors ?? []).slice(0, 20),
            warnings: (validation?.warnings ?? []).slice(0, 10)
          }
        )
        failures.push(code)
        continue
      }

      if (isStopped()) {
        await log.warning(
          `${code}: revision ${revision.id} is valid but was left pending (stop requested).`
        )
        pending++
        break
      }

      if (processingConfig.publish) {
        const publishedRevision = await ban.publishRevision(revision.id)
        if (publishedRevision.status !== 'published' || publishedRevision.isCurrent === false) {
          throw new Error(
            `Publication returned status "${publishedRevision.status}" ` +
            `(isCurrent=${String(publishedRevision.isCurrent)}).`
          )
        }
        published++
        await log.info(
          `${code}: published revision ${revision.id} ` +
          `(${computed.validation?.rowsCount ?? rows} rows).`
        )
      } else {
        pending++
        await log.info(
          `${code}: revision ${revision.id} deposited and valid, not published ` +
          `(${computed.validation?.rowsCount ?? rows} rows).`
        )
      }
    } catch (err: any) {
      const extra = err?.response?.data ?? err?.data ?? err?.message ?? String(err)
      await log.error(`${code}: deposit failed.`, extra)
      failures.push(code)
    }
  }

  await log.info(
    `Summary: ${published} published, ${pending} pending, ` +
    `${unchanged} unchanged, ${failures.length} failed.`
  )
  if (failures.length) {
    throw new Error(
      `${failures.length} commune(s) failed: ${failures.join(', ')}. See the run log for details.`
    )
  }
}
