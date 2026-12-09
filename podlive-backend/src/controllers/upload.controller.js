const prisma = require('../lib/prisma');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const bunnyService = require('../services/bunny.service');
const storageService = require('../services/storage.service');
const { resolveEntitlements, getIstDayStart } = require('../services/platform-subscription.service');

const formatGb = (bytes) => `${(bytes / (1024 * 1024 * 1024)).toFixed(bytes % (1024 * 1024 * 1024) === 0 ? 0 : 1)} GB`;

const enforceUploadEntitlements = async (userId, fileSizeBytes) => {
    const subscription = await prisma.platformSubscription.findFirst({
        where: { user_id: userId, status: 'active', expires_at: { gt: new Date() } },
        orderBy: { expires_at: 'desc' }
    });
    const entitlements = resolveEntitlements(subscription);

    if (typeof entitlements.maxUploadBytes === 'number' && fileSizeBytes > entitlements.maxUploadBytes) {
        const err = new Error(`File size exceeds your ${entitlements.planCode} plan limit (${formatGb(entitlements.maxUploadBytes)} max). Upgrade your plan to upload larger files.`);
        err.status = 413;
        err.code = 'upload_size_limit_reached';
        err.maxUploadSizeBytes = entitlements.maxUploadBytes;
        throw err;
    }

    if (typeof entitlements.dailyUploadLimit === 'number') {
        const uploadsToday = await prisma.video.count({
            where: { owner_id: userId, upload_date: { gte: getIstDayStart() } }
        });
        if (uploadsToday >= entitlements.dailyUploadLimit) {
            const err = new Error(`Daily upload limit (${entitlements.dailyUploadLimit} videos/day) reached on your ${entitlements.planCode} plan. Upgrade your plan for more daily uploads.`);
            err.status = 403;
            err.code = 'daily_upload_limit_reached';
            throw err;
        }
    }
};

const safeUnlink = (filePath) => {
    try { if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch (e) { }
};

const DEFAULT_MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024 * 1024;
const configuredMaxUploadSizeBytes = Number(process.env.MAX_UPLOAD_SIZE_BYTES);
const maxUploadSizeBytes = Number.isFinite(configuredMaxUploadSizeBytes) && configuredMaxUploadSizeBytes > 0
    ? configuredMaxUploadSizeBytes
    : DEFAULT_MAX_UPLOAD_SIZE_BYTES;
const configuredDirectUploadMaxSizeBytes = Number(process.env.DIRECT_UPLOAD_MAX_SIZE_BYTES);
const directUploadMaxSizeBytes = Number.isFinite(configuredDirectUploadMaxSizeBytes) && configuredDirectUploadMaxSizeBytes > 0
    ? configuredDirectUploadMaxSizeBytes
    : DEFAULT_MAX_UPLOAD_SIZE_BYTES;
const chunkRoot = path.join(os.tmpdir(), 'podlive-chunk-uploads');

// Periodic cleanup of stale chunk uploads (> 24 hours old) to prevent disk space leakage
const cleanupStaleChunks = () => {
    try {
        if (!fs.existsSync(chunkRoot)) return;
        const now = Date.now();
        const MAX_AGE_MS = 24 * 60 * 60 * 1000;
        const dirs = fs.readdirSync(chunkRoot);
        for (const dirName of dirs) {
            const fullPath = path.join(chunkRoot, dirName);
            try {
                const stats = fs.statSync(fullPath);
                if (stats.isDirectory() && now - stats.mtimeMs > MAX_AGE_MS) {
                    fs.rmSync(fullPath, { recursive: true, force: true });
                    console.log(`[Upload] Cleaned up stale chunk directory: ${dirName}`);
                }
            } catch (statErr) {}
        }
    } catch (err) {
        console.warn('[Upload] Stale chunk cleanup warning:', err.message);
    }
};

// Run cleanup periodically (unreferenced so it doesn't block process exit in tests)
if (process.env.NODE_ENV !== 'test') {
    setInterval(cleanupStaleChunks, 6 * 60 * 60 * 1000).unref();
    setTimeout(cleanupStaleChunks, 5000).unref();
}

const ensureDir = (dir) => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
};

const getReceivedChunkIndexes = (dir, totalChunks) => {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
        .map((name) => /^(\d+)\.part$/.exec(name))
        .filter(Boolean)
        .map((match) => Number(match[1]))
        .filter((index) => index >= 0 && index < totalChunks)
        .sort((a, b) => a - b);
};

