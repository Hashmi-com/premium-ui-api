const $ = (id) => document.getElementById(id)
const form = $('form')
const input = $('question')
const clear = $('clear')
const tiles = $('tiles')
const stage = $('stage')
const live = $('live')

const calm = matchMedia('(prefers-reduced-motion: reduce)')
let current = 0 // Identifies the latest question, so a slow earlier reply is ignored.
let lang = 'curl'

// What the API returns for the first example, shown until something is asked.
let last = {
  question: '18.5 × 24',
  kind: 'math',
  status: 'answered',
  answer: 'The result is 444.',
  source: null,
  detail: { result: '444' },
}

/** Builds an element. Text always goes in as text, never as HTML. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (value !== false && value != null) node.setAttribute(key, value)
  }
  node.append(...children.filter((child) => child != null))
  return node
}

// Same rules as Functions.py, so the right scene appears before the reply does.
const SUM = /^\s*[-+]?\d+(?:\.\d+)?(?:\s*[+\-*/%xX×]\s*[-+]?\d+(?:\.\d+)?)+\s*[?!.]?\s*$/
function guessKind(question) {
  if (SUM.test(question)) return 'math'
  return /\b(weather|temperature|forecast)\b/i.test(question) ? 'weather' : 'search'
}

/* ---------- Scenes ---------- */

function setStage(kind, sky, ...children) {
  stage.className = `stage ${kind}`
  if (sky) stage.dataset.sky = sky
  else delete stage.dataset.sky
  stage.replaceChildren(...children.filter((child) => child != null))
}

function copyButton(text, label = 'Copy') {
  return el('button', { class: 'pill', type: 'button', onclick: (event) => copy(event.currentTarget, text) }, label)
}

async function copy(button, text) {
  const label = button.dataset.label ?? (button.dataset.label = button.textContent)
  try {
    await navigator.clipboard.writeText(text)
    button.textContent = 'Copied'
  } catch {
    button.textContent = 'Couldn’t copy'
  }
  setTimeout(() => (button.textContent = label), 1600)
}

const prettySum = (question) =>
  question.replace(/[?!.\s]+$/, '').replace(/\s*([*xX×/])\s*/g, (_, op) => (op === '/' ? ' ÷ ' : ' × '))

/** Tidies floating-point noise and adds separators; the JSON keeps Python's exact value. */
function prettyNumber(raw) {
  if (/e/i.test(raw)) return raw
  let text = raw
  if (raw.includes('.')) {
    const rounded = String(Number(Number(raw).toPrecision(15)))
    // Only noise such as 0.30000000000000004 gets much shorter; real digits are kept.
    if (!/e/i.test(rounded) && raw.length - rounded.length > 4) text = rounded
  }
  const [whole, fraction] = text.split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',').replace('-', '−')
  return fraction ? `${grouped}.${fraction}` : grouped
}

function skyFor(conditions) {
  if (/thunder|storm|squall|tornado/i.test(conditions)) return 'storm'
  if (/snow|sleet/i.test(conditions)) return 'snow'
  if (/rain|drizzle/i.test(conditions)) return 'rain'
  if (/mist|fog|haze|smoke|dust|sand|ash/i.test(conditions)) return 'mist'
  if (/cloud|overcast/i.test(conditions)) return 'clouds'
  return 'clear'
}

function scenery(sky) {
  const scene = el('div', { class: 'scene', 'aria-hidden': 'true' })
  if (sky === 'clear') scene.append(el('span', { class: 'sun' }))
  else scene.append(el('span', { class: 'cloud' }), el('span', { class: 'cloud' }))
  if (sky === 'rain' || sky === 'storm') scene.append(el('span', { class: 'fall rain' }))
  if (sky === 'snow') scene.append(el('span', { class: 'fall snow' }))
  return scene
}

function showWaiting(kind, question) {
  if (kind === 'math') {
    setStage(kind, null, el('p', { class: 'expression' }, prettySum(question)), el('div', { class: 'ghost sum' }))
  } else if (kind === 'weather') {
    setStage(
      kind, 'clear', scenery('clear'),
      el('p', { class: 'city' }, 'Checking the sky'),
      el('div', { class: 'ghost temp' }), el('div', { class: 'ghost cond' }),
    )
  } else {
    const lines = Array.from({ length: 6 }, (_, n) => el('i', { style: `--n:${n}` }))
    setStage(
      kind, null,
      el('p', { class: 'asked' }, question),
      el('div', { class: 'reading', 'aria-hidden': 'true' }, ...lines),
      el('p', { class: 'waiting' }, 'Searching, then reading the top page'),
    )
  }
}

function showMath({ question, detail }) {
  const result = prettyNumber(detail.result)
  const big = el('p', { class: 'result' }, result)
  big.style.setProperty('--chars', Math.max(result.length, 3))
  setStage(
    'math', null,
    el('p', { class: 'expression' }, prettySum(question)), big,
    el('div', { class: 'stage-actions' }, copyButton(detail.result)),
  )
}

