const GB = 1024 * 1024 * 1024;

const PLAN_CATALOG = Object.freeze({
    plus: {
        code: 'plus',
        tier: 'plus',
        name: 'PodLive Plus',
        billingCycle: 'monthly',
        amountPaise: 29900,
        durationDays: 30,
        benefits: [
            '3 hours/day live streaming',
            '5 video uploads/day (up to 2 GB each)',
            'Ad-free videos & 1080p playback',
            'Personalised video feed'
        ]
    },
    plus_annual: {
        code: 'plus_annual',
        tier: 'plus',
        name: 'PodLive Plus (Annual)',
        billingCycle: 'annual',
        amountPaise: 299000,
        durationDays: 365,
        benefits: [
            '3 hours/day live streaming',
            '5 video uploads/day (up to 2 GB each)',
            '2 months free vs monthly billing',
            'Ad-free videos & 1080p playback'
        ]
    },
    max: {
        code: 'max',
        tier: 'max',
        name: 'PodLive Max',
        billingCycle: 'monthly',
        amountPaise: 59900,
        durationDays: 30,
        benefits: [
            '7 hours/day live streaming',
            '10 video uploads/day (up to 4 GB each)',
            'Unlimited ad-free viewing & highest quality',
            'Unlimited podcast creation'
        ]
    },
    max_annual: {
        code: 'max_annual',
        tier: 'max',
        name: 'PodLive Max (Annual)',
        billingCycle: 'annual',
        amountPaise: 599000,
        durationDays: 365,
        benefits: [
            '7 hours/day live streaming',
            '10 video uploads/day (up to 4 GB each)',
            '2 months free vs monthly billing',
            'Unlimited ad-free viewing & highest quality'
        ]
    },
    pro: {
        code: 'pro',
        tier: 'pro',
        name: 'PodLive Pro',
        billingCycle: 'monthly',
        amountPaise: 99900,
        durationDays: 30,
        benefits: [
            '15 hours/day live streaming',
            '15 video uploads/day (up to 5 GB each)',
            'Highest available quality & ad-free viewing',
            'Priority creator limits & full studio access'
        ]
    },
    pro_annual: {
        code: 'pro_annual',
        tier: 'pro',
        name: 'PodLive Pro (Annual)',
        billingCycle: 'annual',
        amountPaise: 999000,
        durationDays: 365,
        benefits: [
            '15 hours/day live streaming',
            '15 video uploads/day (up to 5 GB each)',
            '2 months free vs monthly billing',
            'Priority creator limits & full studio access'
        ]
    }
});

const TIER_ENTITLEMENTS = Object.freeze({
    // Free accounts can open a live room for 5 minutes and upload 1 small video/day.
    free: {
        adFree: false,
        maxVideoHeight: 720,
        personalizedFeed: false,
        podcastLimit: 0,
        liveMinutes: 5,
        dailyLiveMinutes: 5,
        dailyUploadLimit: 1,
        maxUploadBytes: 512 * 1024 * 1024,
        fullAccess: false
    },
    plus: {
        adFree: true,
        maxVideoHeight: 1080,
        personalizedFeed: true,
        podcastLimit: null,
        liveMinutes: null,
        dailyLiveMinutes: 180, // 3 hours/day
        dailyUploadLimit: 5,
        maxUploadBytes: 2 * GB,
        fullAccess: true
    },
    max: {
        adFree: true,
        maxVideoHeight: null,
        personalizedFeed: true,
        podcastLimit: null,
        liveMinutes: null,
        dailyLiveMinutes: 420, // 7 hours/day
        dailyUploadLimit: 10,
        maxUploadBytes: 4 * GB,
        fullAccess: true
    },
    pro: {
        adFree: true,
        maxVideoHeight: null,
        personalizedFeed: true,
        podcastLimit: null,
        liveMinutes: null,
        dailyLiveMinutes: 900, // 15 hours/day
        dailyUploadLimit: 15,
        maxUploadBytes: 5 * GB,
        fullAccess: true
    }
});

const PLAN_ENTITLEMENTS = Object.freeze({
    free: TIER_ENTITLEMENTS.free,
    plus: TIER_ENTITLEMENTS.plus,
    plus_annual: TIER_ENTITLEMENTS.plus,
    max: TIER_ENTITLEMENTS.max,
    max_annual: TIER_ENTITLEMENTS.max,
    pro: TIER_ENTITLEMENTS.pro,
    pro_annual: TIER_ENTITLEMENTS.pro
});

const resolveEntitlements = (subscription, now = new Date()) => {
    const active = Boolean(
        subscription
        && subscription.status === 'active'
        && subscription.expires_at
        && new Date(subscription.expires_at) > now
    );
    const planCode = active && PLAN_ENTITLEMENTS[subscription.plan_code] ? subscription.plan_code : 'free';
    return { planCode, active, ...PLAN_ENTITLEMENTS[planCode] };
};

/**
 * Returns the start of the current day in IST (UTC+5:30) as a UTC Date.
 */
const getIstDayStart = (now = new Date()) => {
    const istOffsetMs = 330 * 60 * 1000;
    const istNow = new Date(now.getTime() + istOffsetMs);
    istNow.setUTCHours(0, 0, 0, 0);
    return new Date(istNow.getTime() - istOffsetMs);
};

module.exports = {
    GB,
    PLAN_CATALOG,
    TIER_ENTITLEMENTS,
    PLAN_ENTITLEMENTS,
    resolveEntitlements,
    getIstDayStart
};