const parseTags = (tags) => {
    if (!tags) return [];
    if (Array.isArray(tags)) return tags.map((tag) => String(tag).trim()).filter(Boolean);
    return String(tags).split(',').map((tag) => tag.trim()).filter(Boolean);
};

const serializeVideo = (video) => ({
    ...video,
    filesize: video.filesize?.toString?.() || video.filesize,
    views: video.views?.toString?.() || video.views,
    watch_time: video.watch_time?.toString?.() || video.watch_time
});

const createBunnyVideoFile = async (videoId, hlsUrl) => {
    if (!videoId || !hlsUrl) return;

    await prisma.videoFile.create({
        data: {
            video_id: videoId,
            quality: 'auto',
            url: hlsUrl,
            playlist_url: hlsUrl,
            container: 'hls'
        }
    }).catch((error) => {
        console.warn(`[Upload] Could not save Bunny playback file for ${videoId}: ${error.message}`);
    });
};

const isBunnyVideoReady = (bunnyVideo) => (
    bunnyVideo?.encodeProgress >= 100 ||
    bunnyVideo?.status === 4
);

const isBunnyVideoFailed = (bunnyVideo) => [5, 6].includes(bunnyVideo?.status);

const syncBunnyProcessingStatus = async (videoId, bunnyVideoId, attempt = 1) => {
    const maxAttempts = Number(process.env.BUNNY_STREAM_STATUS_SYNC_ATTEMPTS || 360);
    const intervalMs = Number(process.env.BUNNY_STREAM_STATUS_SYNC_INTERVAL_MS || 5000);

    if (!videoId || !bunnyVideoId || attempt > maxAttempts) return;

    try {
        const bunnyVideo = await bunnyService.getVideo(bunnyVideoId);

        if (isBunnyVideoReady(bunnyVideo)) {
            await prisma.video.update({
                where: { id: videoId },
                data: {
                    processing_status: 'ready',
                    duration_seconds: bunnyVideo.length || undefined,
                    resolution: bunnyVideo.width && bunnyVideo.height ? `${bunnyVideo.width}x${bunnyVideo.height}` : undefined
                }
            }).catch(() => {});
            return;
        }

        if (isBunnyVideoFailed(bunnyVideo)) {
            await prisma.video.update({
                where: { id: videoId },
                data: { processing_status: 'failed' }
            }).catch(() => {});
            return;
        }
    } catch (error) {
        console.warn(`[Upload] Bunny status sync failed for ${bunnyVideoId}: ${error.message}`);
    }

    setTimeout(() => {
        syncBunnyProcessingStatus(videoId, bunnyVideoId, attempt + 1).catch(() => {});
    }, intervalMs);
};

