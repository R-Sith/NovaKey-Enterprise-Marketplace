/**
 * Pure Web Crypto API utilities (compatible with Cloudflare Workers & Node 22+).
 * Handles AES-256-GCM digital code encryption, HMAC-SHA256 fingerprinting,
 * SHA-256 token hashing, base64url encoding, and constant-time comparisons.
 */

import type { EncryptedCodePayload } from './types';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function generateRandomKeyBase64Url(byteLength = 32): string {
  const bytes = new Uint8Array(new ArrayBuffer(byteLength));
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export function generateId(prefix?: string): string {
  const id = crypto.randomUUID();
  return prefix ? `${prefix}_${id}` : id;
}

export function constantTimeEqual(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  if (aBytes.length !== bBytes.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input));
  const bytes = new Uint8Array(digest);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function importAesKey(keyBase64Url: string, usage: KeyUsage[]): Promise<CryptoKey> {
  const raw = fromBase64Url(keyBase64Url);
  if (raw.byteLength !== 32) {
    throw new Error('CODE_ENCRYPTION_KEY must decode to exactly 32 bytes (256 bits).');
  }
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, usage);
}

async function importHmacKey(secretBase64Url: string): Promise<CryptoKey> {
  const raw = fromBase64Url(secretBase64Url);
  if (raw.byteLength < 16) {
    throw new Error('HMAC key must decode to at least 16 bytes.');
  }
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

export async function encryptDigitalCode(
  plaintextCode: string,
  keyBase64Url: string,
  keyVersion = 1,
): Promise<EncryptedCodePayload> {
  const key = await importAesKey(keyBase64Url, ['encrypt']);
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(iv);

  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, tagLength: 128 },
      key,
      encoder.encode(plaintextCode.trim()),
    ),
  );

  // Split trailing 16-byte authentication tag from ciphertext
  const tagLength = 16;
  const ciphertextBytes = encrypted.slice(0, encrypted.length - tagLength);
  const tagBytes = encrypted.slice(encrypted.length - tagLength);

  return {
    ciphertext: toBase64Url(ciphertextBytes),
    iv: toBase64Url(iv),
    authTag: toBase64Url(tagBytes),
    keyVersion,
  };
}

export async function decryptDigitalCode(
  payload: EncryptedCodePayload,
  keyBase64Url: string,
): Promise<string> {
  const key = await importAesKey(keyBase64Url, ['decrypt']);
  const iv = fromBase64Url(payload.iv);
  const ciphertextBytes = fromBase64Url(payload.ciphertext);
  const tagBytes = fromBase64Url(payload.authTag);

  const combined = new Uint8Array(new ArrayBuffer(ciphertextBytes.byteLength + tagBytes.byteLength));
  combined.set(ciphertextBytes, 0);
  combined.set(tagBytes, ciphertextBytes.byteLength);

  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, tagLength: 128 },
    key,
    combined,
  );
  return decoder.decode(decrypted);
}

/**
 * Generates a deterministic HMAC-SHA256 fingerprint for duplicate code detection
 * without ever decrypting existing vault entries.
 */
export async function computeCodeFingerprint(
  plaintextCode: string,
  hmacKeyBase64Url: string,
): Promise<string> {
  const normalized = plaintextCode.trim().toUpperCase().replace(/\s+/g, '');
  const key = await importHmacKey(hmacKeyBase64Url);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(normalized));
  const bytes = new Uint8Array(signature);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Verifies an HMAC-SHA256 webhook signature (hex encoded) in constant time.
 */
export async function verifyWebhookSignatureHex(
  rawBody: string,
  providedSignatureHex: string,
  secretBase64Url: string,
): Promise<boolean> {
  const key = await importHmacKey(secretBase64Url);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody));
  const expectedHex = Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, '0')).join('');
  return constantTimeEqual(expectedHex, providedSignatureHex.trim().toLowerCase());
}

export function maskIpAddress(ip: string | null): string | null {
  if (!ip) return null;
  const trimmed = ip.trim();
  if (trimmed.includes('.')) {
    const parts = trimmed.split('.');
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.${parts[2]}.0`;
    }
  }
  if (trimmed.includes(':')) {
    const parts = trimmed.split(':');
    return `${parts.slice(0, 3).join(':')}::`;
  }
  return 'masked';
}