let unit = 'F'
function showWeather({ answer, detail }) {
  const temperature = el('p', { class: 'temperature' })
  const units = el('div', { class: 'units', role: 'group', 'aria-label': 'Temperature unit' })
  const draw = () => {
    const value = unit === 'F' ? detail.temperatureF : ((detail.temperatureF - 32) * 5) / 9
    temperature.textContent = `${Math.round(value)}°`.replace(/^-0°/, '0°').replace('-', '−')
    for (const button of units.children) button.setAttribute('aria-pressed', button.dataset.unit === unit)
  }
  for (const name of ['F', 'C']) {
    units.append(el('button', { type: 'button', 'data-unit': name, onclick: () => { unit = name; draw() } }, `°${name}`))
  }
  draw()
  const sky = skyFor(detail.conditions)
  const conditions = detail.conditions.charAt(0).toUpperCase() + detail.conditions.slice(1)
  setStage(
    'weather', sky, scenery(sky),
    el('p', { class: 'city' }, detail.city), temperature,
    el('p', { class: 'conditions' }, conditions),
    el('div', { class: 'stage-actions' }, units, copyButton(answer)),
  )
}

function webAddress(source) {
  try {
    const url = new URL(source)
    return /^https?:$/.test(url.protocol) ? url : null
  } catch {
    return null
  }
}

function sourceLink(source) {
  const url = webAddress(source)
  if (!url) return null
  const site = url.hostname.replace(/^www\./, '')
  let path = url.pathname
  try { path = decodeURIComponent(path) } catch { /* Keep the encoded path. */ }
  return el(
    'a', { class: 'source', href: url.href, target: '_blank', rel: 'noopener noreferrer' },
    el('span', { class: 'source-initial', 'aria-hidden': 'true' }, site.charAt(0).toUpperCase()),
    el('span', { class: 'source-text' }, el('b', {}, site), path === '/' ? null : el('small', {}, path)),
    el('span', { class: 'sr-only' }, '(opens in a new tab)'),
  )
}

/** Page text can carry footnote markers such as [\[2\]](#cite_note-2). */
const withoutFootnotes = (text) =>
  text.replace(/\[\\?\[[^\]]*\\?\]\]\([^)]*\)/g, '').replace(/\s+([.,;:])/g, '$1').trim()

function showSearch({ question, answer, source }) {
  const text = withoutFootnotes(answer)
  setStage(
    'search', null,
    el('p', { class: 'asked' }, question),
    el('p', { class: text.length > 170 ? 'sentence long' : 'sentence' }, el('mark', {}, text)),
    el('div', { class: 'stage-actions' }, sourceLink(source)),
  )
}

function showNotice(kind, title, detail, ...actions) {
  setStage(
    kind, kind === 'weather' ? 'clouds' : null,
    kind === 'weather' ? scenery('clouds') : null,
    el('p', { class: 'notice' }, title),
    detail ? el('p', { class: 'notice-detail' }, detail) : null,
    actions.some(Boolean) ? el('div', { class: 'stage-actions', style: 'margin-top:0' }, ...actions) : null,
  )
}

function showReply(reply) {
  if (reply.status === 'unavailable') {
    const title = reply.kind === 'weather' ? 'Weather isn’t connected yet.' : 'Web search isn’t connected yet.'
    showNotice(reply.kind, title, reply.answer)
  } else if (reply.status !== 'answered') {
    showNotice(reply.kind, reply.answer, reply.source ? 'You can read the page it found.' : null, sourceLink(reply.source))
  } else if (reply.kind === 'math') showMath(reply)
  else if (reply.kind === 'weather') showWeather(reply)
  else showSearch(reply)
}

/* ---------- Asking ---------- */

let shownSearch = location.search
function setAddress(address) {
  history.pushState(null, '', address)
  shownSearch = location.search
}

/** Morphs the tile for this kind of question into the answer, where the browser can. */
async function openStage(kind, draw) {
  const wasHome = document.body.dataset.view === 'home'
  const change = () => {
    for (const tile of tiles.children) tile.style.viewTransitionName = ''
    document.body.dataset.view = 'answer'
    stage.hidden = false
    clear.hidden = false
    draw()
  }
  if (!wasHome || !document.startViewTransition || calm.matches) return change()
  tiles.querySelector(`[data-kind="${kind}"]`).style.viewTransitionName = 'card'
  const transition = document.startViewTransition(() => {
    change()
    stage.style.viewTransitionName = 'card'
  })
  transition.finished.catch(() => {}).finally(() => (stage.style.viewTransitionName = ''))
  transition.ready.catch(() => {})
  await transition.updateCallbackDone
}