exports.initDirectUpload = async (req, res) => {
    try {
        const { title, description, category, visibility = 'public', language, location, tags, fileName, fileSize, contentType } = req.body;
        const size = Number(fileSize);
        if (!title || !String(title).trim()) return res.status(400).json({ error: 'Title is required' });
        if (!Number.isFinite(size) || size <= 0) return res.status(400).json({ error: 'Valid fileSize is required' });
        if (size > directUploadMaxSizeBytes) {
            return res.status(413).json({ error: 'File too large', maxUploadSizeBytes: directUploadMaxSizeBytes });
        }
        if (!['public', 'private', 'unlisted'].includes(visibility)) return res.status(400).json({ error: 'Invalid visibility' });

        try {
            await enforceUploadEntitlements(req.user.id, size);
        } catch (limitErr) {
            return res.status(limitErr.status || 403).json({
                error: limitErr.message,
                code: limitErr.code,
                ...(limitErr.maxUploadSizeBytes ? { maxUploadSizeBytes: limitErr.maxUploadSizeBytes } : {})
            });
        }

        const provider = storageService.getProvider();
        let isBunnyReady = false;
        let config = null;
        if (provider === 'bunny') {
            try {
                config = bunnyService.assertConfigured();
                isBunnyReady = true;
            } catch (err) {
                console.warn('[DirectUpload] Bunny not configured, falling back to multipart/Telegram mode:', err.message);
            }
        }

        if (isBunnyReady && config) {
            const bunnyVideo = await bunnyService.createVideo({ title: String(title).trim() });
            const bunnyVideoId = bunnyVideo.guid;
            if (!bunnyVideoId) throw new Error('Bunny Stream did not return a video ID');
            const playback = bunnyService.getPlaybackUrls(bunnyVideoId);

            let categoryId = null;
            if (category) {
                const slug = String(category).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'general';
                const cat = await prisma.category.upsert({ where: { slug }, update: {}, create: { name: category, slug } });
                categoryId = cat.id;
            }

            const result = await prisma.$transaction(async (tx) => {
                const session = await tx.liveSession.create({
                    data: {
                        host_user_id: req.user.id,
                        title: String(title).trim(),
                        description: description?.trim() || null,
                        category: category || 'General',
                        visibility,
                        status: 'ended',
                        recording_url: playback.hlsUrl,
                        thumbnail_url: playback.thumbnailUrl,
                        started_at: new Date(),
                        ended_at: new Date(),
                        chat_enabled: true,
                        dvr_enabled: false,
                        replay_enabled: false
                    }
                });
                const video = await tx.video.create({
                    data: {
                        owner_id: req.user.id,
                        live_session_id: session.id,
                        title: String(title).trim(),
                        description: description?.trim() || null,
                        tags: parseTags(tags),
                        thumbnail: playback.thumbnailUrl,
                        filesize: BigInt(Math.round(size)),
                        visibility,
                        language: language || null,
                        location: location || null,
                        category_id: categoryId,
                        hls_master_url: playback.hlsUrl,
                        source_url: playback.hlsUrl,
                        processing_status: 'queued'
                    }
                });
                const uploadSession = await tx.uploadSession.create({
                    data: {
                        owner_id: req.user.id,
                        original_name: fileName || `${title}.video`,
                        content_type: contentType || 'application/octet-stream',
                        total_size: BigInt(Math.round(size)),
                        chunk_size: 0,
                        total_chunks: 0,
                        status: 'active',
                        metadata: { videoId: video.id, sessionId: session.id },
                        r2_key: `bunny:${bunnyVideoId}`
                    }
                });
                await tx.videoFile.create({ data: { video_id: video.id, quality: 'auto', url: playback.hlsUrl, playlist_url: playback.hlsUrl, container: 'hls' } });
                return { session, video, uploadSession };
            });

            const expirationTime = Math.floor(Date.now() / 1000) + Number(process.env.BUNNY_TUS_AUTH_SECONDS || 86400);
            const signature = crypto.createHash('sha256')
                .update(`${config.libraryId}${config.accessKey}${expirationTime}${bunnyVideoId}`)
                .digest('hex');

            return res.status(201).json({
                uploadId: result.uploadSession.id,
                sessionId: result.session.id,
                video: serializeVideo(result.video),
                bunny: {
                    endpoint: 'https://video.bunnycdn.com/tusupload',
                    videoId: bunnyVideoId,
                    libraryId: String(config.libraryId),
                    expirationTime,
                    signature,
                    headers: {
                        AuthorizationSignature: signature,
                        AuthorizationExpire: String(expirationTime),
                        VideoId: bunnyVideoId,
                        LibraryId: String(config.libraryId)
                    },
                    metadata: {
                        filetype: contentType || 'application/octet-stream',
                        title: String(title).trim()
                    },
                    chunkSize: Number(process.env.BUNNY_TUS_CHUNK_SIZE_BYTES || 32 * 1024 * 1024),
                    retryDelays: [0, 3000, 5000, 10000, 20000, 60000]
                },
                uploadMode: 'direct-tus',
                statusUrl: `/api/upload/direct/${result.uploadSession.id}/status`
            });
        }

        // Telegram / Multipart Mode Fallback
        res.status(200).json({
            uploadMode: 'multipart',
            uploadUrl: '/api/upload',
            provider: 'telegram'
        });
    } catch (error) {
        console.error('[DirectUpload] init error:', error);
        res.status(500).json({ error: 'Failed to prepare upload', details: error.message });
    }
};

