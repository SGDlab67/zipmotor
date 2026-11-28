// Read-only devnet access: raw JSON-RPC getAccountInfo, a tiny base58 encoder, and the Config decoder.

export const PROGRAM_ID = 'EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq'
export const CONFIG_PDA = '9ezwCXBuXDFtnEZAx4bKYSFBvJJmuuKqvwtSN8qwXcVs'
export const RPC_URL = 'https://api.devnet.solana.com'

// First 8 bytes of a Config account (from the generated client, accounts/config.ts).
export const CONFIG_DISCRIMINATOR = [155, 12, 170, 224, 30, 250, 204, 130]
export const CONFIG_SIZE = 69 // 8 + 32 + 8 + 8 + 4 + 8 + 1, see state.rs

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

export function base58(bytes) {
  const digits = [] // little-endian base58 digits
  for (const byte of bytes) {
    let carry = byte
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i] * 256
      digits[i] = carry % 58
      carry = Math.floor(carry / 58)
    }
    while (carry > 0) {
      digits.push(carry % 58)
      carry = Math.floor(carry / 58)
    }
  }
  let out = ''
  for (const byte of bytes) {
    if (byte !== 0) break
    out += '1' // one '1' per leading zero byte
  }
  for (let i = digits.length - 1; i >= 0; i--) out += ALPHABET[digits[i]]
  return out
}

export function fromBase64(b64) {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

// Layout of state.rs Config: discriminator, admin, min_period i64, min_grace i64, max_installments u32, offer_ttl i64, bump u8.
export function decodeConfig(bytes) {
  if (bytes.length !== CONFIG_SIZE) throw new Error(`Config is ${bytes.length} bytes, expected ${CONFIG_SIZE}.`)
  if (!CONFIG_DISCRIMINATOR.every((b, i) => bytes[i] === b))
    throw new Error('The discriminator is not a Config account.')
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return {
    admin: base58(bytes.subarray(8, 40)),
    minPeriodSecs: v.getBigInt64(40, true),
    minGraceSecs: v.getBigInt64(48, true),
    maxInstallments: v.getUint32(56, true),
    offerTtlSecs: v.getBigInt64(60, true),
    bump: v.getUint8(68),
  }
}

export async function getAccountInfo(address, { signal } = {}) {
  const res = await fetch(RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getAccountInfo',
      params: [address, { encoding: 'base64' }],
    }),
    signal,
  })
  if (res.status === 429) throw new Error('The public devnet RPC is rate limiting this browser (HTTP 429).')
  if (!res.ok) throw new Error(`The devnet RPC answered HTTP ${res.status}.`)
  const json = await res.json()
  if (json.error) throw new Error(`RPC error: ${json.error.message}`)
  const v = json.result.value
  const slot = json.result.context.slot
  if (!v) return { slot, account: null }
  return { slot, account: { executable: v.executable, owner: v.owner, data: fromBase64(v.data[0]) } }
}
