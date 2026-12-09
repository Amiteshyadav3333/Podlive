const prisma = require('../lib/prisma');
const { PLAN_CATALOG, resolveEntitlements } = require('../services/platform-subscription.service');
const razorpayService = require('../services/razorpay.service');

const PLANS = PLAN_CATALOG;

const publicPlans = () => Object.values(PLANS).map((plan) => ({
    ...plan,
    entitlements: resolveEntitlements({ plan_code: plan.code, status: 'active', expires_at: new Date(Date.now() + 86400000) })
}));

exports.listPlans = (_req, res) => res.json({
    plans: publicPlans(),
    razorpayEnabled: razorpayService.isConfigured()
});

exports.getStatus = async (req, res) => {
    const [subscription, latestOrder] = await Promise.all([
        prisma.platformSubscription.findFirst({
            where: { user_id: req.user.id, status: 'active', expires_at: { gt: new Date() } },
            orderBy: { expires_at: 'desc' }
        }),
        prisma.platformSubscription.findFirst({ where: { user_id: req.user.id }, orderBy: { created_at: 'desc' } })
    ]);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ subscription, latestOrder, entitlements: resolveEntitlements(subscription) });
};

exports.createCheckout = async (req, res) => {
    try {
        const plan = PLANS[String(req.body.planCode || '')];
        if (!plan) return res.status(400).json({ error: 'Invalid subscription plan' });
        const order = await prisma.platformSubscription.create({
            data: { user_id: req.user.id, plan_code: plan.code, amount_paise: plan.amountPaise }
        });
        const upiId = process.env.PLATFORM_UPI_ID || 'yadavamitesh569@oksbi';
        const params = new URLSearchParams({
            pa: upiId,
            pn: 'PodLive',
            am: (plan.amountPaise / 100).toFixed(2),
            cu: 'INR',
            tn: `PodLive ${plan.name} ${order.id}`
        });
        res.status(201).json({
            orderId: order.id,
            status: order.status,
            upiUri: `upi://pay?${params.toString()}`,
            amountRupees: plan.amountPaise / 100,
            payee: upiId,
            entitlementsAfterVerification: resolveEntitlements({
                ...order,
                status: 'active',
                expires_at: new Date(Date.now() + plan.durationDays * 86400000)
            })
        });
    } catch (error) {
        console.error('Create platform checkout error:', error);
        res.status(500).json({ error: 'Unable to create checkout' });
    }
};

exports.submitReference = async (req, res) => {
    const reference = String(req.body.upiReference || '').trim();
    if (!/^[A-Za-z0-9-]{6,64}$/.test(reference)) {
        return res.status(400).json({ error: 'Enter a valid UPI transaction reference' });
    }
    const result = await prisma.platformSubscription.updateMany({
        where: { id: req.params.id, user_id: req.user.id, status: 'pending' },
        data: { upi_reference: reference, status: 'verification_pending', payment_submitted_at: new Date() }
    });
    if (!result.count) return res.status(404).json({ error: 'Pending order not found' });
    res.json({ message: 'Payment reference submitted for verification', status: 'verification_pending' });
};

exports.createRazorpayOrder = async (req, res) => {
    try {
        const plan = PLANS[String(req.body.planCode || '')];
        if (!plan) return res.status(400).json({ error: 'Invalid subscription plan' });

        const order = await prisma.platformSubscription.create({
            data: { user_id: req.user.id, plan_code: plan.code, amount_paise: plan.amountPaise }
        });

        const rzpOrder = await razorpayService.createOrder({
            amountPaise: plan.amountPaise,
            receipt: order.id,
            notes: { userId: req.user.id, planCode: plan.code, orderId: order.id }
        });

        await prisma.platformSubscription.update({
            where: { id: order.id },
            data: { review_note: `razorpay_order:${rzpOrder.id}` }
        });

        return res.status(201).json({
            mode: 'order',
            orderId: order.id,
            razorpayOrderId: rzpOrder.id,
            keyId: razorpayService.getPublicKeyId(),
            amountPaise: plan.amountPaise,
            currency: 'INR',
            plan
        });
    } catch (error) {
        console.error('Create Razorpay order error:', error);
        return res.status(error.status || 500).json({ error: error.message || 'Unable to initialize Razorpay order' });
    }
};

exports.createRazorpaySubscription = async (req, res) => {
    try {
        const plan = PLANS[String(req.body.planCode || '')];
        if (!plan) return res.status(400).json({ error: 'Invalid subscription plan' });

        const order = await prisma.platformSubscription.create({
            data: { user_id: req.user.id, plan_code: plan.code, amount_paise: plan.amountPaise }
        });

        const rzpSub = await razorpayService.createAutopaySubscription({
            plan,
            receipt: order.id,
            notes: { userId: req.user.id, planCode: plan.code, orderId: order.id }
        });

        await prisma.platformSubscription.update({
            where: { id: order.id },
            data: { review_note: `razorpay_sub:${rzpSub.id}` }
        });

        return res.status(201).json({
            mode: 'subscription',
            orderId: order.id,
            subscriptionId: rzpSub.id,
            keyId: razorpayService.getPublicKeyId(),
            amountPaise: plan.amountPaise,
            currency: 'INR',
            plan
        });
    } catch (error) {
        console.error('Create Razorpay subscription error:', error);
        return res.status(error.status || 500).json({ error: error.message || 'Unable to initialize Razorpay Autopay' });
    }
};

exports.verifyRazorpayPayment = async (req, res) => {
    try {
        const {
            orderId,
            razorpay_order_id: razorpayOrderId,
            razorpay_subscription_id: razorpaySubscriptionId,
            razorpay_payment_id: razorpayPaymentId,
            razorpay_signature: razorpaySignature
        } = req.body || {};

        if (!orderId || !razorpayPaymentId || !razorpaySignature) {
            return res.status(400).json({ error: 'Incomplete Razorpay payment details.' });
        }

        const existing = await prisma.platformSubscription.findFirst({
            where: { id: String(orderId), user_id: req.user.id }
        });
        if (!existing) {
            return res.status(404).json({ error: 'Subscription order not found.' });
        }

        const plan = PLANS[existing.plan_code];
        if (!plan) {
            return res.status(400).json({ error: 'Invalid plan on order.' });
        }

        let isValid = false;
        if (razorpaySubscriptionId) {
            isValid = razorpayService.verifySubscriptionSignature({
                razorpaySubscriptionId,
                razorpayPaymentId,
                razorpaySignature
            });
        } else if (razorpayOrderId) {
            isValid = razorpayService.verifyOrderSignature({
                razorpayOrderId,
                razorpayPaymentId,
                razorpaySignature
            });
        }

        if (!isValid) {
            return res.status(400).json({ error: 'Invalid Razorpay payment signature.' });
        }

        const now = new Date();
        const expiresAt = new Date(now.getTime() + plan.durationDays * 86400000);

        const updated = await prisma.platformSubscription.update({
            where: { id: existing.id },
            data: {
                status: 'active',
                provider_payment_id: String(razorpayPaymentId),
                payment_submitted_at: now,
                reviewed_at: now,
                reviewed_by: 'razorpay_checkout',
                starts_at: now,
                expires_at: expiresAt
            }
        });

        return res.json({
            message: `${plan.name} is now active!`,
            subscription: updated,
            entitlements: resolveEntitlements(updated, now)
        });
    } catch (error) {
        console.error('Verify Razorpay payment error:', error);
        return res.status(error.status || 500).json({ error: error.message || 'Could not verify Razorpay payment' });
    }
};

module.exports.PLANS = PLANS;