exports.getDirectUploadStatus = async (req, res) => {
    try {
        const upload = await prisma.uploadSession.findUnique({ where: { id: req.params.uploadId } });
        if (!upload || upload.owner_id !== req.user.id) {
            return res.status(404).json({ error: 'Upload not found' });
        }

        const bunnyVideoId = upload.r2_key?.startsWith('bunny:') ? upload.r2_key.slice(6) : null;
        const videoId = upload.metadata?.videoId;
        if (!bunnyVideoId || !videoId) {
            return res.status(409).json({ error: 'Upload metadata is incomplete' });
        }

        const [bunnyVideo, playData] = await Promise.all([
            bunnyService.getVideo(bunnyVideoId),
            bunnyService.getVideoPlayData(bunnyVideoId).catch(() => null)
        ]);
        const ready = isBunnyVideoReady(bunnyVideo);
        const failed = isBunnyVideoFailed(bunnyVideo);
        const processingStatus = ready ? 'ready' : failed ? 'failed' : 'processing';

        await prisma.video.update({
            where: { id: videoId },
            data: {
                processing_status: processingStatus,
                ...(ready && bunnyVideo.length ? { duration_seconds: bunnyVideo.length } : {}),
                ...(ready && bunnyVideo.width && bunnyVideo.height
                    ? { resolution: `${bunnyVideo.width}x${bunnyVideo.height}` }
                    : {})
            }
        });

        res.setHeader('Cache-Control', 'no-store');
        res.json({
            uploadId: upload.id,
            videoId,
            uploadStatus: upload.status,
            processingStatus,
            encodeProgress: Math.max(0, Math.min(100, Number(bunnyVideo.encodeProgress || 0))),
            // Early-Play can make the original playable before every adaptive
            // rendition finishes; use Bunny's play-data as the source of truth.
            playable: Boolean(playData?.isPlayable || ready),
            playlistPlayable: Boolean(playData?.isPlaylistPlayable || ready),
            preferredPlaybackSource: playData?.preferredPlaybackSource || (ready ? 'Playlist' : 'None'),
            playback: {
                ...bunnyService.getPlaybackUrls(bunnyVideoId),
                preferredUrl: playData?.videoPlaylistUrl || playData?.originalUrl || null
            }
        });
    } catch (error) {
        console.error('[DirectUpload] status error:', error);
        res.status(502).json({ error: 'Failed to fetch video processing status' });
    }
};

exports.completeDirectUpload = async (req, res) => {
    try {
        const upload = await prisma.uploadSession.findUnique({ where: { id: req.params.uploadId } });
        if (!upload || upload.owner_id !== req.user.id) return res.status(404).json({ error: 'Upload not found' });
        const bunnyVideoId = upload.r2_key?.startsWith('bunny:') ? upload.r2_key.slice(6) : null;
        const videoId = upload.metadata?.videoId;
        if (!bunnyVideoId || !videoId) return res.status(409).json({ error: 'Upload metadata is incomplete' });

        await prisma.$transaction([
            prisma.uploadSession.update({ where: { id: upload.id }, data: { status: 'completed', completed_at: new Date() } }),
            prisma.video.update({ where: { id: videoId }, data: { processing_status: 'processing' } })
        ]);
        syncBunnyProcessingStatus(videoId, bunnyVideoId).catch(() => {});
        res.json({ message: 'Upload received by Bunny Stream and processing has started', videoId });
    } catch (error) {
        console.error('[DirectUpload] complete error:', error);
        res.status(500).json({ error: 'Failed to finalize direct upload' });
    }
};

