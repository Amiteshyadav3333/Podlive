const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');
const crypto = require('crypto');
const { sendSignupOtp, verifySignupOtp } = require('../services/otp.service');
const usedSsoTickets = new Map();

const generateTokens = (userId) => {
    const accessToken = jwt.sign({ id: userId }, process.env.JWT_ACCESS_SECRET, { expiresIn: '7d' });
    const refreshToken = jwt.sign({ id: userId }, process.env.JWT_REFRESH_SECRET, { expiresIn: '30d' });
    return { accessToken, refreshToken };
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isUniqueConflict(error, field) {
    return error?.code === 'P2002' && Array.isArray(error.meta?.target) && error.meta.target.includes(field);
}

async function createVerifiedUser(data) {
    const prefix = data.display_name.normalize('NFKD').toLowerCase()
        .replace(/\p{M}/gu, '')
        .replace(/[^a-z0-9]+/g, '_')
        .slice(0, 15)
        .replace(/^_+|_+$/g, '') || 'creator';

    // Let the database enforce uniqueness across simultaneous signups.
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const unique_handle = `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
        try {
            return await prisma.user.create({ data: { ...data, unique_handle, is_verified: true } });
        } catch (error) {
            if (!isUniqueConflict(error, 'unique_handle')) throw error;
        }
    }
    throw new Error('Could not allocate a unique signup handle.');
}

exports.sendRegisterOtp = async (req, res) => {
    try {
        const email = String(req.body?.email || '').trim().toLowerCase();
        const password = String(req.body?.password || '');
        const display_name = String(req.body?.display_name || '').trim();

        if (!email || !password || !display_name) {
            return res.status(400).json({ error: 'Display name, email and password are required.' });
        }
        if (!EMAIL_REGEX.test(email)) {
            return res.status(400).json({ error: 'Please enter a valid email address.' });
        }
        if (password.length < 6) {
            return res.status(400).json({ error: 'Password must be at least 6 characters.' });
        }

        const existingUser = await prisma.user.findUnique({ where: { email }, select: { id: true } });

        if (existingUser) {
            return res.status(409).json({ error: 'An account with this email already exists.' });
        }

        const result = await sendSignupOtp(email, display_name);
        return res.status(200).json({
            message: 'Verification code sent to your email.',
            ...result
        });
    } catch (error) {
        console.error('Send OTP Error:', error);
        return res.status(error.status || 500).json({ error: error.message || 'Could not send OTP.' });
    }
};

exports.register = async (req, res) => {
    try {
        const email = String(req.body?.email || '').trim().toLowerCase();
        const password = String(req.body?.password || '');
        const display_name = String(req.body?.display_name || '').trim();
        const otp = String(req.body?.otp || '').trim();

        // Validation
        if (!email || !password || !display_name) {
            return res.status(400).json({ error: 'Display name, email and password are required.' });
        }
        if (!EMAIL_REGEX.test(email)) {
            return res.status(400).json({ error: 'Please enter a valid email address.' });
        }
        if (password.length < 6) {
            return res.status(400).json({ error: 'Password must be at least 6 characters.' });
        }
        if (!otp) {
            return res.status(400).json({ error: 'Email verification OTP is required.' });
        }

        // Check if user exists
        const existingUser = await prisma.user.findUnique({ where: { email }, select: { id: true } });

        if (existingUser) {
            return res.status(409).json({ error: 'An account with this email already exists.' });
        }

        // Verify OTP before creating user
        const otpCheck = await verifySignupOtp(email, otp);
        if (!otpCheck.valid) {
            return res.status(otpCheck.status || 400).json({ error: otpCheck.error });
        }

        // Hash password
        const password_hash = await bcrypt.hash(password, 12);

        const newUser = await createVerifiedUser({ email, password_hash, display_name });

        const tokens = generateTokens(newUser.id);

        res.status(201).json({
            message: 'User registered successfully',
            user: {
                id: newUser.id,
                unique_handle: newUser.unique_handle,
                email: newUser.email,
                display_name: newUser.display_name,
                is_verified: newUser.is_verified
            },
            ...tokens
        });

    } catch (error) {
        if (isUniqueConflict(error, 'email')) {
            return res.status(409).json({ error: 'An account with this email already exists.' });
        }
        console.error('Register Error:', error);
        return res.status(500).json({ error: 'Could not create your account. Please try again.' });
    }
};

exports.login = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ error: 'Email and password are required.' });
        }

        const user = await prisma.user.findUnique({ where: { email } });

        if (!user) {
            return res.status(401).json({ error: 'Invalid credentials.' });
        }

        const isValidPassword = await bcrypt.compare(password, user.password_hash);

        if (!isValidPassword) {
            return res.status(401).json({ error: 'Invalid credentials.' });
        }

        // Update last seen
        await prisma.user.update({
            where: { id: user.id },
            data: { last_seen: new Date() }
        });

        const tokens = generateTokens(user.id);

        res.status(200).json({
            message: 'Login successful',
            user: {
                id: user.id,
                unique_handle: user.unique_handle,
                email: user.email,
                display_name: user.display_name,
                avatar_url: user.avatar_url,
            },
            ...tokens
        });

    } catch (error) {
        console.error('Login Error:', error);
        res.status(500).json({ error: 'Internal Server Error', details: error.message });
    }
};

exports.checkHandle = async (req, res) => {
    try {
        const { handle } = req.params;
        const user = await prisma.user.findUnique({ where: { unique_handle: handle } });

        if (user) {
            return res.status(200).json({ available: false });
        }

        return res.status(200).json({ available: true });
    } catch (error) {
        res.status(500).json({ error: 'Internal Server Error', details: error.message });
    }
};

exports.cheetchatSso = async (req, res) => {
    let claimedTicketId = null;
    try {
        const ticket = String(req.body?.ticket || '').trim();
        if (!ticket || ticket.length > 4096) {
            return res.status(400).json({ error: 'A valid SSO ticket is required.' });
        }

        const cheetchatApi = String(
            process.env.CHEETCHAT_API_URL || 'https://chietchat-backend.onrender.com'
        ).replace(/\/+$/, '');
        const cheetchatUrl = new URL(cheetchatApi);
        if (cheetchatUrl.protocol !== 'https:') {
            return res.status(503).json({ error: 'Single sign-on is not securely configured.' });
        }

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        let verificationResponse;
        try {
            verificationResponse = await fetch(`${cheetchatApi}/api/auth/podlive-sso/verify`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ticket }),
                signal: controller.signal,
            });
        } finally {
            clearTimeout(timeout);
        }

        const identity = await verificationResponse.json().catch(() => ({}));
        if (!verificationResponse.ok) {
            return res.status(verificationResponse.status).json({
                error: identity.error || 'CHEETCHAT could not verify this sign-in.'
            });
        }
        if (!identity.jti || !identity.sub || !identity.email) {
            return res.status(401).json({ error: 'Invalid SSO identity.' });
        }

        const now = Date.now();
        for (const [jti, expiresAt] of usedSsoTickets) {
            if (expiresAt <= now) usedSsoTickets.delete(jti);
        }
        if (usedSsoTickets.has(identity.jti)) {
            return res.status(409).json({ error: 'SSO ticket was already used.' });
        }
        usedSsoTickets.set(identity.jti, now + 90000);
        claimedTicketId = identity.jti;

        const cheetchatUserId = String(identity.sub).slice(0, 128);
        const email = String(identity.email).trim().toLowerCase().slice(0, 320);
        let user = await prisma.user.findFirst({
            where: { OR: [{ cheetchat_user_id: cheetchatUserId }, { email }] }
        });

        if (user?.cheetchat_user_id && user.cheetchat_user_id !== cheetchatUserId) {
            return res.status(409).json({
                error: 'This PodLive account is linked to another CHEETCHAT account.'
            });
        }

        if (user) {
            user = await prisma.user.update({
                where: { id: user.id },
                data: {
                    cheetchat_user_id: cheetchatUserId,
                    display_name: String(identity.name || user.display_name).slice(0, 100),
                    avatar_url: String(identity.avatar || user.avatar_url || '').slice(0, 500) || null,
                    last_seen: new Date(),
                }
            });
        } else {
            const rawHandle = String(identity.handle || `cheetchat_${cheetchatUserId}`)
                .toLowerCase().replace(/[^a-z0-9_]/g, '');
            const baseHandle = rawHandle.slice(0, 24) || `cheetchat_${cheetchatUserId}`.slice(0, 24);
            let uniqueHandle = baseHandle;
            let suffix = 0;
            while (await prisma.user.findUnique({ where: { unique_handle: uniqueHandle } })) {
                suffix += 1;
                uniqueHandle = `${baseHandle.slice(0, Math.max(1, 23 - String(suffix).length))}_${suffix}`;
            }
            user = await prisma.user.create({
                data: {
                    cheetchat_user_id: cheetchatUserId,
                    email,
                    unique_handle: uniqueHandle,
                    display_name: String(identity.name || uniqueHandle).slice(0, 100),
                    avatar_url: String(identity.avatar || '').slice(0, 500) || null,
                    password_hash: await bcrypt.hash(crypto.randomBytes(48).toString('hex'), 12),
                    is_verified: true,
                }
            });
        }

        const tokens = generateTokens(user.id);
        return res.json({
            user: {
                id: user.id,
                unique_handle: user.unique_handle,
                email: user.email,
                display_name: user.display_name,
                avatar_url: user.avatar_url,
            },
            ...tokens,
        });
    } catch (error) {
        if (claimedTicketId) usedSsoTickets.delete(claimedTicketId);
        console.error('CHEETCHAT SSO Error:', error?.name || 'Error');
        return res.status(502).json({ error: 'Could not complete secure single sign-on.' });
    }
};

exports.refreshToken = async (req, res) => {
    try {
        const { refreshToken } = req.body;
        if (!refreshToken) {
            return res.status(400).json({ error: 'Refresh token is required' });
        }

        let decoded;
        try {
            decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
        } catch (err) {
            return res.status(401).json({ error: 'Invalid or expired refresh token' });
        }

        const user = await prisma.user.findUnique({
            where: { id: decoded.id },
            select: {
                id: true,
                unique_handle: true,
                email: true,
                display_name: true,
                avatar_url: true,
                is_verified: true
            }
        });

        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        const tokens = generateTokens(user.id);
        return res.json({
            user,
            ...tokens
        });
    } catch (error) {
        console.error('Refresh Token Error:', error);
        return res.status(500).json({ error: 'Failed to refresh token' });
    }
};

