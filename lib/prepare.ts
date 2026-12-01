import type { PrepareFunction } from '@data-fair/lib-common-types/processings.js'
import type { ProcessingConfig } from '#types/processingConfig/index.ts'

/**
 * Move the BAN API token to the secrets store and replace it with a mask in
 * the config. An emptied token removes the stored secret.
 */
const prepare: PrepareFunction<ProcessingConfig> = async ({ processingConfig, secrets }) => {
  if (!processingConfig.dataset?.id) {
    throw new Error('Source dataset is required.')
  }

  if (processingConfig.token && processingConfig.token !== '********') {
    secrets.token = processingConfig.token
    processingConfig.token = '********'
  } else if (!processingConfig.token && secrets.token) {
    delete secrets.token
  }

  if (!processingConfig.token && !secrets.token) {
    throw new Error('BAN API token is required.')
  }

  return { processingConfig, secrets }
}

export default prepare
