/**
 * Mock authentication, for running the app on your own computer without Supabase.
 *
 * Only used when AUTH_MODE=mock is set. Every request then belongs to one fixed
 * user, so it must never be reachable by anyone else.
 *
 * localOnly protects against other websites open in the same browser: it refuses
 * their own domain names pointed at 127.0.0.1, and changes sent from their pages.
 * It cannot stop a program on another computer, which can send any Host it likes:
 * keep the port closed to the network (in Docker, publish it on 127.0.0.1 only).
 */

// The same user that owns games stored before accounts existed (migration 016).
const MOCK_USER = { id: 'default_user', email: 'local@localhost', user_metadata: { display_name: 'Local user' } };

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

const isMockAuth = () => process.env.AUTH_MODE === 'mock';

function localOnly(req, res, next) {
  if (isMockAuth() && !LOCAL_HOST.test(req.headers.host || '')) {
    return res.status(403).json({
      error: 'Forbidden',
      message: 'AUTH_MODE=mock works only at http://localhost. Use Supabase login to serve other addresses.'
    });
  }
  if (isMockAuth() && req.method !== 'GET' && req.headers['sec-fetch-site'] === 'cross-site') {
    return res.status(403).json({ error: 'Forbidden', message: 'Request came from another website.' });
  }
  next();
}

function mockRequireAuth(req, res, next) {
  req.userId = MOCK_USER.id;
  req.user = MOCK_USER;
  next();
}

module.exports = { MOCK_USER, isMockAuth, localOnly, mockRequireAuth };
