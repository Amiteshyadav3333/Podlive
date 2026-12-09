const crypto = require('crypto');

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';

const getRazorpayConfig = () => {
    const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
    const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
    return { keyId, keySecret, enabled: Boolean(keyId && keySecret) };
};

const assertRazorpayConfigured = () => {
    const config = getRazorpayConfig();
    if (!config.enabled) {
        const err = new Error('Razorpay is not configured on this server.');
        err.status = 503;
        throw err;
    }
    return config;
};

const razorpayRequest = async (path, body) => {
    const { keyId, keySecret } = assertRazorpayConfigured();
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const response = await fetch(`${RAZORPAY_API_BASE}${path}`, {
        method: 'POST',
        headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
        const msg = data?.error?.description || data?.error?.reason || 'Razorpay API request failed';
        const err = new Error(msg);
        err.status = 502;
        throw err;
    }
    return data;
};

exports.isConfigured = () => getRazorpayConfig().enabled;
exports.getPublicKeyId = () => getRazorpayConfig().keyId;

exports.createOrder = async ({ amountPaise, receipt, notes = {} }) => {
    return razorpayRequest('/orders', {
        amount: amountPaise,
        currency: 'INR',
        receipt: String(receipt).slice(0, 40),
        notes
    });
};

exports.createAutopaySubscription = async ({ plan, receipt, notes = {} }) => {
    const envPlanKey = `RAZORPAY_PLAN_ID_${String(plan.code).toUpperCase()}`;
    let razorpayPlanId = String(process.env[envPlanKey] || '').trim();

    if (!razorpayPlanId) {
        const createdPlan = await razorpayRequest('/plans', {
            period: plan.billingCycle === 'annual' ? 'yearly' : 'monthly',
            interval: 1,
            item: {
                name: plan.name,
                amount: plan.amountPaise,
                currency: 'INR',
                description: `${plan.name} Autopay`
            },
            notes: { planCode: plan.code }
        });
        razorpayPlanId = createdPlan.id;
    }

    return razorpayRequest('/subscriptions', {
        plan_id: razorpayPlanId,
        total_count: plan.billingCycle === 'annual' ? 10 : 120,
        quantity: 1,
        customer_notify: 1,
        notes: { ...notes, receipt: String(receipt) }
    });
};

const timingSafeHexEqual = (a, b) => {
    if (!a || !b || a.length !== b.length) return false;
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
};

exports.verifyOrderSignature = ({ razorpayOrderId, razorpayPaymentId, razorpaySignature }) => {
    const { keySecret } = assertRazorpayConfigured();
    const expected = crypto
        .createHmac('sha256', keySecret)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex');
    return timingSafeHexEqual(expected, String(razorpaySignature || ''));
};

exports.verifySubscriptionSignature = ({ razorpaySubscriptionId, razorpayPaymentId, razorpaySignature }) => {
    const { keySecret } = assertRazorpayConfigured();
    const expected = crypto
        .createHmac('sha256', keySecret)
        .update(`${razorpayPaymentId}|${razorpaySubscriptionId}`)
        .digest('hex');
    return timingSafeHexEqual(expected, String(razorpaySignature || ''));
};
