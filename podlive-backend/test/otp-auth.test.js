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
