import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

export interface AuthVerifier {
  /** Returns the Supabase user id (sub) for a valid access token, or throws. */
  verify(token: string): Promise<string>;
}

/**
 * Verifies Supabase access tokens. Supabase projects now sign with asymmetric keys (JWKS);
 * older projects use the shared HS256 secret. Both are supported.
 */
export function supabaseVerifier(env = process.env): AuthVerifier {
  const issuer = env.SUPABASE_URL ? `${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1` : undefined;
  const secret = env.SUPABASE_JWT_SECRET;
  const jwks = env.SUPABASE_URL && !secret ? createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)) : undefined;
  if (!secret && !jwks) throw new Error('Set SUPABASE_URL (JWKS) or SUPABASE_JWT_SECRET');

  return {
    async verify(token: string) {
      const opts = { audience: 'authenticated', ...(issuer ? { issuer } : {}) };
      const { payload }: { payload: JWTPayload } = secret
        ? await jwtVerify(token, new TextEncoder().encode(secret), opts)
        : await jwtVerify(token, jwks!, opts);
      if (!payload.sub) throw new Error('token has no subject');
      return payload.sub;
    },
  };
}
