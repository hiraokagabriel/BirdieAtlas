import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

// Hash do PIN por perfil (tenants.admin_pin_hash): scrypt com sal, formato `scrypt$N$r$p$<sal>$<hash>` em base64url.
const scryptAsync = promisify(scrypt) as (
  pin: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number },
) => Promise<Buffer>
const N = 16384
const R = 8
const P = 1
const KEY_LENGTH = 32

export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16)
  const hash = await scryptAsync(pin, salt, KEY_LENGTH, { N, r: R, p: P })
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${hash.toString('base64url')}`
}

/** Compara em tempo constante. Hash malformado ou de outro algoritmo é `false`, sem lançar. */
export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const match = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/.exec(stored)
  if (!match) return false
  const [, n, r, p, salt, hash] = match
  // Só os parâmetros que este código grava: um hash com N enorme travaria a API.
  if (Number(n) !== N || Number(r) !== R || Number(p) !== P || !salt || !hash) return false
  const expected = Buffer.from(hash, 'base64url')
  if (expected.length !== KEY_LENGTH) return false
  const actual = await scryptAsync(pin, Buffer.from(salt, 'base64url'), KEY_LENGTH, { N, r: R, p: P })
  return timingSafeEqual(actual, expected)
}
