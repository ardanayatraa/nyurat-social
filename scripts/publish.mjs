// Publishes the scheduled Instagram posts from the encrypted vault (see vault.mjs). Runs from
// GitHub Actions (.github/workflows/publish.yml) in three steps:
//
//   node scripts/publish.mjs site      _site/ with only the public pages (index, jadwal, the sealed
//                                      schedule): what GitHub Pages serves between posts
//   node scripts/publish.mjs prepare   opens the schedule; for posts that are due, opens their files
//                                      into _site/m/<random>/<post>/ so Instagram can fetch them once
//                                      Pages is deployed; writes deploy/token/ids to GITHUB_OUTPUT
//   node scripts/publish.mjs post      posts them (DUE_TOKEN, DUE_IDS from prepare) and records each
//                                      one in state/posted.json
//
// Environment:
//   VAULT_PASSWORD                opens the vault (secret)
//   IG_USER_ID, IG_ACCESS_TOKEN   Instagram professional account and its long-lived token (secrets)
//   MEDIA_BASE_URL                e.g. https://<user>.github.io/<repo>  (no trailing slash)
//   GRAPH_HOST                    https://graph.instagram.com (default) or https://graph.facebook.com
//   DRY_RUN=1                     only print what would be posted
//   MAX_LATE_HOURS                posts older than this are skipped, not posted late (default 6)
//   ONLY_AT                       post just this schedule entry ("at" value), e.g. for a manual retry
import { randomBytes } from 'node:crypto'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deriveKey, open, unpack } from './vault.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const site = join(root, '_site')
const env = process.env
const mode = process.argv[2]
const HOST = (env.GRAPH_HOST || 'https://graph.instagram.com').replace(/\/$/, '')
const API = `${HOST}/v23.0`
const BASE = (env.MEDIA_BASE_URL || '').replace(/\/$/, '')
const DRY = env.DRY_RUN === '1' || env.DRY_RUN === 'true'
const MAX_LATE = Number(env.MAX_LATE_HOURS || 6) * 3600_000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const output = (name, value) => { if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${name}=${value}\n`) }

const statePath = join(root, 'state', 'posted.json')
const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {}
const save = () => writeFileSync(statePath, JSON.stringify(state, null, 1) + '\n')

/** The public part of the site: nothing in it says what will be posted. */
function buildSite() {
  rmSync(site, { recursive: true, force: true })
  mkdirSync(join(site, 'vault'), { recursive: true })
  for (const file of ['index.html', 'jadwal.html', 'robots.txt', '.nojekyll']) copyFileSync(join(root, file), join(site, file))
  for (const file of ['key.json', 'schedule.bin']) copyFileSync(join(root, 'vault', file), join(site, 'vault', file))
}

async function openVault() {
  if (!env.VAULT_PASSWORD) throw new Error('The secret VAULT_PASSWORD is not set (Settings → Secrets and variables → Actions).')
  const key = await deriveKey(env.VAULT_PASSWORD, JSON.parse(readFileSync(join(root, 'vault', 'key.json'), 'utf8')))
  const { posts } = JSON.parse((await open(key, readFileSync(join(root, 'vault', 'schedule.bin')))).toString('utf8'))
  return { key, posts }
}

async function graph(method, path, params = {}) {
  const url = new URL(`${API}/${path}`)
  const body = new URLSearchParams({ ...params, access_token: env.IG_ACCESS_TOKEN })
  const res = method === 'GET' ? await fetch(`${url}?${body}`) : await fetch(url, { method, body })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.error) throw new Error(`${method} ${path}: ${res.status} ${data.error?.message || JSON.stringify(data)}`)
  return data
}

/** Waits until Instagram has fetched and processed a container (videos take a while). */
async function ready(id, minutes = 10) {
  const until = Date.now() + minutes * 60_000
  while (Date.now() < until) {
    const { status_code, status } = await graph('GET', id, { fields: 'status_code,status' })
    if (status_code === 'FINISHED') return
    if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new Error(`container ${id}: ${status_code} ${status || ''}`)
    await sleep(5000)
  }
  throw new Error(`container ${id}: still processing after ${minutes} minutes`)
}

/** Pages can take a moment after deploying before every file answers. */
async function reachable(url, minutes = 4) {
  const until = Date.now() + minutes * 60_000
  for (;;) {
    const res = await fetch(url, { method: 'HEAD' }).catch(() => null)
    if (res?.ok) return
    if (Date.now() > until) throw new Error(`${url} answers ${res?.status ?? 'nothing'}; GitHub Pages did not serve it in time`)
    await sleep(10_000)
  }
}

async function publish(post, base) {
  const media = (file) => `${base}/${post.id}/${file}`
  for (const file of [...post.files, ...(post.cover ? [post.cover] : [])]) await reachable(media(file))
  let container
  if (post.kind === 'reel') {
    const params = { media_type: 'REELS', video_url: media(post.files[0]), caption: post.caption, share_to_feed: 'true' }
    if (post.cover) params.cover_url = media(post.cover)
    container = (await graph('POST', `${env.IG_USER_ID}/media`, params)).id
    await ready(container, 15)
  } else {
    const children = []
    for (const file of post.files) {
      const { id } = await graph('POST', `${env.IG_USER_ID}/media`, { image_url: media(file), is_carousel_item: 'true' })
      await ready(id, 3)
      children.push(id)
    }
    container = children.length === 1
      ? (await graph('POST', `${env.IG_USER_ID}/media`, { image_url: media(post.files[0]), caption: post.caption })).id
      : (await graph('POST', `${env.IG_USER_ID}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption: post.caption })).id
    await ready(container, 3)
  }
  const { id } = await graph('POST', `${env.IG_USER_ID}/media_publish`, { creation_id: container })
  return id
}

