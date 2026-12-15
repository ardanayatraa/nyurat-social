// Posts the Instagram schedule kept in the Nyurat Yuk Studio (tab Sosmed). Run by
// .github/workflows/publish.yml twice an hour:
//   1. asks the Studio which posts are due (GET /api/v1/social/due); the Studio claims them and
//      answers with signed links to their media, valid for two hours;
//   2. publishes each one through the Instagram Graph API;
//   3. reports the result (POST /api/v1/social/report), shown in the Studio.
// Nothing about the schedule is stored in this repository.
//
// Environment:
//   STUDIO_TOKEN                  poster token from Studio → Sosmed → Token poster (secret)
//   STUDIO_URL                    default https://studio.nyuratyuk.com
//   IG_USER_ID, IG_ACCESS_TOKEN   Instagram professional account and its long-lived token (secrets)
//   GRAPH_HOST                    https://graph.instagram.com (default) or https://graph.facebook.com
//   DRY_RUN=1                     only show how many posts are due; claims nothing
//   IG_COLLABORATORS              Instagram usernames invited as collaborators on every post, comma
//                                 separated, at most 3 (repository variable). They accept each invite
//                                 in Instagram; if Instagram refuses the invite, the post goes out without it.
//   ONLY                          post just this one (its folder name in the Studio), even if late
const env = process.env
const STUDIO = (env.STUDIO_URL || 'https://studio.nyuratyuk.com').replace(/\/$/, '')
const HOST = (env.GRAPH_HOST || 'https://graph.instagram.com').replace(/\/$/, '')
const API = `${HOST}/v23.0`
const DRY = env.DRY_RUN === '1' || env.DRY_RUN === 'true'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const COLLABORATORS = (env.IG_COLLABORATORS || '')
  .split(',')
  .map((name) => name.trim().replace(/^@/, ''))
  .filter(Boolean)
  .slice(0, 3)

async function studio(path, init = {}) {
  const res = await fetch(`${STUDIO}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${env.STUDIO_TOKEN}`, ...(init.headers || {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`Studio ${path}: ${res.status} ${data.message || ''}`)
  return data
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

/**
 * Creates the post's container with the collaborator invite; when Instagram refuses the invite
 * (account not eligible, username not found …) the same container is made without it, so the post
 * still goes out on time.
 */
async function container(params) {
  if (COLLABORATORS.length) {
    try {
      return (await graph('POST', `${env.IG_USER_ID}/media`, { ...params, collaborators: JSON.stringify(COLLABORATORS) })).id
    } catch (error) {
      console.warn(`Collaborator invite refused, posting without it: ${error.message}`)
    }
  }
  return (await graph('POST', `${env.IG_USER_ID}/media`, params)).id
}

async function publish(post) {
  let created
  if (post.kind === 'reel') {
    const params = { media_type: 'REELS', video_url: post.media[0], caption: post.caption, share_to_feed: 'true' }
    if (post.cover) params.cover_url = post.cover
    created = await container(params)
    await ready(created, 15)
  } else if (post.media.length === 1) {
    created = await container({ image_url: post.media[0], caption: post.caption })
    await ready(created, 3)
  } else {
    const children = []
    for (const url of post.media) {
      const { id } = await graph('POST', `${env.IG_USER_ID}/media`, { image_url: url, is_carousel_item: 'true' })
      await ready(id, 3)
      children.push(id)
    }
    // Collaborators go on the carousel itself, not on its slides.
    created = await container({ media_type: 'CAROUSEL', children: children.join(','), caption: post.caption })
    await ready(created, 3)
  }
  const { id } = await graph('POST', `${env.IG_USER_ID}/media_publish`, { creation_id: created })
  const permalink = await graph('GET', id, { fields: 'permalink' }).then((d) => d.permalink).catch(() => undefined)
  return { id, permalink }
}

if (!env.STUDIO_TOKEN) throw new Error('The secret STUDIO_TOKEN is not set: copy it from Studio → Sosmed → Token poster.')
const query = new URLSearchParams()
if (DRY) query.set('dry', '1')
if (env.ONLY) query.set('only', env.ONLY)
const { due, next } = await studio(`/api/v1/social/due?${query}`)
// Titles and captions stay out of the public log: only counts and times.
console.log(`${due.length} post(s) due${DRY ? ' (dry run, nothing claimed)' : ''}. Next: ${next ? next.at : 'none'}`)
if (!DRY && due.length && (!env.IG_USER_ID || !env.IG_ACCESS_TOKEN)) throw new Error('IG_USER_ID and IG_ACCESS_TOKEN are required.')
let failed = 0
for (const post of DRY ? [] : due) {
  try {
    const { id, permalink } = await publish(post)
    await studio('/api/v1/social/report', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: post.id, ok: true, mediaId: id, permalink }),
    })
    console.log(`POSTED ${post.at} → ${id}`)
  } catch (error) {
    failed++
    console.error(`FAILED ${post.at}: ${error.message}`)
    await studio('/api/v1/social/report', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: post.id, ok: false, error: error.message.slice(0, 500) }),
    }).catch((e) => console.error(`Could not report to the Studio: ${e.message}`))
  }
}
if (failed) process.exitCode = 1