exports.uploadVideo = async (req, res) => {
    let videoFilePath = null;
    let thumbnailFilePath = null;

    try {
        const { title, description, category, visibility, language, location, tags } = req.body;
        const host_user_id = req.user.id;

        if (!title || !title.trim()) {
            return res.status(400).json({ error: 'Title is required' });
        }

        if (!req.files || !req.files.video || req.files.video.length === 0) {
            return res.status(400).json({ error: 'Video file is required' });
        }

        const videoFile = req.files.video[0];
        const thumbnailFile = req.files.thumbnail ? req.files.thumbnail[0] : null;

        videoFilePath = videoFile.path;
        thumbnailFilePath = thumbnailFile ? thumbnailFile.path : null;

        try {
            await enforceUploadEntitlements(host_user_id, videoFile.size);
        } catch (limitErr) {
            return res.status(limitErr.status || 403).json({
                error: limitErr.message,
                code: limitErr.code,
                ...(limitErr.maxUploadSizeBytes ? { maxUploadSizeBytes: limitErr.maxUploadSizeBytes } : {})
            });
        }

        console.log(`[Upload] Starting upload: title="${title}", file="${videoFile.originalname}", size=${(videoFile.size / 1024 / 1024).toFixed(1)}MB`);

        const storageResult = await storageService.uploadVideo({
            filePath: videoFilePath,
            fileName: videoFile.originalname,
            title: title.trim(),
            description: description?.trim() || null,
            contentType: videoFile.mimetype || 'video/mp4'
        });

        console.log(`[Upload] Video uploaded via ${storageResult.provider}: ${storageResult.guid}`);

        let thumbnailUrl = storageResult.thumbnailUrl || 'https://images.unsplash.com/photo-1611162617474-5b21e879e113?auto=format&fit=crop&q=80&w=1200';
        if (thumbnailFile) {
            const hostUrl = `${req.protocol}://${req.get('host')}`;
            thumbnailUrl = `${hostUrl}/uploads/${path.basename(thumbnailFilePath)}`;
            thumbnailFilePath = null; // Do not delete this file in finally block
        }

        const processingStatus = storageResult.provider === 'telegram' ? 'ready' : 'processing';

        // ── Save to DB ──
        const newVOD = await prisma.liveSession.create({
            data: {
                host_user_id,
                title: title.trim(),
                description: description?.trim() || null,
                category: category || 'General',
                visibility: visibility || 'public',
                status: 'ended',
                viewer_count_peak: 0,
                recording_url: storageResult.hlsUrl,
                thumbnail_url: thumbnailUrl,
                started_at: new Date(),
                ended_at: new Date(),
                is_processing: false,
                chat_enabled: true,
                dvr_enabled: false
            }
        });

        let categoryId = null;
        if (category) {
            const slug = String(category).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'general';
            const cat = await prisma.category.upsert({
                where: { slug },
                update: {},
                create: { name: category, slug }
            });
            categoryId = cat.id;
        }

        const video = await prisma.video.create({
            data: {
                owner_id: host_user_id,
                live_session_id: newVOD.id,
                title: title.trim(),
                description: description?.trim() || null,
                tags: parseTags(tags),
                thumbnail: thumbnailUrl,
                filesize: BigInt(videoFile.size),
                category_id: categoryId,
                visibility: visibility || 'public',
                language: language || null,
                location: location || null,
                hls_master_url: storageResult.hlsUrl,
                source_url: storageResult.sourceUrl || storageResult.hlsUrl,
                processing_status: processingStatus
            }
        });

        await createBunnyVideoFile(video.id, storageResult.hlsUrl);

        console.log(`[Upload] DB record created: ${newVOD.id}`);

        safeUnlink(videoFilePath);
        videoFilePath = null;

        res.status(201).json({
            message: `Video uploaded successfully via ${storageResult.provider}.`,
            session: newVOD,
            video: serializeVideo(video),
            playback: {
                provider: storageResult.provider,
                videoId: storageResult.guid,
                hlsUrl: storageResult.hlsUrl,
                embedUrl: storageResult.embedUrl
            }
        });

        if (storageResult.provider === 'bunny') {
            syncBunnyProcessingStatus(video.id, storageResult.guid).catch(() => {});
        }

    } catch (error) {
        console.error('[Upload] Controller error:', error.message, error.stack);
        // Cleanup temp files on error
        safeUnlink(videoFilePath);
        safeUnlink(thumbnailFilePath);

        if (!res.headersSent) {
            res.status(500).json({
                error: 'Failed to upload video',
                details: error.message
            });
        }
    }
};

exports.initChunkUpload = async (req, res) => {
    try {
        const { originalName, contentType, totalSize, chunkSize, title, description, tags, category, visibility, language, location } = req.body;
        const size = Number(totalSize);
        const configuredChunkSize = Number(process.env.UPLOAD_CHUNK_MAX_BYTES || 32 * 1024 * 1024);
        const chunk = Number(chunkSize || configuredChunkSize);

        if (!originalName || !contentType || !size) {
            return res.status(400).json({ error: 'originalName, contentType and totalSize are required' });
        }
        if (size > maxUploadSizeBytes) {
            return res.status(413).json({
                error: 'File too large',
                maxUploadSizeBytes
            });
        }
        if (!Number.isInteger(chunk) || chunk <= 0 || chunk > configuredChunkSize) {
            return res.status(400).json({ error: `chunkSize must be between 1 and ${configuredChunkSize} bytes` });
        }

        try {
            await enforceUploadEntitlements(req.user.id, size);
        } catch (limitErr) {
            return res.status(limitErr.status || 403).json({
                error: limitErr.message,
                code: limitErr.code,
                ...(limitErr.maxUploadSizeBytes ? { maxUploadSizeBytes: limitErr.maxUploadSizeBytes } : {})
            });
        }

        const totalChunks = Math.ceil(size / chunk);
        ensureDir(chunkRoot);

        const session = await prisma.uploadSession.create({
            data: {
                owner_id: req.user.id,
                original_name: originalName,
                content_type: contentType,
                total_size: BigInt(size),
                chunk_size: chunk,
                total_chunks: totalChunks,
                metadata: {
                    title,
                    description,
                    tags: parseTags(tags),
                    category,
                    visibility: visibility || 'private',
                    language,
                    location
                }
            }
        });

        ensureDir(path.join(chunkRoot, session.id));

        res.status(201).json({
            uploadId: session.id,
            chunkSize: chunk,
            totalChunks,
            receivedChunks: [],
            recommendedParallelUploads: Number(process.env.UPLOAD_PARALLEL_CHUNKS || 4),
            maxUploadSizeBytes
        });
    } catch (error) {
        console.error('[ChunkUpload] init error:', error);
        res.status(500).json({ error: 'Failed to initialize upload', details: error.message });
    }
};

