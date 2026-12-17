import assert from 'assert';
import jwt from 'jsonwebtoken';
import type { Request, Response } from 'express';
import { authGuard } from './authGuard';
import { VAULT_SESSION_COOKIE, VAULT_SESSION_SECONDS } from '../services/vaultSession';

const SECRET = 'auth-guard-test-secret';
process.env.JWT_SECRET = SECRET;

const HOUR = 60 * 60;
const claims = { userId: 1, email: 'admin@example.com', username: 'admin', role: 'admin' };

function status(token: string): number {
  let result = 0;
  const req = { headers: { cookie: `${VAULT_SESSION_COOKIE}=${token}` } } as Request;
  const res = {
    status(code: number) { result = code; return this; },
    json() { return this; },
  } as unknown as Response;
  authGuard(req, res, () => { result = 200; });
  return result;
}

function tokenIssued(hoursAgo: number, extra: object = {}): string {
  const iat = Math.floor(Date.now() / 1000) - hoursAgo * HOUR;
  return jwt.sign({ ...claims, ...extra, iat }, SECRET, { expiresIn: VAULT_SESSION_SECONDS });
}

process.env.VERCEL_DEPLOYMENT_ID = 'dpl_new';
assert.strictEqual(status(tokenIssued(0)), 200);
assert.strictEqual(status(tokenIssued(71, { deployId: 'dpl_old' })), 200, 'publishing must not end a session');
assert.strictEqual(status(tokenIssued(73)), 401, 'a session ends after 72 hours');
assert.strictEqual(status(tokenIssued(0, { purpose: 'vault-totp' })), 401, 'a password-only ticket is not a session');

console.log('authGuard.test.ts ok');
