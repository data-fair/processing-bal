let stopped = false

export const requestStop = (): void => {
  stopped = true
}

export const isStopped = (): boolean => stopped

export const resetStop = (): void => {
  stopped = false
}
