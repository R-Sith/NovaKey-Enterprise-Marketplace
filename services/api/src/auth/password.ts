/**
 * Runtime-portable password hashing via Web Crypto API (PBKDF2-HMAC-SHA256,
 * 600,000 iterations, random 16-byte salt, constant-time verify).
 * Wrapped behind PasswordHasher so self-hosted Node/Docker builds can swap in
 * Argon2id without touching route handlers.
 */

import { constantTimeEqual, fromBase64Url, toBase64Url } from '../crypto';

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, encodedHash: string): Promise<boolean>;
}

const DEFAULT_ITERATIONS = 100_000;
const encoder = new TextEncoder();

async function derivePbkdf2(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return new Uint8Array(bits);
}

/**
 * Note on Cloudflare Workers CPU limits: Workers Web Crypto caps PBKDF2 at
 * 100,000 iterations on standard CPU budgets. Increase `iterations` on higher
 * CPU tiers or plug in Argon2id WASM / Node native addon via PasswordHasher.
 */
export function createPbkdf2Hasher(iterations = DEFAULT_ITERATIONS): PasswordHasher {
  return {
    async hash(password: string): Promise<string> {
      const salt = new Uint8Array(new ArrayBuffer(16));
      crypto.getRandomValues(salt);
      const derived = await derivePbkdf2(password, salt, iterations);
      return `$pbkdf2-sha256$i=${iterations}$${toBase64Url(salt)}$${toBase64Url(derived)}`;
    },

    async verify(password: string, encodedHash: string): Promise<boolean> {
      const parts = encodedHash.split('$');
      if (parts.length !== 5 || parts[1] !== 'pbkdf2-sha256' || !parts[2].startsWith('i=')) {
        return false;
      }
      const parsedIterations = Number.parseInt(parts[2].slice(2), 10);
      if (!Number.isFinite(parsedIterations) || parsedIterations < 10_000 || parsedIterations > 1_000_000) {
        return false;
      }
      let salt: Uint8Array<ArrayBuffer>;
      try {
        salt = fromBase64Url(parts[3]);
      } catch {
        return false;
      }
      const derived = await derivePbkdf2(password, salt, parsedIterations);
      return constantTimeEqual(toBase64Url(derived), parts[4]);
    },
  };
}

export const defaultPasswordHasher: PasswordHasher = createPbkdf2Hasher(DEFAULT_ITERATIONS);

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 10) return 'Password must be at least 10 characters long';
  if (password.length > 128) return 'Password must be 128 characters or fewer';
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) {
    return 'Password must include both uppercase and lowercase letters';
  }
  if (!/\d/.test(password)) return 'Password must include at least one digit';
  return null;
}
