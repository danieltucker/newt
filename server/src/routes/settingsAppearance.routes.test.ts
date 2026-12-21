import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

vi.mock('../lib/prisma', async () => {
  const { prismaMock } = await import('../test/prismaMock');
  return { default: prismaMock };
});

import app from '../app';
import { prismaMock, resetPrismaMock } from '../test/prismaMock';
import { signAccess } from '../lib/jwt';

const ME = 'me-id';
const auth = { Authorization: `Bearer ${signAccess(ME)}` };

beforeEach(() => {
  resetPrismaMock();
  prismaMock.user.findUnique.mockResolvedValue({
    id: ME, bannedAt: null, isAdmin: false, username: 'me', settings: {},
  });
  prismaMock.user.update.mockResolvedValue({});
});

// The appearance keys end up as attributes on the document's root element, so
// they are held to their sets rather than trusted to the client's types.
describe('PATCH /settings appearance keys', () => {
  it('stores an accent, a text size and the motion switch', async () => {
    const res = await request(app).patch('/api/v1/settings').set(auth)
      .send({ accent: 'ember', textSize: 'l', reduceMotion: true }).expect(200);
    expect(res.body).toMatchObject({ accent: 'ember', textSize: 'l', reduceMotion: true });
  });

  it.each([
    { accent: 'red"><script>' },
    { textSize: 'xl' },
    { reduceMotion: 'yes' },
  ])('refuses %o', async body => {
    await request(app).patch('/api/v1/settings').set(auth).send(body).expect(400);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });
});
