// The vault: every post (caption, slides, video) and the schedule itself are stored encrypted, so
// the public repository and GitHub Pages show nothing before it is posted. One password opens it:
// the secret VAULT_PASSWORD in Actions, and the schedule page (jadwal.html) asks for the same one.
//
// Key:   PBKDF2-SHA256(password, vault/key.json salt, iterations) → AES-256-GCM
// File:  "NYV1" | 12-byte IV | ciphertext with tag
// Post:  a bundle of files: 4-byte header length | JSON header [{ name, size }] | the bytes in order
// Same code as jadwal.html uses in the browser (Web Crypto), so either side opens what the other sealed.
const MAGIC = new TextEncoder().encode('NYV1')
const subtle = globalThis.crypto.subtle

export async function deriveKey(password, { salt, iterations }) {
  if (!password) throw new Error('VAULT_PASSWORD is empty.')
  const base = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: Buffer.from(salt, 'base64'), iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function seal(key, bytes) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
  const body = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes))
  return Buffer.concat([MAGIC, iv, body])
}

export async function open(key, bytes) {
  const data = new Uint8Array(bytes)
  if (data.length < 32 || !MAGIC.every((byte, i) => data[i] === byte)) throw new Error('not a vault file')
  try {
    return Buffer.from(await subtle.decrypt({ name: 'AES-GCM', iv: data.slice(4, 16) }, key, data.slice(16)))
  } catch {
    throw new Error('wrong password (or a damaged vault file)')
  }
}

/** [{ name, bytes }] → one buffer. */
export function pack(files) {
  const header = Buffer.from(JSON.stringify(files.map((file) => ({ name: file.name, size: file.bytes.length }))))
  const length = Buffer.alloc(4)
  length.writeUInt32BE(header.length)
  return Buffer.concat([length, header, ...files.map((file) => file.bytes)])
}

/** The reverse of pack. */
export function unpack(buffer) {
  const length = buffer.readUInt32BE(0)
  const header = JSON.parse(buffer.subarray(4, 4 + length).toString('utf8'))
  let offset = 4 + length
  return header.map(({ name, size }) => {
    if (!/^[\w.-]+$/.test(name)) throw new Error(`bad file name in bundle: ${name}`)
    const bytes = buffer.subarray(offset, offset + size)
    offset += size
    return { name, bytes }
  })
}
