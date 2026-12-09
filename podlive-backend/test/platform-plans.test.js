const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { PLANS } = require('../src/controllers/plan.controller');
const { GB, resolveEntitlements } = require('../src/services/platform-subscription.service');
const razorpayService = require('../src/services/razorpay.service');

test('platform plans use the configured monthly and annual INR prices and limits', () => {
    assert.equal(PLANS.plus.amountPaise, 29900);
    assert.equal(PLANS.max.amountPaise, 59900);
    assert.equal(PLANS.pro.amountPaise, 99900);
    assert.equal(PLANS.plus.durationDays, 30);

    assert.equal(PLANS.plus_annual.amountPaise, 299000);
    assert.equal(PLANS.max_annual.amountPaise, 599000);
    assert.equal(PLANS.pro_annual.amountPaise, 999000);
    assert.equal(PLANS.pro_annual.durationDays, 365);
});

test('only a verified and unexpired subscription grants paid entitlements and daily quotas', () => {
    const now = new Date('2026-08-28T00:00:00Z');
    assert.equal(resolveEntitlements({ plan_code: 'max', status: 'verification_pending' }, now).planCode, 'free');

    const plus = resolveEntitlements({ plan_code: 'plus', status: 'active', expires_at: '2026-09-28T00:00:00Z' }, now);
    assert.equal(plus.dailyLiveMinutes, 180);
    assert.equal(plus.dailyUploadLimit, 5);
    assert.equal(plus.maxUploadBytes, 2 * GB);

    const max = resolveEntitlements({ plan_code: 'max', status: 'active', expires_at: '2026-09-28T00:00:00Z' }, now);
    assert.equal(max.dailyLiveMinutes, 420);
    assert.equal(max.dailyUploadLimit, 10);
    assert.equal(max.maxUploadBytes, 4 * GB);

    const pro = resolveEntitlements({ plan_code: 'pro_annual', status: 'active', expires_at: '2027-08-28T00:00:00Z' }, now);
    assert.equal(pro.dailyLiveMinutes, 900);
    assert.equal(pro.dailyUploadLimit, 15);
    assert.equal(pro.maxUploadBytes, 5 * GB);
    assert.equal(pro.fullAccess, true);

    assert.equal(resolveEntitlements({ plan_code: 'plus', status: 'active', expires_at: '2026-07-28T00:00:00Z' }, now).planCode, 'free');
    const free = resolveEntitlements(null, now);
    assert.equal(free.fullAccess, false);
    assert.equal(free.liveMinutes, 5);
});

test('razorpay signature verification validates order and subscription HMACs', () => {
    const originalSecret = process.env.RAZORPAY_KEY_SECRET;
    const originalId = process.env.RAZORPAY_KEY_ID;
    process.env.RAZORPAY_KEY_ID = 'rzp_test_123';
    process.env.RAZORPAY_KEY_SECRET = 'super_secret_key';

    try {
        const orderSig = crypto.createHmac('sha256', 'super_secret_key').update('order_1|pay_1').digest('hex');
        assert.equal(
            razorpayService.verifyOrderSignature({ razorpayOrderId: 'order_1', razorpayPaymentId: 'pay_1', razorpaySignature: orderSig }),
            true
        );
        assert.equal(
            razorpayService.verifyOrderSignature({ razorpayOrderId: 'order_1', razorpayPaymentId: 'pay_1', razorpaySignature: 'bad_sig' }),
            false
        );

        const subSig = crypto.createHmac('sha256', 'super_secret_key').update('pay_2|sub_2').digest('hex');
        assert.equal(
            razorpayService.verifySubscriptionSignature({ razorpaySubscriptionId: 'sub_2', razorpayPaymentId: 'pay_2', razorpaySignature: subSig }),
            true
        );
    } finally {
        if (originalSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
        else process.env.RAZORPAY_KEY_SECRET = originalSecret;
        if (originalId === undefined) delete process.env.RAZORPAY_KEY_ID;
        else process.env.RAZORPAY_KEY_ID = originalId;
    }
});

test('subscription checkout routes protect user orders', () => {
    const routes = require('node:fs').readFileSync(require.resolve('../src/routes/plan.routes'), 'utf8');
    assert.match(routes, /post\('\/checkout', authMiddleware/);
    assert.match(routes, /post\('\/orders\/:id\/reference', authMiddleware/);
    assert.match(routes, /post\('\/razorpay\/order', authMiddleware/);
    assert.match(routes, /post\('\/razorpay\/subscription', authMiddleware/);
    assert.match(routes, /post\('\/razorpay\/verify', authMiddleware/);
    assert.doesNotMatch(routes, /payment-webhook|admin\/payment-reviews/);
});
