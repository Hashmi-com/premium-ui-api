import type { Config, Context } from '@netlify/functions'
import { askPython } from '../../server/python.ts'

const MAX_LENGTH = 300
const KEYS = ['SERPAPI_KEY', 'OPENWEATHERMAP_API_KEY']

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } })

async function readQuestion(request: Request) {
  if (request.method === 'GET') return new URL(request.url).searchParams.get('q')
  const body = await request.json().catch(() => null)
  return body && typeof body === 'object' ? (body as { question?: unknown }).question : null
}

export default async (request: Request, context: Context) => {
  const raw = await readQuestion(request)
  const question = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : ''
  if (!question) return reply({ error: 'Please enter a question.' }, 400)
  if (question.length > MAX_LENGTH) {
    return reply({ error: `Questions can be up to ${MAX_LENGTH} characters.` }, 400)
  }

  const env: Record<string, string> = {}
  for (const key of KEYS) {
    const value = Netlify.env.get(key)
    if (value) env[key] = value
  }
  const place = {
    city: context.geo?.city,
    state: context.geo?.subdivision?.name,
    country: context.geo?.country?.name,
  }

  try {
    const answer = await askPython(question, place, env)
    return reply(answer, answer.status === 'unavailable' ? 503 : 200)
  } catch (error) {
    // The stack includes Pyodide's minified source, so only the last line is useful.
    const message = error instanceof Error ? error.message.trim().split('\n').at(-1) : 'unknown'
    console.error('Python failed:', message)
    return reply({ error: 'The answer could not be worked out. Please try again.' }, 500)
  }
}

export const config: Config = {
  path: '/api/ask',
  method: ['GET', 'POST'],
  // Every web question spends search credit, so one caller can't drain it.
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
}
