const test = require('node:test');
const assert = require('node:assert/strict');

const otpService = require('../src/services/otp.service');
const authController = require('../src/controllers/auth.controller');

test('sendSignupOtp sends Brevo email, enforces cooldown, and verifySignupOtp consumes OTP once', async () => {
  const originalFetch = global.fetch;
  const originalKey = process.env.BREVO_API_KEY;
  const originalRedis = process.env.REDIS_URL;

  delete process.env.REDIS_URL;
  process.env.BREVO_API_KEY = 'test-brevo-key';
  otpService._internals.memoryStore.clear();

  let sentOtp = null;
  global.fetch = async (url, options) => {
    assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(options.headers['api-key'], 'test-brevo-key');
    const body = JSON.parse(options.body);
    const match = body.subject.match(/^(\d{6}) is your PodLive verification code$/);
    assert.ok(match, 'Subject should contain 6-digit OTP');
    sentOtp = match[1];
    return { ok: true, status: 201, text: async () => '{}' };
  };

  try {
    const email = 'Creator@Example.com';
    const res = await otpService.sendSignupOtp(email, 'Creator');
    assert.equal(res.expiresInSeconds, 600);
    assert.equal(res.resendCooldownSeconds, 60);
    assert.ok(sentOtp);

    // Cooldown prevents immediate resend
    await assert.rejects(
      () => otpService.sendSignupOtp(email, 'Creator'),
      (err) => err.status === 429
    );

    // Wrong OTP fails
    const bad = await otpService.verifySignupOtp(email, '000000');
    assert.equal(bad.valid, false);
    assert.equal(bad.status, 400);

    // Correct OTP succeeds and is consumed
    const good = await otpService.verifySignupOtp('creator@example.com', sentOtp);
    assert.deepEqual(good, { valid: true });

    // Reuse fails
    const reuse = await otpService.verifySignupOtp(email, sentOtp);
    assert.equal(reuse.valid, false);
  } finally {
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = originalKey;
    if (originalRedis !== undefined) process.env.REDIS_URL = originalRedis;
    otpService._internals.memoryStore.clear();
  }
});

test('verifySignupOtp invalidates OTP after MAX_OTP_ATTEMPTS failed attempts', async () => {
  const originalFetch = global.fetch;
  const originalKey = process.env.BREVO_API_KEY;
  const originalRedis = process.env.REDIS_URL;

  delete process.env.REDIS_URL;
  process.env.BREVO_API_KEY = 'test-brevo-key';
  otpService._internals.memoryStore.clear();

  let sentOtp = null;
  global.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    sentOtp = body.subject.slice(0, 6);
    return { ok: true, status: 201, text: async () => '{}' };
  };

  try {
    const email = 'lockout@example.com';
    await otpService.sendSignupOtp(email, 'Lockout');

    for (let i = 0; i < otpService._internals.MAX_OTP_ATTEMPTS; i += 1) {
      const wrongOtp = sentOtp === '111111' ? '222222' : '111111';
      const attempt = await otpService.verifySignupOtp(email, wrongOtp);
      assert.equal(attempt.valid, false);
    }

    // Even the real OTP is now rejected because it was invalidated
    const afterLockout = await otpService.verifySignupOtp(email, sentOtp);
    assert.equal(afterLockout.valid, false);
    assert.equal(afterLockout.status, 400);
  } finally {
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = originalKey;
    if (originalRedis !== undefined) process.env.REDIS_URL = originalRedis;
    otpService._internals.memoryStore.clear();
  }
});

test('authController.register blocks signup when OTP is missing', async () => {
  let statusCode = null;
  let jsonBody = null;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      jsonBody = body;
      return this;
    },
  };

  await authController.register(
    {
      body: {
        email: 'nootp@example.com',
        password: 'password123',
        unique_handle: '@nootp',
        display_name: 'No OTP',
      },
    },
    res
  );

  assert.equal(statusCode, 400);
  assert.equal(jsonBody.error, 'Email verification OTP is required.');
});

test('signup assigns a valid handle and retries when the database reports a handle collision', async (t) => {
  const prismaPath = require.resolve('../src/lib/prisma');
  const authPath = require.resolve('../src/controllers/auth.controller');
  const originalEnvironment = {
    BREVO_API_KEY: process.env.BREVO_API_KEY,
    REDIS_URL: process.env.REDIS_URL,
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
  };
  delete process.env.REDIS_URL;
  process.env.BREVO_API_KEY = 'test-brevo-key';
  process.env.JWT_ACCESS_SECRET = 'test-access-secret';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret';
  otpService._internals.memoryStore.clear();
  t.after(() => {
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    otpService._internals.memoryStore.clear();
  });

  let code;
  t.mock.method(global, 'fetch', async (_url, options) => {
    code = JSON.parse(options.body).subject.slice(0, 6);
    return { ok: true, status: 201, text: async () => '{}' };
  });
  let creates = 0;
  const originalPrisma = require.cache[prismaPath].exports;
  const originalAuthModule = require.cache[authPath];
  require.cache[prismaPath].exports = {
    user: {
      async findUnique({ where }) {
        assert.deepEqual(where, { email: 'new@example.com' });
        return null;
      },
      async create({ data }) {
        assert.match(data.unique_handle, /^creator_[0-9a-f]{8}$/);
        if (++creates === 1) {
          throw Object.assign(new Error('Handle already taken'), { code: 'P2002', meta: { target: ['unique_handle'] } });
        }
        return { id: 'new-user', ...data };
      },
    },
  };
  delete require.cache[authPath];
  let controller;
  try {
    controller = require(authPath);
  } finally {
    require.cache[prismaPath].exports = originalPrisma;
    require.cache[authPath] = originalAuthModule;
  }

  const response = () => ({
    status(status) { this.statusCode = status; return this; },
    json(body) { this.body = body; return this; },
  });
  const details = { email: 'New@Example.com', password: 'password123', display_name: 'अमितेश' };
  const sent = response();
  await controller.sendRegisterOtp({ body: details }, sent);
  assert.equal(sent.statusCode, 200);
  assert.match(code, /^\d{6}$/);

  const registered = response();
  await controller.register({ body: { ...details, otp: code } }, registered);
  assert.equal(registered.statusCode, 201);
  assert.equal(creates, 2);
  assert.match(registered.body.user.unique_handle, /^creator_[0-9a-f]{8}$/);
  assert.equal(registered.body.user.is_verified, true);
});
