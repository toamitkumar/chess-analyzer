/**
 * AUTH_MODE: mock login is opt-in, and the Supabase login refuses requests without it
 */

const express = require('express');
const request = require('supertest');

const mockGetUser = jest.fn();
jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => ({ auth: { getUser: mockGetUser } }))
}));
jest.mock('../../src/models/database', () => ({ getDatabase: jest.fn() }));

const originalEnv = process.env;

// The middleware reads its settings when it is loaded
function appWith(env) {
  process.env = { ...originalEnv, AUTH_MODE: '', SUPABASE_URL: '', SUPABASE_SECRET_KEY: '', SUPABASE_PUBLISHABLE_KEY: '', ...env };
  jest.resetModules();
  const { localOnly } = require('../../src/middleware/mock-auth');
  const { requireAuth } = require('../../src/middleware/supabase-auth');
  const app = express();
  app.use(localOnly);
  app.all('/api/me', requireAuth, (req, res) => res.json({ userId: req.userId }));
  return app;
}

const SUPABASE = { SUPABASE_URL: 'https://example.invalid', SUPABASE_SECRET_KEY: 'placeholder' };

describe('AUTH_MODE', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  describe('mock', () => {
    it('sets the fixed local user', async () => {
      const res = await request(appWith({ AUTH_MODE: 'mock' })).get('/api/me');
      expect(res.status).toBe(200);
      expect(res.body.userId).toBe('default_user');
    });

    it.each(['localhost:3000', '127.0.0.1:3000', '[::1]:3000'])('accepts Host %s', async (host) => {
      const res = await request(appWith({ AUTH_MODE: 'mock' })).get('/api/me').set('Host', host);
      expect(res.status).toBe(200);
    });

    it.each(['evil.example', 'localhost.evil.example', '192.168.1.5:3000'])('refuses Host %s', async (host) => {
      const res = await request(appWith({ AUTH_MODE: 'mock' })).get('/api/me').set('Host', host);
      expect(res.status).toBe(403);
    });

    it('refuses changes sent from another website', async () => {
      const app = appWith({ AUTH_MODE: 'mock' });
      expect((await request(app).post('/api/me').set('Sec-Fetch-Site', 'cross-site')).status).toBe(403);
      expect((await request(app).post('/api/me').set('Sec-Fetch-Site', 'same-origin')).status).toBe(200);
    });
  });

  describe('not mock', () => {
    it('returns 500 when Supabase is not configured', async () => {
      const res = await request(appWith({})).get('/api/me');
      expect(res.status).toBe(500);
    });

    it('returns 401 without a token when Supabase is configured', async () => {
      const res = await request(appWith(SUPABASE)).get('/api/me');
      expect(res.status).toBe(401);
      expect(mockGetUser).not.toHaveBeenCalled();
    });

    it.each(['MOCK', 'true', 'supabase'])('AUTH_MODE=%s does not switch login off', async (mode) => {
      const res = await request(appWith({ ...SUPABASE, AUTH_MODE: mode })).get('/api/me');
      expect(res.status).toBe(401);
    });

    it('does not restrict the Host', async () => {
      const res = await request(appWith(SUPABASE)).get('/api/me').set('Host', 'chess.example');
      expect(res.status).toBe(401);
    });
  });
});
