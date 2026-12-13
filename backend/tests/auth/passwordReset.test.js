/**
 * OWNLY — Password Reset OTP + Rate Limiter Test Suite
 *
 *  1.  forgot-password — returns generic message, never leaks the OTP
 *  2.  forgot-password — persists a bcrypt hash, not the plaintext OTP
 *  3.  reset-password  — 400 when otp is missing
 *  4.  reset-password  — 400 on non-6-digit otp
 *  5.  reset-password  — 400 on weak password (before any code check)
 *  6.  reset-password  — 400 on unknown email with generic message
 *  7.  reset-password  — 400 on wrong code + increments attempt counter
 *  8.  reset-password  — 400 on expired code
 *  9.  reset-password  — blocks after max attempts and deletes the code
 *  10. reset-password  — 200 on correct code; password actually changes
 *  11. reset-password  — code is single-use (replay rejected)
 *  12. rate limiter    — 429 after max requests with Retry-After header
 *  13. rate limiter    — disabled by default under NODE_ENV=test
 *
 * Run: npx jest backend/tests/auth/passwordReset.test.js --testTimeout=30000
 */

const request = require('supertest');
const path = require('path');

require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });
process.env.NODE_ENV = 'test';

const app = require('../../server');
const emailService = require('../../services/emailService');

// ── Mock pg pool ────────────────────────────────────────────────────────────
// State lives on global so the jest.mock factory (hoisted above all requires)
// can reach it without referencing out-of-scope variables.
jest.mock('../../db', () => {
  const q = jest.fn();
  global.__authDbQuery = q;
  return {
    query: q,
    connect: jest.fn(),
    end: jest.fn().mockResolvedValue(undefined),
  };
});

// ── Mock email service (never hit real SMTP in tests) ───────────────────────
jest.mock('../../services/emailService', () => ({
  sendWelcomeEmail: jest.fn().mockResolvedValue({ success: true }),
  sendPasswordResetEmail: jest.fn().mockResolvedValue({ success: true }),
  sendPasswordResetSuccessEmail: jest.fn().mockResolvedValue({ success: true }),
  sendOTPEmail: jest.fn().mockResolvedValue({ success: true }),
}));

// ── In-memory fixtures driven through the db mock ───────────────────────────
const NOW = () => Date.now();

function freshState() {
  return {
    seq: 100,
    users: [
      { id: 1, fname: 'Reset', lname: 'Tester', email: 'reset@ownly.test', password: 'old-hash' },
    ],
    otps: [], // { id, user_id, otp_hash, attempts, max_attempts, expires_at, used_at }
  };
}

let state;

function latestUnusedCode(userId) {
  return state.otps
    .filter(o => o.user_id === userId && o.used_at === null && +new Date(o.expires_at) > NOW())
    .sort((a, b) => b.id - a.id)[0];
}

