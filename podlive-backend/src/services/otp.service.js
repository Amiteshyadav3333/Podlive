const crypto = require('crypto');
const { createClient } = require('redis');

const OTP_TTL_SECONDS = 600; // 10 minutes
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;

const memoryStore = new Map();
let redisClient = null;
let redisConnectPromise = null;

const getRedisClient = async () => {
  if (!process.env.REDIS_URL) return null;
  if (redisClient?.isOpen) return redisClient;
  if (!redisConnectPromise) {
    redisClient = createClient({ url: process.env.REDIS_URL });
    redisClient.on('error', (err) => {
      console.error('[OTP Redis] Error:', err.message);
    });
    redisConnectPromise = redisClient.connect().catch((err) => {
      console.error('[OTP Redis] Connect failed, falling back to memory:', err.message);
      redisClient = null;
      redisConnectPromise = null;
      return null;
    });
  }
  await redisConnectPromise;
  return redisClient?.isOpen ? redisClient : null;
};

const getStoreKey = (email) => `podlive:signup_otp:${String(email).trim().toLowerCase()}`;

const hashOtp = (otp) => crypto.createHash('sha256').update(String(otp)).digest('hex');

const timingSafeEqualHex = (a, b) => {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const readOtpRecord = async (email) => {
  const key = getStoreKey(email);
  const client = await getRedisClient();
  if (client) {
    const raw = await client.get(key);
    return raw ? JSON.parse(raw) : null;
  }
  const entry = memoryStore.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryStore.delete(key);
    return null;
  }
  return entry;
};

const writeOtpRecord = async (email, record, ttlSeconds = OTP_TTL_SECONDS) => {
  const key = getStoreKey(email);
  const client = await getRedisClient();
  if (client) {
    await client.set(key, JSON.stringify(record), { EX: ttlSeconds });
    return;
  }
  memoryStore.set(key, {
    ...record,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
};

const deleteOtpRecord = async (email) => {
  const key = getStoreKey(email);
  const client = await getRedisClient();
  if (client) {
    await client.del(key);
    return;
  }
  memoryStore.delete(key);
};

/**
 * Generates a 6-digit OTP, stores its SHA-256 hash with cooldown/attempt tracking,
 * and sends it via the Brevo Transactional Email API.
 */
exports.sendSignupOtp = async (email, displayName = 'Creator') => {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail) {
    const err = new Error('Email is required.');
    err.status = 400;
    throw err;
  }

  if (!process.env.BREVO_API_KEY) {
    const err = new Error('Email verification is not configured on this server.');
    err.status = 503;
    throw err;
  }

  const existing = await readOtpRecord(normalizedEmail);
  if (existing && existing.cooldownUntil && Date.now() < existing.cooldownUntil) {
    const waitSeconds = Math.ceil((existing.cooldownUntil - Date.now()) / 1000);
    const err = new Error(`Please wait ${waitSeconds}s before requesting another OTP.`);
    err.status = 429;
    throw err;
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const now = Date.now();
  const record = {
    otpHash: hashOtp(otp),
    attempts: 0,
    createdAt: now,
    cooldownUntil: now + RESEND_COOLDOWN_SECONDS * 1000,
  };

  await writeOtpRecord(normalizedEmail, record, OTP_TTL_SECONDS);

  const senderEmail = process.env.BREVO_SENDER_EMAIL || 'noreply@indiasearch.site';
  const senderName = process.env.BREVO_SENDER_NAME || 'PodLive';
  const safeName = String(displayName || 'Creator').replace(/[<>]/g, '');

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': process.env.BREVO_API_KEY,
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email: normalizedEmail, name: safeName }],
      subject: `${otp} is your PodLive verification code`,
      htmlContent: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #0b0b0f; color: #f4f4f5; border-radius: 12px; border: 1px solid #27272a;">
          <h2 style="margin: 0 0 12px; color: #ffffff;">Verify your PodLive email</h2>
          <p style="margin: 0 0 20px; color: #a1a1aa; font-size: 14px;">Hi ${safeName}, enter this 6-digit code to finish creating your PodLive account:</p>
          <div style="font-size: 32px; font-weight: 800; letter-spacing: 8px; text-align: center; padding: 16px; background: #18181b; color: #818cf8; border-radius: 10px; border: 1px solid #3f3f46; margin-bottom: 20px;">
            ${otp}
          </div>
          <p style="margin: 0; color: #71717a; font-size: 12px;">This code expires in 10 minutes. If you didn't request this, you can safely ignore this email.</p>
        </div>
      `,
    }),
  });

  if (!response.ok) {
    await deleteOtpRecord(normalizedEmail);
    const errorBody = await response.text().catch(() => '');
    console.error('[Brevo OTP] Send failed:', response.status, errorBody);
    const err = new Error('Could not send verification email. Please try again.');
    err.status = 502;
    throw err;
  }

  return {
    expiresInSeconds: OTP_TTL_SECONDS,
    resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
  };
};

/**
 * Verifies a 6-digit signup OTP and consumes it on success.
 */
exports.verifySignupOtp = async (email, otp) => {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const normalizedOtp = String(otp || '').trim();

  if (!/^\d{6}$/.test(normalizedOtp)) {
    return { valid: false, status: 400, error: 'Please enter a valid 6-digit OTP.' };
  }

  const record = await readOtpRecord(normalizedEmail);
  if (!record) {
    return { valid: false, status: 400, error: 'OTP expired or not requested. Please request a new code.' };
  }

  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    await deleteOtpRecord(normalizedEmail);
    return { valid: false, status: 429, error: 'Too many invalid OTP attempts. Please request a new code.' };
  }

  const incomingHash = hashOtp(normalizedOtp);
  if (!timingSafeEqualHex(incomingHash, record.otpHash)) {
    const nextAttempts = (record.attempts || 0) + 1;
    if (nextAttempts >= MAX_OTP_ATTEMPTS) {
      await deleteOtpRecord(normalizedEmail);
      return { valid: false, status: 429, error: 'Too many invalid OTP attempts. Please request a new code.' };
    }
    const remainingTtl = Math.max(
      1,
      Math.ceil((record.createdAt + OTP_TTL_SECONDS * 1000 - Date.now()) / 1000)
    );
    await writeOtpRecord(normalizedEmail, { ...record, attempts: nextAttempts }, remainingTtl);
    return { valid: false, status: 400, error: 'Invalid OTP code. Please check and try again.' };
  }

  await deleteOtpRecord(normalizedEmail);
  return { valid: true };
};

// Exported for unit tests
exports._internals = {
  memoryStore,
  hashOtp,
  getStoreKey,
  OTP_TTL_SECONDS,
  RESEND_COOLDOWN_SECONDS,
  MAX_OTP_ATTEMPTS,
};
