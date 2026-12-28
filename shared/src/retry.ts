export async function retry<T>(what: string, work: () => Promise<T>, seconds = 60): Promise<T> {
  for (let left = seconds; ; left--) {
    try {
      return await work()
    } catch (error) {
      if (left <= 0) throw error
      console.warn(`${what} not ready: ${(error as Error).message}`)
      await sleep(1000)
    }
  }
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
