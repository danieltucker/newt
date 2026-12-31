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
    id: ME, bannedAt: null, isAdmin: false,
    createdAt: new Date('2020-01-01'), totpEnabled: false,
  });
  prismaMock.notification.deleteMany.mockResolvedValue({ count: 3 });
});

describe('GET /notifications', () => {
  it('sends a notice with the words it is made of', async () => {
    prismaMock.notification.findMany.mockResolvedValue([{
      id: 'n1', type: 'system_notice', actor: null, articleUrl: null, articleTitle: null,
      commentId: null, reportId: null, body: 'Your import finished.', read: false, createdAt: new Date(),
    }]);
    prismaMock.notification.count.mockResolvedValue(1);
    const res = await request(app).get('/api/v1/notifications').set(auth).expect(200);
    expect(res.body.notifications[0].body).toBe('Your import finished.');
  });
});

describe('DELETE /notifications', () => {
  it('needs an account', async () => {
    await request(app).delete('/api/v1/notifications').expect(401);
    await request(app).delete('/api/v1/notifications/n1').expect(401);
    expect(prismaMock.notification.deleteMany).not.toHaveBeenCalled();
  });

  it('clears only the caller\'s, and only what they had seen', async () => {
    const before = '2026-12-31T12:00:00.000Z';
    const res = await request(app).delete(`/api/v1/notifications?before=${before}`).set(auth).expect(200);
    expect(res.body).toEqual({ ok: true, count: 3 });
    expect(prismaMock.notification.deleteMany).toHaveBeenCalledWith({
      where: { userId: ME, createdAt: { lte: new Date(before) } },
    });
  });

  it('refuses a cutoff it cannot read rather than clearing everything', async () => {
    await request(app).delete('/api/v1/notifications?before=yesterday').set(auth).expect(400);
    expect(prismaMock.notification.deleteMany).not.toHaveBeenCalled();
  });

  it('clears one, and cannot reach somebody else\'s', async () => {
    await request(app).delete('/api/v1/notifications/theirs').set(auth).expect(200);
    expect(prismaMock.notification.deleteMany).toHaveBeenCalledWith({ where: { id: 'theirs', userId: ME } });
  });
});