if (mode === 'site') {
  buildSite()
  console.log('Public site written to _site/.')
} else if (mode === 'prepare') {
  const { key, posts } = await openVault()
  const now = Date.now()
  const due = []
  for (const post of posts) {
    if (state[post.at]) continue
    if (env.ONLY_AT && post.at !== env.ONLY_AT) continue
    const at = Date.parse(post.at)
    if (at > now) continue
    if (!env.ONLY_AT && now - at > MAX_LATE) {
      console.warn(`SKIPPED (too late, ${Math.round((now - at) / 3600_000)} h): ${post.at} ${post.title}`)
      if (!DRY) { state[post.at] = { skipped: new Date().toISOString() }; save() }
      continue
    }
    due.push(post)
  }
  // Titles stay out of the public log until a post is due; the schedule page shows them with the password.
  for (const post of due) console.log(`${DRY ? 'WOULD POST' : 'DUE'} ${post.at} ${post.kind} "${post.title}" (${post.files.length} file)`)
  const next = posts.find((post) => !state[post.at] && Date.parse(post.at) > now)
  console.log(next ? `Next post: ${next.at}` : 'Nothing left in the schedule.')
  if (DRY || !due.length) {
    output('deploy', 'false')
  } else {
    buildSite()
    const token = randomBytes(16).toString('hex')
    for (const post of due) {
      const dir = join(site, 'm', token, post.id)
      mkdirSync(dir, { recursive: true })
      for (const file of unpack(await open(key, readFileSync(join(root, 'vault', `${post.id}.bin`))))) writeFileSync(join(dir, file.name), file.bytes)
    }
    output('deploy', 'true')
    output('token', token)
    output('ids', due.map((post) => post.id).join(','))
  }
} else if (mode === 'post') {
  if (!env.IG_USER_ID || !env.IG_ACCESS_TOKEN || !BASE || !env.DUE_TOKEN) throw new Error('IG_USER_ID, IG_ACCESS_TOKEN, MEDIA_BASE_URL and DUE_TOKEN are required.')
  const { posts } = await openVault()
  const ids = new Set((env.DUE_IDS || '').split(',').filter(Boolean))
  let failed = 0
  for (const post of posts.filter((entry) => ids.has(entry.id) && !state[entry.at])) {
    try {
      const id = await publish(post, `${BASE}/m/${env.DUE_TOKEN}`)
      console.log(`POSTED ${post.at} ${post.title} → ${id}`)
      state[post.at] = { posted: new Date().toISOString(), id, title: post.title }
      save()
    } catch (error) {
      failed++
      console.error(`FAILED ${post.at} ${post.title}: ${error.message}`)
    }
  }
  if (failed) process.exit(1)
} else {
  throw new Error('usage: node scripts/publish.mjs site | prepare | post')
}