function installDbMock() {
  global.__authDbQuery.mockImplementation((sql, params = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();

    if (s.includes('SELECT id, fname, lname, email FROM users WHERE email')) {
      const user = state.users.find(u => u.email === params[0]);
      return Promise.resolve({ rows: user ? [{ ...user }] : [] });
    }
    if (s.includes('INSERT INTO password_reset_otps')) {
      state.otps.push({
        id: ++state.seq,
        user_id: params[0],
        otp_hash: params[1],
        expires_at: params[2],
        attempts: 0,
        max_attempts: 5,
        used_at: null,
      });
      return Promise.resolve({ rows: [] });
    }
    if (s.includes('DELETE FROM password_reset_otps WHERE user_id') && s.includes('used_at IS NULL')) {
      state.otps = state.otps.filter(o => !(o.user_id === params[0] && o.used_at === null));
      return Promise.resolve({ rows: [] });
    }
    if (s.includes('DELETE FROM password_reset_otps WHERE user_id')) {
      state.otps = state.otps.filter(o => o.user_id !== params[0]);
      return Promise.resolve({ rows: [] });
    }
    if (s.includes('DELETE FROM password_reset_otps WHERE id')) {
      state.otps = state.otps.filter(o => o.id !== params[0]);
      return Promise.resolve({ rows: [] });
    }
    if (s.includes('FROM password_reset_otps')) {
      const code = latestUnusedCode(params[0]);
      return Promise.resolve({
        rows: code ? [{ id: code.id, otp_hash: code.otp_hash, attempts: code.attempts, max_attempts: code.max_attempts }] : [],
      });
    }
    if (s.includes('SET attempts = attempts + 1')) {
      const code = state.otps.find(o => o.id === params[0]);
      if (code) code.attempts += 1;
      return Promise.resolve({ rows: [] });
    }
    if (s.includes('SET used_at = NOW()')) {
      const code = state.otps.find(o => o.id === params[0]);
      if (!code || code.used_at !== null) return Promise.resolve({ rows: [] });
      code.used_at = new Date(NOW());
      return Promise.resolve({ rows: [{ id: code.id }] });
    }
    if (s.includes('UPDATE users SET password')) {
      const user = state.users.find(u => u.id === params[1]);
      if (user) user.password = params[0];
      return Promise.resolve({ rows: user ? [{ ...user }] : [] });
    }
    return Promise.resolve({ rows: [] });
  });
}

beforeEach(() => {
  state = freshState();
  installDbMock();
  jest.clearAllMocks();
});

/** Runs forgot-password and returns the OTP that was "emailed". */
async function requestOtp(email = 'reset@ownly.test') {
  const res = await request(app).post('/auth/forgot-password').send({ email });
  expect(res.status).toBe(200);
  const otp = emailService.sendPasswordResetEmail.mock.calls.at(-1)[1];
  expect(otp).toMatch(/^\d{6}$/);
  return otp;
}

// ════════════════════════════════════════════════════════════════════════════
// forgot-password
// ════════════════════════════════════════════════════════════════════════════
describe('POST /auth/forgot-password', () => {
  it('1. returns generic message and no OTP in the response', async () => {
    const res = await request(app)
      .post('/auth/forgot-password')
      .send({ email: 'reset@ownly.test' });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/If that email exists/);
    expect(JSON.stringify(res.body)).not.toMatch(/\d{6}/);
  });

  it('2. stores a bcrypt hash, not the plaintext OTP', async () => {
    const otp = await requestOtp();

    expect(state.otps).toHaveLength(1);
    const stored = state.otps[0].otp_hash;
    expect(stored.startsWith('$2')).toBe(true);
    expect(stored).not.toContain(otp);
    expect(+new Date(state.otps[0].expires_at)).toBeGreaterThan(NOW());
  });

  it('6b. returns the same generic message for unknown emails', async () => {
    const res = await request(app)
      .post('/auth/forgot-password')
      .send({ email: 'nobody@ownly.test' });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/If that email exists/);
    expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
  });
});