async function ask(question, { remember = true } = {}) {
  question = question.replace(/\s+/g, ' ').trim()
  if (!question) return input.focus()
  const turn = ++current
  input.value = question
  document.title = `${question} · Final Answer`
  if (remember) setAddress(`/?q=${encodeURIComponent(question)}`)
  window.scrollTo({ top: 0 })
  stage.setAttribute('aria-busy', 'true')
  live.textContent = 'Working on it'

  const kind = guessKind(question)
  const pending = fetch(`/api/ask?q=${encodeURIComponent(question)}`, { headers: { accept: 'application/json' } })
    .then(async (response) => ({ code: response.status, body: await response.json().catch(() => null) }))
    .catch(() => null)
  await openStage(kind, () => showWaiting(kind, question))
  const reply = await pending
  if (turn !== current) return

  stage.removeAttribute('aria-busy')
  if (reply?.body?.status) {
    last = reply.body
    showReply(last)
    showExample()
    live.textContent = withoutFootnotes(last.answer)
    return
  }
  const message =
    reply?.code === 429 ? 'That’s a lot of questions. Wait a minute, then try again.'
    : reply?.code === 400 && reply.body?.error ? reply.body.error
    : 'That didn’t go through.'
  showNotice(kind, message, null,
    el('button', { class: 'pill', type: 'button', onclick: () => ask(question, { remember: false }) }, 'Try again'))
  live.textContent = message
}

function goHome({ remember = true } = {}) {
  current++
  const change = () => {
    document.body.dataset.view = 'home'
    stage.hidden = true
    clear.hidden = true
    stage.replaceChildren()
  }
  input.value = ''
  live.textContent = ''
  document.title = 'Final Answer'
  if (remember) setAddress('/')
  if (document.startViewTransition && !calm.matches) document.startViewTransition(change).ready.catch(() => {})
  else change()
  if (remember) input.focus({ preventScroll: true })
}

form.addEventListener('submit', (event) => {
  event.preventDefault()
  input.blur() // Puts the phone keyboard away so the answer is visible.
  ask(input.value)
})
clear.addEventListener('click', () => goHome())
document.querySelector('[data-home]').addEventListener('click', (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return
  event.preventDefault()
  window.scrollTo({ top: 0 })
  if (document.body.dataset.view === 'answer') goHome()
})
tiles.addEventListener('click', (event) => {
  const tile = event.target.closest('[data-ask]')
  if (tile) ask(tile.dataset.ask)
})

function readAddress() {
  const question = new URLSearchParams(location.search).get('q')
  if (question?.trim()) ask(question.slice(0, 300), { remember: false })
  else if (document.body.dataset.view === 'answer') goHome({ remember: false })
}
addEventListener('popstate', () => {
  // Following the #api link also fires popstate, without a new question.
  if (location.search === shownSearch) return
  shownSearch = location.search
  readAddress()
})

/* ---------- API example ---------- */

function requestExample(question) {
  const url = `${location.origin}/api/ask`
  if (lang === 'curl') return `curl -G ${url} \\\n  --data-urlencode '${`q=${question}`.replaceAll("'", `'\\''`)}'`
  const text = JSON.stringify(question)
  if (lang === 'js') {
    return `const response = await fetch('${url}', {\n  method: 'POST',\n  body: JSON.stringify({\n    question: ${text},\n  }),\n})\nconst { answer } = await response.json()`
  }
  return `import requests\n\nresponse = requests.get(\n    "${url}",\n    params={"q": ${text}},\n)\nprint(response.json()["answer"])`
}

function showExample() {
  $('request').firstElementChild.textContent = requestExample(last.question)
  const json = JSON.stringify(last, null, 2)
  const parts = []
  let from = 0
  for (const match of json.matchAll(/("(?:\\.|[^"\\])*")(:?)|\b(?:null|true|false)\b|-?\d+(?:\.\d+)?/g)) {
    const type = match[2] ? 'key' : match[1] ? 'string' : 'other'
    parts.push(json.slice(from, match.index), el('span', { class: `tok-${type}` }, match[0]))
    from = match.index + match[0].length
  }
  $('response').firstElementChild.replaceChildren(...parts, json.slice(from))
}

const tabs = [...document.querySelectorAll('[role=tab]')]
function chooseTab(tab) {
  for (const item of tabs) {
    item.setAttribute('aria-selected', item === tab)
    item.tabIndex = item === tab ? 0 : -1
  }
  lang = tab.dataset.lang
  $('request').setAttribute('aria-labelledby', tab.id)
  showExample()
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => chooseTab(tab))
  tab.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!step) return
    const next = tabs[(index + step + tabs.length) % tabs.length]
    chooseTab(next)
    next.focus()
  })
})
$('copy-request').addEventListener('click', (event) =>
  copy(event.currentTarget, $('request').textContent))

showExample()
if (new URLSearchParams(location.search).get('q')) readAddress()
else if (matchMedia('(hover: hover)').matches) input.focus({ preventScroll: true })