exports.uploadChunk = async (req, res) => {
    try {
        const { uploadId } = req.params;
        const chunkIndex = Number(req.body.chunkIndex ?? req.query.chunkIndex);

        if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
            safeUnlink(req.file?.path);
            return res.status(400).json({ error: 'Valid chunkIndex is required' });
        }
        if (!req.file) {
            return res.status(400).json({ error: 'Chunk file is required' });
        }

        const session = await prisma.uploadSession.findUnique({ where: { id: uploadId } });
        if (!session || session.owner_id !== req.user.id) {
            safeUnlink(req.file.path);
            return res.status(404).json({ error: 'Upload session not found' });
        }
        if (!['active', 'paused'].includes(session.status)) {
            safeUnlink(req.file.path);
            return res.status(409).json({ error: `Upload session is ${session.status}` });
        }
        if (chunkIndex >= session.total_chunks) {
            safeUnlink(req.file.path);
            return res.status(400).json({ error: 'chunkIndex exceeds total chunks' });
        }

        const dir = path.join(chunkRoot, uploadId);
        ensureDir(dir);
        const destination = path.join(dir, `${chunkIndex}.part`);
        fs.renameSync(req.file.path, destination);

        // The directory is the source of truth, so simultaneous chunk requests
        // cannot overwrite each other's progress in a read-modify-write race.
        const received = getReceivedChunkIndexes(dir, session.total_chunks);
        await prisma.uploadSession.update({
            where: { id: uploadId },
            data: {
                received_chunks: received,
                status: 'active'
            }
        });

        res.json({
            uploadId,
            chunkIndex,
            receivedChunks: received,
            progress: Math.round((received.length / session.total_chunks) * 100)
        });
    } catch (error) {
        safeUnlink(req.file?.path);
        console.error('[ChunkUpload] chunk error:', error);
        res.status(500).json({ error: 'Failed to upload chunk', details: error.message });
    }
};

