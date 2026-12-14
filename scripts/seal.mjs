// Seals the plain posts made by marketing/_shared/build_autopost.py into vault/ (see vault.mjs).
//   VAULT_PASSWORD=… node scripts/seal.mjs <plain folder>
// A post whose files did not change keeps its sealed file, so the repository only grows when
// something changed. Posts no longer in the schedule are removed from the vault.
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deriveKey, open, pack, seal } from './vault.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const plain = resolve(process.argv[2] || '')
const password = process.env.VAULT_PASSWORD || process.env.NYURAT_VAULT_PASSWORD
if (!process.argv[2] || !existsSync(join(plain, 'schedule.json'))) throw new Error('usage: node scripts/seal.mjs <folder with schedule.json and media/>')
if (!password) throw new Error('Set VAULT_PASSWORD (the same password as the Actions secret).')

const vault = join(root, 'vault')
mkdirSync(vault, { recursive: true })
const keyPath = join(vault, 'key.json')
if (!existsSync(keyPath)) writeFileSync(keyPath, JSON.stringify({ salt: randomBytes(16).toString('base64'), iterations: 310000 }, null, 1) + '\n')
const key = await deriveKey(password, JSON.parse(readFileSync(keyPath, 'utf8')))

// What was sealed before (to keep unchanged posts as they are). A wrong password stops here.
const schedulePath = join(vault, 'schedule.bin')
const before = existsSync(schedulePath) ? JSON.parse((await open(key, readFileSync(schedulePath))).toString('utf8')) : { posts: [] }
const hashes = new Map(before.posts.map((post) => [post.id, post.hash]))

const idOf = (at) => createHash('sha256').update(`nyurat:${at}`).digest('hex').slice(0, 16)
const posts = []
let written = 0
for (const entry of JSON.parse(readFileSync(join(plain, 'schedule.json'), 'utf8'))) {
  const folder = join(plain, 'media', entry.folder)
  const names = [...entry.files, ...(entry.cover ? [entry.cover] : [])]
  const files = names.map((name) => ({ name, bytes: readFileSync(join(folder, name)) }))
  const caption = readFileSync(join(folder, 'caption.txt'), 'utf8').trim()
  const bundle = pack(files)
  const hash = createHash('sha256').update(bundle).digest('hex')
  const id = idOf(entry.at)
  const target = join(vault, `${id}.bin`)
  if (hashes.get(id) !== hash || !existsSync(target)) {
    writeFileSync(target, await seal(key, bundle))
    written++
  }
  const thumbPath = join(folder, 'thumb.jpg')
  const thumb = existsSync(thumbPath) ? `data:image/jpeg;base64,${readFileSync(thumbPath).toString('base64')}` : ''
  posts.push({ id, at: entry.at, kind: entry.kind, title: entry.title, caption, files: entry.files, cover: entry.cover || '', thumb, hash })
}
posts.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
writeFileSync(schedulePath, await seal(key, Buffer.from(JSON.stringify({ version: 1, posts }))))

const keep = new Set(['key.json', 'schedule.bin', ...posts.map((post) => `${post.id}.bin`)])
let removed = 0
for (const name of readdirSync(vault)) if (!keep.has(name)) { rmSync(join(vault, name)); removed++ }
console.log(`${posts.length} posts sealed in vault/ (${written} written, ${posts.length - written} unchanged, ${removed} removed)`)