// ════════════════════════════════════════════════════════════════════════════
// reset-password
// ════════════════════════════════════════════════════════════════════════════
describe('POST /auth/reset-password', () => {
  it('3. rejects a missing otp with 400', async () => {
    const res = await request(app)
      .post('/auth/reset-password')
      .send({ email: 'reset@ownly.test', password: 'N3w!Passw0rd' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/reset code/i);
  });

  it('4. rejects a non-6-digit otp with 400', async () => {
    const res = await request(app)
      .post('/auth/reset-password')
      .send({ email: 'reset@ownly.test', otp: 'abc', password: 'N3w!Passw0rd' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Invalid or expired/);
  });

  it('5. rejects a weak password with 400', async () => {
    await requestOtp();
    const res = await request(app)
      .post('/auth/reset-password')
      .send({ email: 'reset@ownly.test', otp: '123456', password: 'weak' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/at least 8 characters/);
  });

  it('6. returns the generic failure for an unknown email', async () => {
    const res = await request(app)
      .post('/auth/reset-password')
      .send({ email: 'nobody@ownly.test', otp: '123456', password: 'N3w!Passw0rd' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Invalid or expired/);
  });

  it('7. rejects a wrong code and increments the attempt counter', async () => {
    await requestOtp();
    const wrong = '000000';

    const res = await request(app)
      .post('/auth/reset-password')
      .send({ email: 'reset@ownly.test', otp: wrong, password: 'N3w!Passw0rd' });

    expect(res.status).toBe(400);
    expect(state.otps[0].attempts).toBe(1);
  });

  it('8. rejects an expired code with 400', async () => {
    await requestOtp();
    state.otps[0].expires_at = new Date(NOW() - 1000);

    const res = await request(app)
      .post('/auth/reset-password')
      .send({ email: 'reset@ownly.test', otp: '123456', password: 'N3w!Passw0rd' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Invalid or expired/);
  });

  it('9. locks out after max attempts and deletes the code', async () => {
    await requestOtp();
    state.otps[0].attempts = 5;

    const res = await request(app)
      .post('/auth/reset-password')
      .send({ email: 'reset@ownly.test', otp: '123456', password: 'N3w!Passw0rd' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Too many failed attempts/);
    expect(state.otps).toHaveLength(0);
  });

  it('10. accepts the correct code and actually changes the password', async () => {
    const otp = await requestOtp();
    const bcrypt = require('bcrypt');

    const res = await request(app)
      .post('/auth/reset-password')
      .send({ email: 'reset@ownly.test', otp, password: 'N3w!Passw0rd' });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Password updated successfully');

    const changed = await bcrypt.compare('N3w!Passw0rd', state.users[0].password);
    expect(changed).toBe(true);
    expect(state.otps[0].used_at).not.toBeNull();
    expect(emailService.sendPasswordResetSuccessEmail).toHaveBeenCalled();
  });

  it('11. the code is single-use — replaying it fails', async () => {
    const otp = await requestOtp();

    const first = await request(app)
      .post('/auth/reset-password')
      .send({ email: 'reset@ownly.test', otp, password: 'N3w!Passw0rd' });
    expect(first.status).toBe(200);

    const replay = await request(app)
      .post('/auth/reset-password')
      .send({ email: 'reset@ownly.test', otp, password: 'An0ther!Pass' });
    expect(replay.status).toBe(400);
    expect(replay.body.error).toMatch(/Invalid or expired/);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// rate limiter middleware (unit — no HTTP)
// ════════════════════════════════════════════════════════════════════════════
describe('rateLimit middleware', () => {
  const rateLimit = require('../../middleware/rateLimit');

  function makeRes() {
    return {
      statusCode: 200,
      headers: {},
      status(c) { this.statusCode = c; return this; },
      json(b) { this.body = b; return this; },
      set(k, v) { this.headers[k] = v; },
    };
  }
  const req = { ip: '203.0.113.7' };

  it('12. returns 429 with Retry-After once max is exceeded', () => {
    const limiter = rateLimit({
      windowMs: 60000, max: 3, name: 'unit-test', enabled: () => true,
    });
    let nexted = 0;
    const next = () => { nexted += 1; };

    limiter(req, makeRes(), next);
    limiter(req, makeRes(), next);
    limiter(req, makeRes(), next);
    expect(nexted).toBe(3);

    const res = makeRes();
    limiter(req, res, next);
    expect(res.statusCode).toBe(429);
    expect(res.body.error).toMatch(/Too many/);
    expect(res.headers['Retry-After']).toBeDefined();
    expect(nexted).toBe(3); // blocked request never reached next()
  });

  it('13. is a no-op under NODE_ENV=test with default options', () => {
    const limiter = rateLimit({ windowMs: 60000, max: 1, name: 'unit-test-default' });
    let nexted = 0;
    const next = () => { nexted += 1; };

    for (let i = 0; i < 5; i++) limiter(req, makeRes(), next);
    expect(nexted).toBe(5); // disabled in test env → never blocks
  });
});
