const prisma = require('../lib/prisma');
const crypto = require('crypto');
const { AccessToken } = require('livekit-server-sdk');
const fs = require('fs');
const path = require('path');
const livekitEgressService = require('../services/livekit-egress.service');
const livekitRoomService = require('../services/livekit-room.service');
const bunnyService = require('../services/bunny.service');
const { resolveEntitlements, getIstDayStart } = require('../services/platform-subscription.service');

const getUsedLiveSecondsToday = async (hostUserId, now = new Date()) => {
    const todayStart = getIstDayStart(now);
    const sessions = await prisma.liveSession.findMany({
        where: {
            host_user_id: hostUserId,
            started_at: { gte: todayStart }
        },
        select: { started_at: true, ended_at: true, status: true }
    });
    return sessions.reduce((sum, s) => {
        if (!s.started_at) return sum;
        const startMs = new Date(s.started_at).getTime();
        const endMs = s.ended_at ? new Date(s.ended_at).getTime() : (s.status === 'live' ? now.getTime() : startMs);
        return sum + Math.max(0, Math.floor((endMs - startMs) / 1000));
    }, 0);
};

const allowedVisibility = new Set(['public', 'private', 'unlisted']);
const allowedIngressTypes = new Set(['rtmp', 'whip']);

const createToken = async (roomName, participantName, canPublish = false, role = 'viewer', ttlSeconds = null, studioLayout = null) => {
    const apiKey = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;

    const stage = role === 'host' && ['speaker', 'grid', 'interview', 'classroom'].includes(studioLayout) ? {
        hidden: [],
        ...(studioLayout === 'grid' ? { focus: null } : studioLayout === 'speaker' ? {} : { focus: `${participantName}-camera` }),
        size: studioLayout === 'interview' ? 60 : studioLayout === 'classroom' ? 80 : 70,
        solo: false
    } : undefined;
    const at = new AccessToken(apiKey, apiSecret, {
        identity: participantName,
        metadata: JSON.stringify({ role, stage }),
        ...(ttlSeconds ? { ttl: Math.max(1, Math.ceil(ttlSeconds)) } : {})
    });
    at.addGrant({ roomJoin: true, room: roomName, canPublish, canSubscribe: true, canPublishData: true, canUpdateOwnMetadata: role === 'host' });

    return await at.toJwt();
};

const FREE_LIVE_SECONDS = 60 * 60; // 1 Hour free streaming trial
const remainingFreeLiveSeconds = (session, now = new Date()) => {
    if (!session?.free_access_ends_at) return null;
    return Math.floor((new Date(session.free_access_ends_at).getTime() - now.getTime()) / 1000);
};

const rejectExpiredFreeLive = async (session, res) => {
    const remaining = remainingFreeLiveSeconds(session);
    if (remaining === null || remaining > 0) return false;
    if (session.status === 'live') {
        await prisma.liveSession.update({
            where: { id: session.id },
            data: { status: 'ended', ended_at: new Date(), viewer_count: 0 }
        });
    }
    res.status(402).json({
        error: 'Your free 1-hour live streaming trial has ended. Subscribe to a plan to continue streaming.',
        code: 'payment_required'
    });
    return true;
};

const publicUserSelect = {
    id: true,
    unique_handle: true,
    display_name: true,
    avatar_url: true,
    is_verified: true
};

const sanitizeSession = (session, includeSecrets = false) => {
    if (!session) return session;
    const { stream_key, ingest_url, ...safeSession } = session;
    if (includeSecrets) {
        safeSession.stream_key = stream_key;
        safeSession.ingest_url = ingest_url;
    }
    return safeSession;
};

const extractIngressConfig = (ingress) => ({
    id: ingress?.ingressId || ingress?.ingress_id || ingress?.id || null,
    url: ingress?.url || ingress?.ingressUrl || ingress?.rtmpUrl || ingress?.whipUrl || ingress?.state?.url || null,
    streamKey: ingress?.streamKey || ingress?.stream_key || ingress?.key || ingress?.state?.streamKey || null
});

const safeNumber = (value, fallback = 0) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
};

const serializeVideo = (video) => video ? {
    ...video,
    filesize: video.filesize?.toString?.() || video.filesize,
    views: video.views?.toString?.() || video.views,
    watch_time: video.watch_time?.toString?.() || video.watch_time
} : null;

const refreshBunnyVideoStatus = async (session) => {
    if (!session?.video || !['queued', 'processing'].includes(session.video.processing_status)) return session;

    try {
        const recUrl = session.recording_url || '';
        // Skip Bunny refresh for Telegram-stored or non-absolute URLs
        if (!recUrl || recUrl.startsWith('/') || recUrl.includes('stream-telegram')) return session;

        const pathname = new URL(recUrl).pathname;
        const bunnyVideoId = pathname.split('/').filter(Boolean)[0];
        if (!bunnyVideoId) return session;

        const bunnyVideo = await bunnyService.getVideo(bunnyVideoId);
        const isReady = bunnyVideo?.encodeProgress >= 100 || bunnyVideo?.status === 4;
        const isFailed = [5, 6].includes(bunnyVideo?.status);
        if (!isReady && !isFailed) return session;

        const video = await prisma.video.update({
            where: { id: session.video.id },
            data: isReady ? {
                processing_status: 'ready',
                duration_seconds: bunnyVideo.length || undefined,
                resolution: bunnyVideo.width && bunnyVideo.height ? `${bunnyVideo.width}x${bunnyVideo.height}` : undefined
            } : { processing_status: 'failed' }
        });
        return { ...session, video };
    } catch (error) {
        console.warn(`[Live] Bunny status refresh skipped: ${error.message}`);
        return session;
    }
};

const getHostOwnedSession = async (sessionId, userId) => {
    const session = await prisma.liveSession.findUnique({ where: { id: sessionId } });
    if (!session || session.host_user_id !== userId) {
        return null;
    }
    return session;
};

const hashInviteToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

