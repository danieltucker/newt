import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

import app from '../app';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { signRefresh, refreshTokenKey } from '../lib/jwt';

// The auth surface's one persona rule: accounts the instance runs are not
// logins. The random password in the Persona row already makes a guess
// hopeless; these tests pin the explicit refusal, because the flag is the
// part an admin controls and the part a future refactor could drop.
const PASSWORD = 'test-password';

beforeEach(() => {
  resetPrismaMock();
});

describe('POST /api/v1/auth/login', () => {
  it('refuses a persona account even with the right password', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'u-persona', username: 'mayalin', passwordHash: bcrypt.hashSync(PASSWORD, 4),
      isPersona: true, isAdmin: false, bannedAt: null, totpEnabled: false,
    });
    const { status, body } = await request(app).post('/api/v1/auth/login')
      .send({ username: 'mayalin', password: PASSWORD });
    // The same answer as a wrong guess: "that name is one of the instance's"
    // would be a new way to learn which accounts those are.
    expect(status).toBe(401);
    expect(body.error).toBe('Invalid credentials');
    expect(prismaMock.refreshToken.create).not.toHaveBeenCalled();
  });

  it('still serves a real account with the same shape of row', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'u-real', username: 'maren', passwordHash: bcrypt.hashSync(PASSWORD, 4),
      isPersona: false, isAdmin: false, bannedAt: null, totpEnabled: false,
    });
    const { status } = await request(app).post('/api/v1/auth/login')
      .send({ username: 'maren', password: PASSWORD });
    expect(status).toBe(200);
  });
});

describe('POST /api/v1/auth/refresh', () => {
  it('refuses to extend a persona session', async () => {
    const token = signRefresh('u-persona');
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      token: refreshTokenKey(token), userId: 'u-persona',
      expiresAt: new Date(Date.now() + 3600_000),
    });
    prismaMock.user.findUnique.mockResolvedValue({
      username: 'mayalin', isAdmin: false, bannedAt: null, isPersona: true,
    });
    const { status } = await request(app).post('/api/v1/auth/refresh')
      .set('Cookie', [`refreshToken=${token}`]);
    expect(status).toBe(401);
  });
});