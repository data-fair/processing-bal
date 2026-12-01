import type { PrepareFunction, RunFunction } from '@data-fair/lib-common-types/processings.js'
import type { ProcessingConfig } from './types/processingConfig/index.ts'

/**
 * Prepare the processing config when it is saved: move the BAN API token to
 * the secrets store.
 */
export const prepare: PrepareFunction<ProcessingConfig> = async (context) => {
  const prepare = (await import('./lib/prepare.ts')).default
  return prepare(context)
}

/**
 * Execute the processing: export one BAL per distinct commune code and deposit
 * it through the BAN API Dépôt.
 */
export const run: RunFunction<ProcessingConfig> = async (context) => {
  const { run } = await import('./lib/run.ts')
  return run(context)
}

/**
 * Interrupt the processing between two communes. A commune already being
 * deposited is finished, so an interrupted run never publishes a truncated BAL.
 */
export const stop = async () => {
  const { requestStop } = await import('./lib/state.ts')
  requestStop()
}
