import { emailAddress } from '../shared/forms';

const encoder = new TextEncoder();
const context = encoder.encode('third-spaece/event-updates/v1');

function importKey(secret: string) {
  const bytes = Uint8Array.from(atob(secret), char => char.charCodeAt(0));
  if (bytes.length !== 32) throw new Error('Invalid confirmation key');
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function issueToken(email: string, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = encoder.encode(JSON.stringify({ email, expires: Date.now() + 86_400_000 }));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: context }, await importKey(secret), data);
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(encrypted))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export async function readToken(token: string, secret: string) {
  const key = await importKey(secret);
  try {
    const bytes = Uint8Array.from(atob(token.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: context }, key, bytes.slice(12));
    const { email, expires } = JSON.parse(new TextDecoder().decode(decrypted));
    return expires > Date.now() ? emailAddress(email) : '';
  } catch { return ''; }
}