exports.getChunkUploadStatus = async (req, res) => {
    try {
        const session = await prisma.uploadSession.findUnique({ where: { id: req.params.uploadId } });
        if (!session || session.owner_id !== req.user.id) {
            return res.status(404).json({ error: 'Upload session not found' });
        }

        const dir = path.join(chunkRoot, session.id);
        const received = getReceivedChunkIndexes(dir, session.total_chunks);
        res.json({
            uploadId: session.id,
            status: session.status,
            totalChunks: session.total_chunks,
            receivedChunks: received,
            progress: Math.round((received.length / session.total_chunks) * 100),
            totalSize: session.total_size.toString(),
            updatedAt: session.updated_at
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch upload status', details: error.message });
    }
};

exports.pauseChunkUpload = async (req, res) => {
    try {
        const existingSession = await prisma.uploadSession.findUnique({ where: { id: req.params.uploadId } });
        if (!existingSession || existingSession.owner_id !== req.user.id) {
            return res.status(404).json({ error: 'Upload session not found' });
        }
        if (!['active', 'paused'].includes(existingSession.status)) {
            return res.status(409).json({ error: `Upload session is ${existingSession.status}` });
        }

        const session = await prisma.uploadSession.update({
            where: { id: req.params.uploadId },
            data: { status: 'paused' }
        });
        res.json({ uploadId: session.id, status: session.status });
    } catch (error) {
        res.status(500).json({ error: 'Failed to pause upload', details: error.message });
    }
};

exports.cancelChunkUpload = async (req, res) => {
    try {
        const session = await prisma.uploadSession.findUnique({ where: { id: req.params.uploadId } });
        if (!session || session.owner_id !== req.user.id) {
            return res.status(404).json({ error: 'Upload session not found' });
        }

        fs.rmSync(path.join(chunkRoot, session.id), { recursive: true, force: true });
        await prisma.uploadSession.update({
            where: { id: session.id },
            data: { status: 'cancelled' }
        });

        res.json({ uploadId: session.id, status: 'cancelled' });
    } catch (error) {
        res.status(500).json({ error: 'Failed to cancel upload', details: error.message });
    }
};

exports.completeChunkUpload = async (req, res) => {
    try {
        const session = await prisma.uploadSession.findUnique({ where: { id: req.params.uploadId } });
        if (!session || session.owner_id !== req.user.id) {
            return res.status(404).json({ error: 'Upload session not found' });
        }
        if (['cancelled', 'failed', 'completed'].includes(session.status)) {
            return res.status(409).json({ error: `Upload session is ${session.status}` });
        }

        const dir = path.join(chunkRoot, session.id);
        const received = getReceivedChunkIndexes(dir, session.total_chunks);
        if (received.length !== session.total_chunks) {
            return res.status(409).json({
                error: 'Upload is incomplete',
                missingChunks: Array.from({ length: session.total_chunks }, (_, index) => index).filter((index) => !received.includes(index))
            });
        }

        const chunkPaths = [];
        let actualSize = 0;
        for (let index = 0; index < session.total_chunks; index++) {
            const chunkPath = path.join(dir, `${index}.part`);
            if (!fs.existsSync(chunkPath)) {
                return res.status(409).json({ error: `Missing chunk ${index}` });
            }
            chunkPaths.push(chunkPath);
            actualSize += fs.statSync(chunkPath).size;
        }
        if (actualSize !== Number(session.total_size)) {
            return res.status(409).json({ error: 'Uploaded data size does not match the original file' });
        }

        const metadata = session.metadata || {};
        const storageResult = await storageService.uploadVideo({
            chunkPaths,
            fileName: session.original_name,
            title: metadata.title || path.parse(session.original_name).name,
            description: metadata.description || null,
            contentType: session.content_type
        });

        console.log(`[ChunkUpload] Video uploaded via ${storageResult.provider}: ${storageResult.guid}`);

        const processingStatus = storageResult.provider === 'telegram' ? 'ready' : 'processing';

        let categoryId = null;
        if (metadata.category) {
            const slug = String(metadata.category).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'general';
            const cat = await prisma.category.upsert({
                where: { slug },
                update: {},
                create: { name: metadata.category, slug }
            });
            categoryId = cat.id;
        }

        const video = await prisma.video.create({
            data: {
                owner_id: req.user.id,
                title: metadata.title || path.parse(session.original_name).name,
                description: metadata.description || null,
                tags: metadata.tags || [],
                filesize: session.total_size,
                visibility: metadata.visibility || 'private',
                language: metadata.language || null,
                location: metadata.location || null,
                hls_master_url: storageResult.hlsUrl,
                source_url: storageResult.sourceUrl || storageResult.hlsUrl,
                processing_status: processingStatus,
                category_id: categoryId
            }
        });

        await createBunnyVideoFile(video.id, storageResult.hlsUrl);

        await prisma.uploadSession.update({
            where: { id: session.id },
            data: {
                status: 'completed',
                completed_at: new Date(),
                assembled_path: null,
                r2_key: `${storageResult.provider}:${storageResult.guid}`
            }
        });

        fs.rmSync(dir, { recursive: true, force: true });
        res.status(201).json({
            message: `Upload completed via ${storageResult.provider}.`,
            video: serializeVideo(video),
            playback: {
                provider: storageResult.provider,
                videoId: storageResult.guid,
                hlsUrl: storageResult.hlsUrl,
                embedUrl: storageResult.embedUrl
            }
        });

        if (storageResult.provider === 'bunny') {
            syncBunnyProcessingStatus(video.id, storageResult.guid).catch(() => {});
        }
    } catch (error) {
        console.error('[ChunkUpload] complete error:', error);
        res.status(500).json({ error: 'Failed to complete upload', details: error.message });
    }
};