const redeemPrivateInvite = async (session, userId, rawToken) => {
    if (session.host_user_id === userId) return true;
    if (!userId) return false;

    // An accepted stage invitation is also an explicit host authorization.
    // This keeps private stage guests working after refresh/reconnect without
    // requiring a second, separate audience invite link.
    const acceptedStageInvite = await prisma.stageInvite.findFirst({
        where: { session_id: session.id, invitee_id: userId, status: 'accepted' }
    });
    if (acceptedStageInvite) return true;

    if (!rawToken) return false;
    const invite = await prisma.liveAccessInvite.findUnique({ where: { token_hash: hashInviteToken(rawToken) } });
    if (!invite || invite.session_id !== session.id || invite.revoked_at || (invite.expires_at && invite.expires_at <= new Date())) return false;
    if (invite.allowed_user_id && invite.allowed_user_id !== userId) return false;
    if (invite.redeemed_by && invite.redeemed_by !== userId) return false;
    if (!invite.redeemed_by && invite.use_count >= invite.max_uses) return false;
    if (!invite.redeemed_by) {
        await prisma.liveAccessInvite.update({ where: { id: invite.id }, data: { redeemed_by: userId, use_count: { increment: 1 } } });
    }
    return true;
};

exports.createAccessInvite = async (req, res) => {
    try {
        const session = await getHostOwnedSession(req.params.id, req.user.id);
        if (!session) return res.status(404).json({ error: 'Live session not found' });
        if (session.visibility !== 'private') return res.status(409).json({ error: 'Invite links are only needed for private podcasts' });
        const rawToken = crypto.randomBytes(32).toString('base64url');
        const expiresAt = req.body.expiresAt ? new Date(req.body.expiresAt) : null;
        if (expiresAt && Number.isNaN(expiresAt.getTime())) return res.status(400).json({ error: 'Invalid expiresAt' });
        let allowedUserId = req.body.userId || null;
        if (!allowedUserId && req.body.handle) {
            const user = await prisma.user.findUnique({ where: { unique_handle: String(req.body.handle).replace(/^@/, '') } });
            if (!user) return res.status(404).json({ error: 'Allowed user not found' });
            allowedUserId = user.id;
        }
        const invite = await prisma.liveAccessInvite.create({
            data: { session_id: session.id, token_hash: hashInviteToken(rawToken), created_by: req.user.id, allowed_user_id: allowedUserId, max_uses: 1, expires_at: expiresAt }
        });
        res.status(201).json({ invite: { ...invite, token_hash: undefined }, token: rawToken, joinPath: `/live/${session.id}?invite=${rawToken}` });
    } catch (error) {
        console.error('[Live] create access invite error:', error);
        res.status(500).json({ error: 'Failed to create private live invite' });
    }
};

exports.listAccessInvites = async (req, res) => {
    try {
        const session = await getHostOwnedSession(req.params.id, req.user.id);
        if (!session) return res.status(404).json({ error: 'Live session not found' });
        const invites = await prisma.liveAccessInvite.findMany({ where: { session_id: session.id }, select: { id: true, allowed_user_id: true, redeemed_by: true, use_count: true, max_uses: true, expires_at: true, revoked_at: true, created_at: true }, orderBy: { created_at: 'desc' } });
        res.json({ invites });
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch private live invites' });
    }
};

exports.revokeAccessInvite = async (req, res) => {
    try {
        const session = await getHostOwnedSession(req.params.id, req.user.id);
        if (!session) return res.status(404).json({ error: 'Live session not found' });
        await prisma.liveAccessInvite.updateMany({ where: { id: req.params.inviteId, session_id: session.id }, data: { revoked_at: new Date() } });
        res.json({ message: 'Private live invite revoked' });
    } catch (error) {
        res.status(500).json({ error: 'Failed to revoke private live invite' });
    }
};

exports.createLiveSession = async (req, res) => {
    try {
        const {
            title,
            description,
            category,
            thumbnail_url,
            visibility = 'public',
            scheduled_at,
            goLiveNow = true,
            low_latency = true,
            chat_enabled = true,
            moderation_enabled = true
            , brand_color = '#7C3AED'
            , audience_mode = 'everyone'
            , studio_config = null
        } = req.body;
        const host_user_id = req.user.id;

        if (category != null && (typeof category !== 'string' || category.trim().length > 60)) {
            return res.status(400).json({ error: 'Category must be 60 characters or fewer.' });
        }

        if (!title) {
            return res.status(400).json({ error: 'Title is required to go live.' });
        }
        if (!allowedVisibility.has(visibility)) {
            return res.status(400).json({ error: 'visibility must be public, private or unlisted' });
        }

        const platformSubscription = await prisma.platformSubscription.findFirst({
            where: { user_id: host_user_id, status: 'active', expires_at: { gt: new Date() } },
            orderBy: { expires_at: 'desc' }
        });
        const entitlements = resolveEntitlements(platformSubscription);
        let remainingDailySeconds = null;
        if (entitlements.fullAccess && typeof entitlements.dailyLiveMinutes === 'number') {
            const usedSecondsToday = await getUsedLiveSecondsToday(host_user_id);
            remainingDailySeconds = Math.max(0, entitlements.dailyLiveMinutes * 60 - usedSecondsToday);
            if (remainingDailySeconds <= 0) {
                return res.status(403).json({
                    error: `Daily live streaming limit (${Math.round(entitlements.dailyLiveMinutes / 60)} hours/day) reached. Upgrade your plan for more hours.`,
                    code: 'daily_live_limit_reached'
                });
            }
        }

        const livekit_room_name = `room-${crypto.randomBytes(8).toString('hex')}`;
        const shouldStartNow = goLiveNow !== false && !scheduled_at;
        const sessionDurationSeconds = entitlements.fullAccess ? remainingDailySeconds : FREE_LIVE_SECONDS;
        const freeAccessEndsAt = !shouldStartNow || !sessionDurationSeconds
            ? null
            : new Date(Date.now() + sessionDurationSeconds * 1000);

        const newSession = await prisma.liveSession.create({
            data: {
                host_user_id,
                title,
                description,
                thumbnail_url,
                category: category?.trim() || null,
                visibility,
                scheduled_at: scheduled_at ? new Date(scheduled_at) : null,
                status: shouldStartNow ? 'live' : 'scheduled',
                livekit_room_name,
                dvr_enabled: false,
                low_latency,
                chat_enabled,
                moderation_enabled,
                brand_color,
                audience_mode,
                replay_enabled: false,
                studio_config,
                started_at: shouldStartNow ? new Date() : null,
                free_access_ends_at: freeAccessEndsAt,
            }
        });

        res.status(201).json({
            message: 'Live session created successfully',
            session: sanitizeSession(newSession, true),
            subscription: {
                planCode: entitlements.planCode,
                fullAccess: entitlements.fullAccess,
                remainingPodcasts: entitlements.podcastLimit === null ? null : Math.max(0, entitlements.podcastLimit - 1),
                freeLiveEndsAt: freeAccessEndsAt
            },
            livekitUrl: process.env.LIVEKIT_URL,
            hlsEnabled: false,
            realtimeOnly: true
        });

    } catch (error) {
        console.error('Create Live Session Error:', error);
        res.status(500).json({
            error: 'Internal Server Error',
            message: error.message,
            code: error.code || error.errorCode
        });
    }
};

