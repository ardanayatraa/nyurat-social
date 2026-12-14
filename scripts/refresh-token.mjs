// Instagram long-lived tokens last 60 days; refreshing one (it must be at least 24 hours old) starts a
// new 60 days. Prints the expiry and writes the new token to $TOKEN_FILE so the workflow can store it.
//   IG_ACCESS_TOKEN required. Only for Instagram Login tokens (graph.instagram.com).
import { writeFileSync } from 'node:fs'

const token = process.env.IG_ACCESS_TOKEN
if (!token) throw new Error('IG_ACCESS_TOKEN is not set')
const url = new URL('https://graph.instagram.com/refresh_access_token')
url.search = new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: token })
const res = await fetch(url)
const data = await res.json()
if (!res.ok || !data.access_token) throw new Error(`refresh failed: ${res.status} ${data.error?.message || JSON.stringify(data)}`)
const days = Math.round(data.expires_in / 86400)
console.log(`Token refreshed, valid for ${days} more days.`)
if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${data.access_token}`)
if (process.env.TOKEN_FILE) writeFileSync(process.env.TOKEN_FILE, data.access_token, { mode: 0o600 })
