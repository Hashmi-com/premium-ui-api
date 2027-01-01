import { existsSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { loadPyodide } from 'pyodide'
import { createFetchSync } from './http-bridge.ts'

export type Place = { city?: string; state?: string; country?: string }

export type Answer = {
  question: string
  kind: 'math' | 'weather' | 'search'
  status: 'answered' | 'unanswered' | 'unavailable'
  answer: string
  source: string | null
  detail: null | { result: string } | { city: string; conditions: string; temperatureF: number }
}

type Ask = (question: string, placeJson: string) => string

let booting: Promise<Ask> | undefined

function pythonDirectory() {
  const roots = [process.env.LAMBDA_TASK_ROOT, process.cwd()]
  for (const root of roots) {
    if (root && existsSync(join(root, 'python/Functions.py'))) return join(root, 'python')
  }
  throw new Error('The python directory is missing from the function bundle.')
}

async function boot(env: Record<string, string>): Promise<Ask> {
  const directory = pythonDirectory()
  const python = await loadPyodide({ env: { HOME: '/home/pyodide', ...env } })

  python.FS.mkdirTree('/app/host')
  const copy = async (name: string) =>
    python.FS.writeFile(`/app/${name}`, await readFile(join(directory, name)))
  const hostFiles = (await readdir(join(directory, 'host'))).filter((name) => name.endsWith('.py'))
  await Promise.all([
    copy('Functions.py'),
    copy('bridge.py'),
    copy('site-packages.zip'),
    ...hostFiles.map((name) => copy(`host/${name}`)),
  ])

  python.registerJsModule('_host', { fetchSync: createFetchSync() })
  python.runPython("import sys; sys.path[:0] = ['/app/host', '/app']")
  return python.pyimport('bridge').ask as Ask
}

/** Starts Python once per function instance; later requests reuse it. */
export async function askPython(question: string, place: Place, env: Record<string, string>) {
  booting ??= boot(env).catch((error) => {
    booting = undefined
    throw error
  })
  const ask = await booting
  return JSON.parse(ask(question, JSON.stringify(place))) as Answer
}
