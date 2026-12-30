import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';

export interface FirebaseDecodedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

declare global {
  namespace Express {
    interface Request {
      firebaseUser?: FirebaseDecodedUser;
    }
  }
}

interface JwkKey {
  kty: string;
  alg?: string;
  use?: string;
  kid?: string;
  n?: string;
  e?: string;
  [key: string]: unknown;
}

interface JwksCache {
  keys: Map<string, crypto.KeyObject>;
  expiresAtMs: number;
}

const GOOGLE_SECURETOKEN_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedProjectId: string | null = null;
let jwksCache: JwksCache | null = null;
let jwksFetchPromise: Promise<JwksCache> | null = null;

export function getFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_PROJECT_ID.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  if (process.env.VITE_FIREBASE_PROJECT_ID && process.env.VITE_FIREBASE_PROJECT_ID.trim()) {
    return process.env.VITE_FIREBASE_PROJECT_ID.trim();
  }
  if (cachedProjectId) return cachedProjectId;

  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    if (parsed.projectId && typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
      cachedProjectId = parsed.projectId.trim();
      return cachedProjectId;
    }
  } catch {
    // Config file may not be mounted if supplied exclusively via env vars
  }
  throw new Error('FIREBASE_PROJECT_ID is not configured on the server.');
}

function parseMaxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) return 3600 * 1000;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600 * 1000;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) return 3600 * 1000;
  return Math.min(Math.max(seconds, 300), 86400) * 1000;
}

async function fetchGoogleJwks(forceRefresh = false): Promise<JwksCache> {
  const now = Date.now();
  if (!forceRefresh && jwksCache && jwksCache.expiresAtMs > now) {
    return jwksCache;
  }
  if (!forceRefresh && jwksFetchPromise) {
    return jwksFetchPromise;
  }

  jwksFetchPromise = (async () => {
    const res = await fetch(GOOGLE_SECURETOKEN_JWKS_URL, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch Google public keys (HTTP ${res.status}).`);
    }
    const body = (await res.json()) as { keys?: JwkKey[] };
    if (!Array.isArray(body.keys) || body.keys.length === 0) {
      throw new Error('Google public key response contained no keys.');
    }

    const keys = new Map<string, crypto.KeyObject>();
    for (const jwk of body.keys) {
      if (jwk.kty === 'RSA' && typeof jwk.kid === 'string' && jwk.kid) {
        const keyObject = crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: 'jwk' });
        keys.set(jwk.kid, keyObject);
      }
    }
    if (keys.size === 0) {
      throw new Error('No usable RSA public keys found in Google JWKS.');
    }

    const maxAgeMs = parseMaxAgeMs(res.headers.get('cache-control'));
    const next: JwksCache = { keys, expiresAtMs: Date.now() + maxAgeMs };
    jwksCache = next;
    return next;
  })();

  try {
    return await jwksFetchPromise;
  } finally {
    jwksFetchPromise = null;
  }
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
  try {
    const buf = Buffer.from(segment, 'base64url');
    const parsed = JSON.parse(buf.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Invalid token segment.');
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new Error('Invalid or malformed sign-in token.');
  }
}

/**
 * Verifies a Firebase Auth ID token (RS256 JWT) using Google's official public JWKS.
 * Uses only Node's built-in crypto so no service account JSON key is needed on Render.
 */
export async function verifyFirebaseIdToken(
  token: string,
  expectedProjectId?: string,
  options?: { keyMapOverride?: Map<string, crypto.KeyObject>; nowSec?: number }
): Promise<FirebaseDecodedUser> {
  if (!token || typeof token !== 'string') {
    throw new Error('Missing Firebase ID token.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }

  const [headerSeg, payloadSeg, sigSeg] = parts;
  if (!headerSeg || !payloadSeg || !sigSeg) {
    throw new Error('Malformed Firebase ID token.');
  }

  const header = decodeBase64UrlJson(headerSeg);
  if (header.alg !== 'RS256') {
    throw new Error('Unsupported token signing algorithm.');
  }
  const kid = typeof header.kid === 'string' ? header.kid : '';
  if (!kid) {
    throw new Error('Token header is missing key ID.');
  }

  let publicKey: crypto.KeyObject | undefined;
  if (options?.keyMapOverride) {
    publicKey = options.keyMapOverride.get(kid);
  } else {
    let cache = await fetchGoogleJwks(false);
    publicKey = cache.keys.get(kid);
    if (!publicKey) {
      cache = await fetchGoogleJwks(true);
      publicKey = cache.keys.get(kid);
    }
  }
  if (!publicKey) {
    throw new Error('Unable to match token signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerSeg}.${payloadSeg}`);
  verifier.end();
  const signatureValid = verifier.verify(publicKey, Buffer.from(sigSeg, 'base64url'));
  if (!signatureValid) {
    throw new Error('Invalid token signature.');
  }

  const payload = decodeBase64UrlJson(payloadSeg);
  const projectId = expectedProjectId || getFirebaseProjectId();
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);
  const clockSkewSec = 300;

  if (payload.iss !== expectedIssuer) {
    throw new Error('Token issuer does not match this Firebase project.');
  }
  if (payload.aud !== projectId) {
    throw new Error('Token audience does not match this Firebase project.');
  }

  const exp = typeof payload.exp === 'number' ? payload.exp : Number.NaN;
  const iat = typeof payload.iat === 'number' ? payload.iat : Number.NaN;
  if (!Number.isFinite(exp) || exp <= nowSec - 30) {
    throw new Error('Your sign-in session has expired. Please sign in again.');
  }
  if (!Number.isFinite(iat) || iat > nowSec + clockSkewSec) {
    throw new Error('Token issued-at timestamp is invalid.');
  }
  if (payload.auth_time !== undefined) {
    const authTime = typeof payload.auth_time === 'number' ? payload.auth_time : Number.NaN;
    if (!Number.isFinite(authTime) || authTime > nowSec + clockSkewSec) {
      throw new Error('Token auth_time is invalid.');
    }
  }

  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!sub || sub.length > 128) {
    throw new Error('Token subject (user ID) is missing or invalid.');
  }

  return {
    uid: sub,
    email: typeof payload.email === 'string' ? payload.email : null,
    emailVerified: payload.email_verified === true,
    name: typeof payload.name === 'string' ? payload.name : null,
    picture: typeof payload.picture === 'string' ? payload.picture : null,
  };
}

/**
 * Express middleware that requires a valid Firebase ID token in the Authorization header.
 */
export async function requireFirebaseAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
    return;
  }

  try {
    const user = await verifyFirebaseIdToken(token);
    req.firebaseUser = user;
    next();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid or expired authentication token.';
    const status = message.includes('FIREBASE_PROJECT_ID is not configured') ? 500 : 401;
    res.status(status).json({ error: message });
  }
}
