import { MessageChannel, Worker, receiveMessageOnPort } from 'node:worker_threads'

// Functions.py makes blocking HTTP calls. Node's fetch is async, so a worker thread does
// the fetching while the main thread, which is running Python, waits on a shared flag.

const WORKER = `
const { workerData } = require('node:worker_threads')
const { port, flag } = workerData
const MAX_BYTES = 6 * 1024 * 1024
const HEADERS = {
  'user-agent': 'Mozilla/5.0 (compatible; trafilatura; +https://github.com/adbar/trafilatura)',
  accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'accept-language': 'en',
}
port.on('message', async ({ id, url, timeout }) => {
  let reply
  try {
    if (!/^https?:$/.test(new URL(url).protocol)) throw new Error('protocol')
    const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeout) })
    const chunks = []
    let size = 0
    for await (const chunk of response.body ?? []) {
      size += chunk.length
      if (size > MAX_BYTES) break
      chunks.push(chunk)
    }
    reply = { id, status: response.status, url: response.url, body: new Uint8Array(Buffer.concat(chunks)) }
  } catch (error) {
    reply = { id, error: error?.name === 'TimeoutError' ? 'The request timed out.' : 'The request failed.' }
  }
  port.postMessage(reply)
  Atomics.add(flag, 0, 1)
  Atomics.notify(flag, 0)
})
`

type Reply = { id: number; error?: string; status?: number; url?: string; body?: Uint8Array }

export function createFetchSync() {
  const flag = new Int32Array(new SharedArrayBuffer(4))
  const { port1, port2 } = new MessageChannel()
  const worker = new Worker(WORKER, {
    eval: true,
    workerData: { port: port2, flag },
    transferList: [port2],
  })
  worker.unref()
  port1.unref()
  let lastId = 0

  return (url: string, timeout: number): Reply => {
    const id = ++lastId
    const deadline = Date.now() + timeout + 2000
    port1.postMessage({ id, url, timeout })
    for (;;) {
      const seen = Atomics.load(flag, 0)
      // A reply to an earlier call that already timed out here is skipped.
      let received
      while ((received = receiveMessageOnPort(port1))) {
        if (received.message.id === id) return received.message
      }
      const left = deadline - Date.now()
      if (left <= 0) return { id, error: 'The request timed out.' }
      Atomics.wait(flag, 0, seen, left)
    }
  }
}