exports.startLiveSession = async (req, res) => {
    try {
        const { id } = req.params;
        const session = await prisma.liveSession.findUnique({ where: { id }, include: { host: true } });

        if (!session || session.host_user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized to start this session' });
        }
        if (await rejectExpiredFreeLive(session, res)) return;
        const subscription = await prisma.platformSubscription.findFirst({
            where: { user_id: req.user.id, status: 'active', expires_at: { gt: new Date() } },
            orderBy: { expires_at: 'desc' }
        });
        const entitlements = resolveEntitlements(subscription);
        let freeAccessEndsAt = null;
        if (entitlements.fullAccess && typeof entitlements.dailyLiveMinutes === 'number') {
            const usedSecondsToday = await getUsedLiveSecondsToday(req.user.id);
            const remainingDailySeconds = Math.max(0, entitlements.dailyLiveMinutes * 60 - usedSecondsToday);
            if (remainingDailySeconds <= 0) {
                return res.status(403).json({
                    error: `Daily live streaming limit (${Math.round(entitlements.dailyLiveMinutes / 60)} hours/day) reached. Upgrade your plan for more hours.`,
                    code: 'daily_live_limit_reached'
                });
            }
            freeAccessEndsAt = session.free_access_ends_at || new Date(Date.now() + remainingDailySeconds * 1000);
        } else if (!entitlements.fullAccess) {
            freeAccessEndsAt = session.free_access_ends_at || new Date(Date.now() + FREE_LIVE_SECONDS * 1000);
        }

        const updatedSession = await prisma.liveSession.update({
            where: { id },
            data: {
                status: 'live',
                started_at: session.started_at || new Date(),
                ended_at: null,
                free_access_ends_at: freeAccessEndsAt
            }
        });

        const token = await createToken(session.livekit_room_name, session.host.unique_handle, true, 'host', remainingFreeLiveSeconds({ ...session, free_access_ends_at: freeAccessEndsAt }));

        if (req.io) {
            req.io.emit('live_started', sanitizeSession(updatedSession));
        }

        res.json({
            token,
            roomName: session.livekit_room_name,
            title: session.title,
            livekitUrl: process.env.LIVEKIT_URL,
            session: sanitizeSession(updatedSession),
            realtimeOnly: true
        });
    } catch (error) {
        console.error('Start Live Session Error:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

exports.endLiveSession = async (req, res) => {
    try {
        const { id } = req.params;
        const session = await prisma.liveSession.findUnique({ where: { id } });

        if (!session || session.host_user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized to end this session' });
        }

        if (session.livekit_ingress_id) {
            livekitEgressService.deleteIngress(session.livekit_ingress_id).catch((error) => {
                console.error('[Live] delete ingress failed:', error.message);
            });
        }

        const updatedSession = await prisma.liveSession.update({
            where: { id },
            data: {
                status: 'ended',
                ended_at: new Date(),
                livekit_egress_id: null,
                livekit_ingress_id: null,
                viewer_count: 0,
                is_processing: false,
                dvr_enabled: false,
                hls_url: null,
                recording_url: null
            }
        });

        if (req.io) {
            req.io.to(id).emit('podcast_ended', sanitizeSession(updatedSession));
            req.io.emit('live_ended', { id });
        }

        res.json({ message: 'Live session ended successfully', session: updatedSession });
    } catch (error) {
        console.error('End Live Session Error:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

// Public guest token — no login required, viewer-only (canPublish: false)
exports.getGuestToken = async (req, res) => {
    try {
        const { id } = req.params;
        let session = await prisma.liveSession.findUnique({ where: { id } });

        if (!session || session.status !== 'live') {
            return res.status(404).json({ error: 'Active live session not found' });
        }
        if (session.visibility === 'private') {
            return res.status(403).json({ error: 'This live stream is private' });
        }
        if (await rejectExpiredFreeLive(session, res)) return;

        // Auto-generate livekit_room_name if missing
        if (!session.livekit_room_name) {
            const roomName = `room-${crypto.randomBytes(8).toString('hex')}`;
            session = await prisma.liveSession.update({
                where: { id },
                data: { livekit_room_name: roomName }
            });
        }

        // Generate anonymous viewer identity
        const identity = `viewer-${crypto.randomBytes(4).toString('hex')}`;
        const token = await createToken(session.livekit_room_name, identity, false, 'viewer', remainingFreeLiveSeconds(session));

        res.json({
            token,
            roomName: session.livekit_room_name,
            title: session.title,
            livekitUrl: process.env.LIVEKIT_URL,
            isHost: false,
            isGuest: true,
            isStage: false,
            role: 'viewer',
            permissions: {
                canPublish: false,
                canSubscribe: true,
                canPublishData: true
            },
            chatEnabled: session.chat_enabled
        });
    } catch (error) {
        console.error('Get Guest Token Error:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

exports.getViewerToken = async (req, res) => {
    try {
        const { id } = req.params;
        let session = await prisma.liveSession.findUnique({ where: { id } });

        if (!session) {
            return res.status(404).json({ error: 'Live session not found' });
        }
        const userId = req.user?.id || null;
        const isHost = Boolean(userId && session.host_user_id === userId);

        // Allow host to join scheduled sessions and auto-start them
        if (session.status !== 'live') {
            if (!isHost) {
                return res.status(404).json({ error: 'Active live session not found' });
            }
            session = await prisma.liveSession.update({
                where: { id },
                data: {
                    status: 'live',
                    started_at: session.started_at || new Date()
                }
            });
        }
        if (await rejectExpiredFreeLive(session, res)) return;

        if (session.visibility === 'private' && !await redeemPrivateInvite(session, userId, req.query.invite)) {
            return res.status(403).json({ error: 'This live stream is private' });
        }

        // Auto-generate livekit_room_name if missing
        if (!session.livekit_room_name) {
            const roomName = `room-${crypto.randomBytes(8).toString('hex')}`;
            session = await prisma.liveSession.update({
                where: { id },
                data: { livekit_room_name: roomName }
            });
        }

        const user = userId ? await prisma.user.findUnique({ where: { id: userId } }) : null;
        const identity = user ? (user.unique_handle || user.display_name || `user-${user.id.slice(0, 8)}`) : `viewer-${crypto.randomBytes(4).toString('hex')}`;

        let stageInvite = null;
        if (userId && !isHost) {
            stageInvite = await prisma.stageInvite.findFirst({
                where: {
                    session_id: id,
                    invitee_id: userId,
                    status: 'accepted'
                },
                orderBy: { invited_at: 'desc' }
            });
        }

        const canPublish = isHost || Boolean(stageInvite);
        const role = isHost ? 'host' : (stageInvite ? 'stage' : 'viewer');
        const token = await createToken(session.livekit_room_name, identity, canPublish, role, remainingFreeLiveSeconds(session), session.studio_config?.layout);

        res.json({
            token,
            roomName: session.livekit_room_name,
            livekitUrl: process.env.LIVEKIT_URL,
            isHost,
            isStage: Boolean(stageInvite),
            role,
            freeAccessEndsAt: session.free_access_ends_at,
            permissions: {
                canPublish,
                canSubscribe: true,
                canPublishData: true
            },
            chatEnabled: session.chat_enabled
        });
    } catch (error) {
        console.error('Get Viewer Token Error:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

exports.upgradeViewerToken = async (req, res) => {
    try {
        const { id } = req.params;
        let session = await prisma.liveSession.findUnique({ where: { id } });

        if (!session || session.status !== 'live') {
            return res.status(404).json({ error: 'Active live session not found' });
        }
        if (await rejectExpiredFreeLive(session, res)) return;

        // Auto-generate livekit_room_name if missing
        if (!session.livekit_room_name) {
            const roomName = `room-${crypto.randomBytes(8).toString('hex')}`;
            session = await prisma.liveSession.update({
                where: { id },
                data: { livekit_room_name: roomName }
            });
        }

        const user = await prisma.user.findUnique({ where: { id: req.user.id } });
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        const isHost = session.host_user_id === req.user.id;
        let stageInvite = isHost ? null : await prisma.stageInvite.findFirst({
            where: {
                session_id: id,
                invitee_id: req.user.id,
                status: { in: ['pending', 'accepted'] }
            },
            orderBy: { invited_at: 'desc' }
        });
        if (!isHost && !stageInvite) {
            return res.status(403).json({ error: 'Only the host or accepted stage guests can publish to this live session' });
        }
        if (stageInvite && stageInvite.status === 'pending') {
            stageInvite = await prisma.stageInvite.update({
                where: { id: stageInvite.id },
                data: { status: 'accepted', accepted_at: new Date() }
            });
            if (req.io) {
                req.io.to(id).emit('stage_guest_joined', {
                    invite: stageInvite,
                    user,
                    permissions: { canPublish: true, canSubscribe: true, canPublishData: true }
                });
                req.io.to(session.host_user_id).emit('invite_accepted', {
                    sessionId: id,
                    invite: stageInvite,
                    invitee: {
                        id: user.id,
                        unique_handle: user.unique_handle,
                        display_name: user.display_name,
                        avatar_url: user.avatar_url,
                        is_verified: user.is_verified
                    },
                    inviteeHandle: user.unique_handle
                });
            }
        }

        const identity = user.unique_handle || user.display_name || `user-${user.id.slice(0, 8)}`;
        const token = await createToken(session.livekit_room_name, identity, true, isHost ? 'host' : 'stage', remainingFreeLiveSeconds(session), session.studio_config?.layout);

        res.json({
            token,
            roomName: session.livekit_room_name,
            livekitUrl: process.env.LIVEKIT_URL,
            isHost,
            isStage: !isHost,
            role: isHost ? 'host' : 'stage',
            permissions: {
                canPublish: true,
                canSubscribe: true,
                canPublishData: true
            }
        });
    } catch (error) {
        console.error('Upgrade Viewer Token Error:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

exports.getActiveLives = async (req, res) => {
    try {
        const sessions = await prisma.liveSession.findMany({
            where: {
                status: 'live',
                visibility: { in: ['public', 'unlisted'] }
            },
            include: { host: { select: publicUserSelect } },
            orderBy: { started_at: 'desc' }
        });
        res.json(sessions.map((session) => sanitizeSession(session)));
    } catch (error) {
        console.error('Get Active Lives Error:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

exports.getScheduledLives = async (req, res) => {
    try {
        const sessions = await prisma.liveSession.findMany({
            where: {
                status: 'scheduled',
                visibility: { in: ['public', 'unlisted'] }
            },
            include: { host: { select: publicUserSelect } },
            orderBy: [{ scheduled_at: 'asc' }, { created_at: 'desc' }]
        });
        res.json(sessions.map((session) => sanitizeSession(session)));
    } catch (error) {
        console.error('Get Scheduled Lives Error:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

exports.getSessionStats = async (req, res) => {
    try {
        const { id } = req.params;
        const session = await prisma.liveSession.findUnique({ where: { id } });

        if (!session) {
            return res.json({ status: 'ended', viewer_count: 0, viewer_count_peak: 0 });
        }

        res.json({
            viewer_count_peak: session.viewer_count_peak,
            viewer_count: session.viewer_count,
            status: session.status,
            likes: session.like_count,
            gifts: session.gift_count,
            super_chat_amount: session.super_chat_amount,
            started_at: session.started_at,
            ended_at: session.ended_at
        });
    } catch (error) {
        console.error('Get Session Stats Error:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

exports.getRecordingDetails = async (req, res) => {
    try {
        const { id } = req.params;
        let session = await prisma.liveSession.findUnique({
            where: { id },
            include: {
                host: true,
                video: true,
                chat_messages: {
                    where: { is_deleted: false },
                    orderBy: { created_at: 'asc' },
                    take: 200
                }
            }
        });

        if (!session) {
            return res.status(404).json({ error: 'Live session not found' });
        }
        session = await refreshBunnyVideoStatus(session);
        if (session.visibility === 'private' && session.host_user_id !== req.user?.id) {
            const grant = req.user?.id && session.video ? await prisma.videoAccessGrant.findUnique({
                where: { video_id_user_id: { video_id: session.video.id, user_id: req.user.id } }
            }) : null;
            if (!grant || (grant.expires_at && grant.expires_at <= new Date())) {
                return res.status(404).json({ error: 'Live session not found' });
            }
        }

        const { host, video, ...sessionData } = session;
        const { password_hash, email, cheetchat_user_id, total_views, total_likes, ...publicHost } = host;

        // Convert relative Telegram stream URLs to absolute URLs for the browser
        const baseUrl = `${req.protocol}://${req.get('host')}`;
        const resolveStreamUrl = (url) => {
            if (!url) return url;
            if (url.startsWith('/')) return `${baseUrl}${url}`;
            return url;
        };

        res.json({
            ...sessionData,
            recording_url: resolveStreamUrl(sessionData.recording_url),
            views: video?.views?.toString?.() || sessionData.views,
            video: serializeVideo(video),
            realtimeOnly: true,
            host: {
                ...publicHost,
                total_views: total_views?.toString?.() || total_views,
                total_likes: total_likes?.toString?.() || total_likes
            }
        });

    } catch (error) {
        console.error('Get Recording Details Error:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

exports.getSessionDetails = async (req, res) => {
    try {
        const session = await prisma.liveSession.findUnique({
            where: { id: req.params.id },
            include: { host: { select: publicUserSelect }, video: true }
        });
        if (!session) return res.status(404).json({ error: 'Session not found' });
        if (session.visibility === 'private' && !await redeemPrivateInvite(session, req.user?.id, req.query.invite)) {
            return res.status(404).json({ error: 'Session not found' });
        }
        res.json({ ...sanitizeSession(session), video: serializeVideo(session.video) });
    } catch (error) {
        console.error('Get Session Details Error:', error);
        res.status(500).json({ error: 'Failed to fetch session' });
    }
};

exports.addComment = async (req, res) => {
    try {
        const { id } = req.params;
        const { message, type = 'message', amount } = req.body;
        const normalizedAmount = safeNumber(amount);
        const session = await prisma.liveSession.findUnique({ where: { id } });
        const isUploadedVideo = session?.status === 'ended' && Boolean(session.recording_url);
        if (!session || (!['live', 'scheduled'].includes(session.status) && !isUploadedVideo)) {
            return res.status(404).json({ error: 'Live session not found' });
        }
        if (!session.chat_enabled) {
            return res.status(403).json({ error: 'Live chat is disabled for this session' });
        }

        const user = await prisma.user.findUnique({ where: { id: req.user.id } });

        if (!message || message.trim() === '') {
            return res.status(400).json({ error: 'Comment message is required' });
        }
        if (!['message', 'gift', 'super_chat'].includes(type)) {
            return res.status(400).json({ error: 'Unsupported live message type' });
        }
        if (['gift', 'super_chat'].includes(type)) {
            return res.status(503).json({ error: 'Paid live interactions are temporarily unavailable until payment verification is configured', code: 'PAYMENTS_NOT_CONFIGURED' });
        }
        if (message.trim().length > 500) return res.status(400).json({ error: 'Comment must be 500 characters or fewer' });

        const newComment = await prisma.chatMessage.create({
            data: {
                session_id: id,
                sender_handle: user.unique_handle,
                message: message.trim(),
                type,
                amount: amount ? normalizedAmount : null,
                created_at: new Date()
            }
        });

        if (type === 'gift') {
            await prisma.liveSession.update({
                where: { id },
                data: { gift_count: { increment: 1 } }
            });
        }
        if (type === 'super_chat') {
            await prisma.liveSession.update({
                where: { id },
                data: { super_chat_amount: { increment: normalizedAmount } }
            });
        }

        if (req.io) {
            req.io.to(id).emit('receive_chat_message', {
                id: newComment.id,
                senderHandle: user.unique_handle,
                message: newComment.message,
                type: newComment.type,
                amount: newComment.amount,
                created_at: newComment.created_at
            });
        }

        res.status(201).json({
            message: 'Comment added successfully',
            comment: newComment
        });

    } catch (error) {
        console.error('Add Comment Error:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

exports.toggleLike = async (req, res) => {
    try {
        const { id } = req.params;
        const { type = 'like' } = req.body; // 'like' or 'dislike'
        const user_id = req.user.id;

        if (!['like', 'dislike'].includes(type)) {
            return res.status(400).json({ error: 'Invalid reaction type' });
        }

        const session = await prisma.liveSession.findUnique({ where: { id } });
        if (!session) {
            return res.status(404).json({ error: 'Live session not found' });
        }

        const existingLike = await prisma.like.findUnique({
            where: {
                user_id_session_id: {
                    user_id,
                    session_id: id
                }
            }
        });

        let likeDelta = 0;
        let dislikeDelta = 0;

        if (existingLike) {
            if (existingLike.type === type) {
                // Remove reaction (unlike / undislike)
                await prisma.like.delete({ where: { id: existingLike.id } });
                if (type === 'like') likeDelta = -1;
                else dislikeDelta = -1;
            } else {
                // Change reaction (like -> dislike or dislike -> like)
                await prisma.like.update({
                    where: { id: existingLike.id },
                    data: { type }
                });
                if (type === 'like') {
                    likeDelta = 1;
                    dislikeDelta = -1;
                } else {
                    likeDelta = -1;
                    dislikeDelta = 1;
                }
            }
        } else {
            // New reaction
            await prisma.like.create({
                data: { user_id, session_id: id, type }
            });
            if (type === 'like') likeDelta = 1;
            else dislikeDelta = 1;
        }

        const updatedSession = await prisma.liveSession.update({
            where: { id },
            data: {
                like_count: { increment: likeDelta },
                dislike_count: { increment: dislikeDelta }
            }
        });

        if (req.io) {
            req.io.to(id).emit('live_like_update', {
                sessionId: id,
                likeCount: updatedSession.like_count,
                dislikeCount: updatedSession.dislike_count
            });
        }

        res.json({
            liked: existingLike && existingLike.type === type ? false : (type === 'like'),
            disliked: existingLike && existingLike.type === type ? false : (type === 'dislike'),
            like_count: updatedSession.like_count,
            dislike_count: updatedSession.dislike_count
        });

    } catch (error) {
        console.error("Toggle reaction error:", error);
        res.status(500).json({ error: 'Failed to toggle reaction' });
    }
};

exports.createIngress = async (req, res) => {
    try {
        const { id } = req.params;
        const { type = 'rtmp' } = req.body;

        if (!allowedIngressTypes.has(type)) {
            return res.status(400).json({ error: 'type must be rtmp or whip' });
        }

        const session = await prisma.liveSession.findUnique({ where: { id } });
        if (!session || session.host_user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized to create ingress for this session' });
        }
        const subscription = await prisma.platformSubscription.findFirst({
            where: { user_id: req.user.id, status: 'active', expires_at: { gt: new Date() } },
            orderBy: { expires_at: 'desc' }
        });
        if (!resolveEntitlements(subscription).fullAccess) {
            return res.status(402).json({ error: 'OBS/RTMP streaming requires an approved paid plan.', code: 'payment_required' });
        }
        if (!livekitEgressService.isIngressEnabled()) {
            return res.status(202).json({
                enabled: false,
                message: 'LiveKit ingress is disabled. Set ENABLE_LIVEKIT_INGRESS=true to create OBS/RTMP inputs.'
            });
        }
        if (session.livekit_ingress_id && session.ingest_url) {
            return res.json({
                enabled: true,
                type: session.ingress_type,
                ingestUrl: session.ingest_url,
                streamKey: session.stream_key,
                session: sanitizeSession(session, true)
            });
        }

        const ingress = await livekitEgressService.createIngress(session, type);
        const config = extractIngressConfig(ingress);

        const updatedSession = await prisma.liveSession.update({
            where: { id },
            data: {
                livekit_ingress_id: config.id,
                ingress_type: type,
                ingest_url: config.url,
                stream_key: config.streamKey
            }
        });

        res.status(201).json({
            enabled: true,
            type,
            ingestUrl: config.url,
            streamKey: config.streamKey,
            session: sanitizeSession(updatedSession, true)
        });
    } catch (error) {
        console.error('Create Ingress Error:', error);
        res.status(500).json({ error: 'Failed to create live ingress', details: error.message });
    }
};

exports.getObsConfig = async (req, res) => {
    try {
        const { id } = req.params;
        const session = await prisma.liveSession.findUnique({ where: { id } });

        if (!session || session.host_user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized to view stream settings' });
        }

        res.json({
            enabled: Boolean(session.ingest_url && session.stream_key),
            type: session.ingress_type,
            ingestUrl: session.ingest_url,
            streamKey: session.stream_key,
            roomName: session.livekit_room_name,
            hlsUrl: session.hls_url,
            livekitUrl: process.env.LIVEKIT_URL
        });
    } catch (error) {
        console.error('Get OBS Config Error:', error);
        res.status(500).json({ error: 'Failed to fetch OBS config' });
    }
};

exports.updateLiveSettings = async (req, res) => {
    try {
        const { id } = req.params;
        const { title, description, category, visibility, scheduled_at, chat_enabled, moderation_enabled, low_latency, brand_color, audience_mode, studio_config } = req.body;

        if (visibility && !allowedVisibility.has(visibility)) {
            return res.status(400).json({ error: 'visibility must be public, private or unlisted' });
        }

        const existing = await prisma.liveSession.findUnique({ where: { id } });
        if (!existing || existing.host_user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized to update this session' });
        }

        const session = await prisma.liveSession.update({
            where: { id },
            data: {
                ...(title !== undefined ? { title } : {}),
                ...(description !== undefined ? { description } : {}),
                ...(category !== undefined ? { category } : {}),
                ...(visibility !== undefined ? { visibility } : {}),
                ...(scheduled_at !== undefined ? { scheduled_at: scheduled_at ? new Date(scheduled_at) : null } : {}),
                ...(chat_enabled !== undefined ? { chat_enabled } : {}),
                ...(moderation_enabled !== undefined ? { moderation_enabled } : {}),
                dvr_enabled: false,
                ...(low_latency !== undefined ? { low_latency } : {})
                , ...(brand_color !== undefined ? { brand_color } : {})
                , ...(audience_mode !== undefined ? { audience_mode } : {})
                , replay_enabled: false
                , ...(studio_config !== undefined ? { studio_config } : {})
            }
        });

        if (req.io) {
            req.io.to(id).emit('live_settings_updated', sanitizeSession(session));
        }

        res.json({ message: 'Live settings updated', session: sanitizeSession(session, true) });
    } catch (error) {
        console.error('Update Live Settings Error:', error);
        res.status(500).json({ error: 'Failed to update live settings' });
    }
};

exports.moderateMessage = async (req, res) => {
    try {
        const { id, messageId } = req.params;
        const { action } = req.body;

        const session = await prisma.liveSession.findUnique({ where: { id } });
        if (!session || session.host_user_id !== req.user.id) {
            return res.status(403).json({ error: 'Unauthorized to moderate this session' });
        }
        if (!['delete', 'pin', 'unpin'].includes(action)) {
            return res.status(400).json({ error: 'action must be delete, pin or unpin' });
        }

        const data = action === 'delete'
            ? { is_deleted: true, message: '[deleted]', moderated_at: new Date() }
            : { is_pinned: action === 'pin', moderated_at: new Date() };

        const updateResult = await prisma.chatMessage.updateMany({
            where: { id: messageId, session_id: id },
            data
        });

        if (updateResult.count === 0) {
            return res.status(404).json({ error: 'Live message not found' });
        }

        const message = await prisma.chatMessage.findUnique({ where: { id: messageId } });

        if (req.io) {
            req.io.to(id).emit('live_message_moderated', { messageId, action, message });
        }

        res.json({ message: 'Moderation action applied', chatMessage: message });
    } catch (error) {
        console.error('Moderate Message Error:', error);
        res.status(500).json({ error: 'Failed to moderate message' });
    }
};

exports.getLiveParticipants = async (req, res) => {
    try {
        const { id } = req.params;
        const session = await getHostOwnedSession(id, req.user.id);
        if (!session) {
            return res.status(403).json({ error: 'Unauthorized to view participants for this session' });
        }
        if (!livekitRoomService.hasLiveKitConfig()) {
            return res.status(503).json({ error: 'LiveKit is not configured' });
        }

        const participants = await livekitRoomService.listParticipants(session.livekit_room_name);
        res.json({
            roomName: session.livekit_room_name,
            participants: participants.map((participant) => ({
                sid: participant.sid,
                identity: participant.identity,
                name: participant.name,
                state: participant.state,
                joinedAt: participant.joinedAt,
                permission: participant.permission,
                tracks: participant.tracks
            }))
        });
    } catch (error) {
        console.error('Get Live Participants Error:', error);
        res.status(500).json({ error: 'Failed to fetch live participants', details: error.message });
    }
};

exports.removeLiveParticipant = async (req, res) => {
    try {
        const { id } = req.params;
        const { identity } = req.body;
        const session = await getHostOwnedSession(id, req.user.id);

        if (!session) {
            return res.status(403).json({ error: 'Unauthorized to moderate this session' });
        }
        if (!identity) {
            return res.status(400).json({ error: 'identity is required' });
        }
        const targetUser = await prisma.user.findFirst({
            where: { unique_handle: identity },
            select: publicUserSelect
        });
        if (targetUser?.id === session.host_user_id) {
            return res.status(400).json({ error: 'Host cannot be removed from their own live session' });
        }
        if (!livekitRoomService.hasLiveKitConfig()) {
            return res.status(503).json({ error: 'LiveKit is not configured' });
        }

        await livekitRoomService.removeParticipant(session.livekit_room_name, identity);

        if (targetUser) {
            await prisma.stageInvite.updateMany({
                where: { session_id: id, invitee_id: targetUser.id, status: 'accepted' },
                data: { status: 'ended', left_at: new Date() }
            });
        }

        if (req.io) {
            req.io.to(id).emit('live_participant_removed', { identity });
            if (targetUser) {
                req.io.to(targetUser.id).emit('guest_removed', { sessionId: id, identity });
            }
        }

        res.json({ message: 'Participant removed', identity });
    } catch (error) {
        console.error('Remove Live Participant Error:', error);
        res.status(500).json({ error: 'Failed to remove participant', details: error.message });
    }
};

exports.updateParticipantPermissions = async (req, res) => {
    try {
        const { id } = req.params;
        const { identity, canPublish = false, canSubscribe = true, canPublishData = true } = req.body;
        const session = await getHostOwnedSession(id, req.user.id);

        if (!session) {
            return res.status(403).json({ error: 'Unauthorized to moderate this session' });
        }
        if (!identity) {
            return res.status(400).json({ error: 'identity is required' });
        }
        const targetUser = await prisma.user.findFirst({
            where: { unique_handle: identity },
            select: publicUserSelect
        });
        if (targetUser?.id === session.host_user_id && !canPublish) {
            return res.status(400).json({ error: 'Host publish permission cannot be disabled here' });
        }
        if (canPublish && targetUser?.id !== session.host_user_id) {
            const activeInvite = targetUser ? await prisma.stageInvite.findFirst({
                where: { session_id: id, invitee_id: targetUser.id, status: 'accepted' }
            }) : null;
            if (!activeInvite) {
                return res.status(403).json({ error: 'User must accept a stage invite before publish permission is allowed' });
            }
        }
        if (!livekitRoomService.hasLiveKitConfig()) {
            return res.status(503).json({ error: 'LiveKit is not configured' });
        }

        const participant = await livekitRoomService.updateParticipantPermissions(session.livekit_room_name, identity, {
            canPublish,
            canSubscribe,
            canPublishData
        });

        if (req.io) {
            req.io.to(id).emit('live_participant_permissions_updated', {
                identity,
                canPublish,
                canSubscribe,
                canPublishData
            });
            if (targetUser) {
                req.io.to(targetUser.id).emit('stage_permissions_updated', {
                    sessionId: id,
                    canPublish,
                    canSubscribe,
                    canPublishData
                });
            }
        }

        res.json({ message: 'Participant permissions updated', participant });
    } catch (error) {
        console.error('Update Participant Permissions Error:', error);
        res.status(500).json({ error: 'Failed to update participant permissions', details: error.message });
    }
};

exports.viewerHeartbeat = async (req, res) => {
    res.status(410).json({ error: 'Client supplied viewer counts are no longer accepted', code: 'SERVER_COUNTED_PRESENCE_ONLY' });
};

exports.getLikeStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const user_id = req.user.id;

        const existingLike = await prisma.like.findUnique({
            where: {
                user_id_session_id: {
                    user_id,
                    session_id: id
                }
            }
        });

        res.json({
            liked: existingLike ? existingLike.type === 'like' : false,
            disliked: existingLike ? existingLike.type === 'dislike' : false
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch reaction status' });
    }
};

exports.deleteRecording = async (req, res) => {
    try {
        const { id } = req.params;
        const user_id = req.user.id;

        const session = await prisma.liveSession.findUnique({
            where: { id },
            include: { subtitles: true }
        });

        if (!session) {
            return res.status(404).json({ error: 'Recording not found' });
        }

        if (session.host_user_id !== user_id) {
            return res.status(403).json({ error: 'You do not have permission to delete this recording' });
        }

        // Delete associated files
        try {
            // 1. Delete subtitle files
            if (session.subtitles && session.subtitles.length > 0) {
                session.subtitles.forEach(sub => {
                    if (sub.vtt_url) {
                        try {
                            const url = new URL(sub.vtt_url);
                            const fileName = path.basename(url.pathname);
                            const filePath = path.join(__dirname, '../../uploads', fileName);
                            if (fs.existsSync(filePath)) {
                                fs.unlinkSync(filePath);
                            }
                        } catch (e) {
                            console.error('Failed to parse subtitle URL or delete file:', e);
                        }
                    }
                });
            }

            // 2. Delete HLS directory
            const hlsDir = path.join(__dirname, '../../uploads', `hls_${id}`);
            if (fs.existsSync(hlsDir)) {
                fs.rmSync(hlsDir, { recursive: true, force: true });
            }

            // 3. Delete local thumbnail
            if (session.thumbnail_url && session.thumbnail_url.includes('/uploads/')) {
                try {
                    const url = new URL(session.thumbnail_url);
                    const fileName = path.basename(url.pathname);
                    const filePath = path.join(__dirname, '../../uploads', fileName);
                    if (fs.existsSync(filePath)) {
                        fs.unlinkSync(filePath);
                    }
                } catch (e) { }
            }

            // 4. Delete original video file if recording_url points to a direct local file
            if (session.recording_url && session.recording_url.includes('/uploads/') && !session.recording_url.includes('hls_')) {
                try {
                    const url = new URL(session.recording_url);
                    const fileName = path.basename(url.pathname);
                    const filePath = path.join(__dirname, '../../uploads', fileName);
                    if (fs.existsSync(filePath)) {
                        fs.unlinkSync(filePath);
                    }
                } catch (e) { }
            }
        } catch (fileError) {
            console.error('Error deleting files associated with recording:', fileError);
        }

        // Unlink Video records referencing this session to prevent Foreign Key constraint violation
        await prisma.video.updateMany({
            where: { live_session_id: id },
            data: { live_session_id: null }
        });

        // Delete related relations before deleting session
        await prisma.liveAccessInvite.deleteMany({ where: { session_id: id } });
        await prisma.subtitle.deleteMany({ where: { session_id: id } });
        await prisma.like.deleteMany({ where: { session_id: id } });
        await prisma.chatMessage.deleteMany({ where: { session_id: id } });
        await prisma.stageInvite.deleteMany({ where: { session_id: id } });

        await prisma.liveSession.delete({
            where: { id }
        });

        res.json({ message: 'Recording deleted successfully' });
    } catch (error) {
        console.error("Delete recording error:", error);
        res.status(500).json({ error: 'Failed to delete recording' });
    }
};

exports.getPublicVODs = async (req, res) => {
    try {
        const { category, sort = 'latest', limit = 24 } = req.query;
        const where = {
            status: 'ended',
            visibility: 'public',
            recording_url: { not: null },
            video: { is: { visibility: 'public', processing_status: 'ready' } }
        };
        if (category && category !== 'All') where.category = category;

        const orderBy = sort === 'popular'
            ? [{ views: 'desc' }, { ended_at: 'desc' }]
            : [{ ended_at: 'desc' }];

        const sessions = await prisma.liveSession.findMany({
            where,
            include: {
                host: { select: { id: true, unique_handle: true, display_name: true, avatar_url: true, is_verified: true } },
                video: { select: { id: true, duration_seconds: true, views: true } }
            },
            orderBy,
            take: parseInt(limit)
        });
        res.json(sessions.map((session) => ({
            ...session,
            views: session.video?.views?.toString?.() || session.views,
            video: session.video ? {
                ...session.video,
                views: session.video.views?.toString?.() || session.video.views
            } : null
        })));
    } catch (error) {
        console.error('Get Public VODs Error:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

exports.incrementViewCount = async (req, res) => {
    try {
        const { id } = req.params;
        const session = await prisma.liveSession.findUnique({
            where: { id },
            include: { video: { select: { views: true } } }
        });
        if (!session) return res.status(404).json({ error: 'Video not found' });
        res.json({
            views: session.video?.views?.toString?.() || session.views,
            deprecated: true,
            message: 'Use the qualified video view endpoint'
        });
    } catch (error) {
        console.error("Increment view error:", error);
        res.status(500).json({ error: 'Failed to increment view count' });
    }
};
