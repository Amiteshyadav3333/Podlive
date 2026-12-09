"use client";

import React, { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Image from "next/image";
import { formatDistanceToNow } from "date-fns";
import {
    Play,
    Pause,
    Volume2,
    VolumeX,
    Maximize,
    Minimize,
    Heart,
    Share2,
    MoreVertical,
    MessageSquare,
    CheckCircle2,
    Users,
    Clock,
    Loader2,
    Send,
    Settings,
    Activity,
    Trash2,
    Bookmark,
    ThumbsDown,
    Flag,
    Subtitles,
    PictureInPicture2,
    SkipBack,
    SkipForward,
    ChevronFirst,
    ChevronLast,
    Keyboard,
    Lock,
    Repeat2,
    Timer
} from "lucide-react";
import Hls from "hls.js";
import BrowseNavigation from "@/components/BrowseNavigation";
import VideoFeed from "@/components/VideoFeed";
import { buildApiUrl } from "@/lib/api";

interface SubtitleTrack {
    id: string;
    language: string;
    label: string;
    vtt_url: string;
}

interface PlayerQuality {
    height: number | string;
}

interface CreatorSummary {
    id: string;
    display_name: string;
    unique_handle: string;
    avatar_url?: string | null;
    follower_count: number;
    is_verified?: boolean;
}

interface ChatMessage {
    id: string;
    sender_handle: string;
    message: string;
    created_at: string;
}

interface RecordingDetails {
    title: string;
    recording_url: string;
    host: CreatorSummary;
    video?: { id: string; processing_status?: string } | null;
    subtitles?: SubtitleTrack[];
    thumbnail_url?: string | null;
    category?: string | null;
    ended_at?: string | null;
    created_at: string;
    description?: string | null;
    views?: string | number;
    viewer_count_peak?: number;
    like_count?: number;
    dislike_count?: number;
    chat_enabled?: boolean;
    chat_messages?: ChatMessage[];
    is_processing?: boolean;
}

interface PlaylistEntry { video?: { id: string } }
interface VideoPlaylist { id: string; title: string; kind?: string; videos?: PlaylistEntry[] }
interface RecommendedVideo {
    id: string;
    title: string;
    thumbnail_url?: string | null;
    category?: string | null;
    views?: string | number;
    ended_at?: string | null;
    created_at: string;
    host?: { id: string };
    video?: { duration_seconds?: number | null } | null;
}
interface CurrentUser { id: string; display_name?: string }

// Custom HLS player component with familiar video controls
function HlsPlayer({ videoId, url, poster, subtitles, onNext, onPrev, onEnded, onViewUpdate, onCompactChange, hasNext, hasPrev }: {
    videoId?: string,
    url: string,
    poster: string,
    subtitles: SubtitleTrack[],
    onNext?: () => void,
    onPrev?: () => void,
    onEnded?: () => void,
    onViewUpdate?: (views: string) => void,
    onCompactChange?: (compact: boolean) => void,
    hasNext?: boolean,
    hasPrev?: boolean
}) {
    const videoRef = React.useRef<HTMLVideoElement>(null);
    const containerRef = React.useRef<HTMLDivElement>(null);
    const progressBarRef = React.useRef<HTMLDivElement>(null);

    const [qualities, setQualities] = useState<PlayerQuality[]>([]);
    const [currentQuality, setCurrentQuality] = useState<number>(-1); // -1 is Auto
    const [maxVideoHeight, setMaxVideoHeight] = useState<number | null>(720);
    const hlsInstanceRef = React.useRef<Hls | null>(null);
    const viewHeartbeatInFlightRef = React.useRef(false);

    // Player States
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [volume, setVolume] = useState(1);
    const [isMuted, setIsMuted] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [showControls, setShowControls] = useState(true);
    const [showSettings, setShowSettings] = useState(false);
    const [playbackRate, setPlaybackRate] = useState(1);
    const [bufferedPercent, setBufferedPercent] = useState(0);
    const [controlsLocked, setControlsLocked] = useState(false);
    const [isLooping, setIsLooping] = useState(false);
    const [loopRange, setLoopRange] = useState<{ start: number | null, end: number | null }>({ start: null, end: null });
    const [showShortcuts, setShowShortcuts] = useState(false);
    const [sleepMinutes, setSleepMinutes] = useState<number | null>(null);
    const [brightness, setBrightness] = useState(1);
    const [stableVolume, setStableVolume] = useState(false);
    const [voiceBoost, setVoiceBoost] = useState(false);
    const sleepTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastTapRef = React.useRef<{ time: number, x: number } | null>(null);
    const resumeAppliedRef = React.useRef(false);
    const audioContextRef = React.useRef<AudioContext | null>(null);
    const compressorRef = React.useRef<DynamicsCompressorNode | null>(null);
    const voiceFilterRef = React.useRef<BiquadFilterNode | null>(null);

    // CC & Miniplayer States
    const [subtitlesEnabled, setSubtitlesEnabled] = useState(false);
    const [isMini, setIsMini] = useState(false);
    const [miniPosition, setMiniPosition] = useState({ x: 20, y: 20 });
    const isDraggingRef = React.useRef(false);
    const dragStartRef = React.useRef({ x: 0, y: 0 });
    const touchStartRef = React.useRef<{ x: number, y: number, time: number, volume: number, brightness: number } | null>(null);
    const longPressTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const longPressActiveRef = React.useRef(false);
    const previousPlaybackRateRef = React.useRef(1);
    const [isHoldBoostActive, setIsHoldBoostActive] = useState(false);
    const [videoError, setVideoError] = useState<string | null>(null);


    // Skip overlay state
    const [skipOverlay, setSkipOverlay] = useState<string | null>(null);
    const skipTimerRef = React.useRef<NodeJS.Timeout | null>(null);

    const showSkipOverlay = (text: string) => {
        setSkipOverlay(text);
        if (skipTimerRef.current) clearTimeout(skipTimerRef.current);
        skipTimerRef.current = setTimeout(() => setSkipOverlay(null), 800);
    };

    const handleSkipBackward = () => {
        const video = videoRef.current;
        if (!video) return;
        video.currentTime = Math.max(0, video.currentTime - 5);
        setCurrentTime(video.currentTime);
        showSkipOverlay('↩ -5s');
    };

    const handleSkipForward = () => {
        const video = videoRef.current;
        if (!video) return;
        video.currentTime = Math.min(duration, video.currentTime + 5);
        setCurrentTime(video.currentTime);
        showSkipOverlay('↪ +5s');
    };

    const seekBy = React.useCallback((seconds: number) => {
        const video = videoRef.current;
        if (!video) return;
        video.currentTime = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + seconds));
        showSkipOverlay(`${seconds > 0 ? '+' : ''}${seconds}s`);
    }, []);

    const setSleepTimer = (minutes: number | null) => {
        if (sleepTimerRef.current) clearTimeout(sleepTimerRef.current);
        setSleepMinutes(minutes);
        if (minutes) {
            sleepTimerRef.current = setTimeout(() => {
                videoRef.current?.pause();
                setSleepMinutes(null);
                showSkipOverlay('Sleep timer finished');
            }, minutes * 60 * 1000);
        }
    };

    const ensureAudioEnhancements = async () => {
        const video = videoRef.current;
        if (!video) return false;
        try {
            if (!audioContextRef.current) {
                const context = new AudioContext();
                const source = context.createMediaElementSource(video);
                const compressor = context.createDynamicsCompressor();
                const voiceFilter = context.createBiquadFilter();
                voiceFilter.type = 'peaking';
                voiceFilter.frequency.value = 2400;
                voiceFilter.Q.value = 0.9;
                source.connect(compressor).connect(voiceFilter).connect(context.destination);
                audioContextRef.current = context;
                compressorRef.current = compressor;
                voiceFilterRef.current = voiceFilter;
            }
            if (audioContextRef.current.state === 'suspended') await audioContextRef.current.resume();
            return true;
        } catch (error) {
            console.error('Audio enhancement setup failed:', error);
            showSkipOverlay('Audio enhancement unavailable');
            return false;
        }
    };

    const toggleStableVolume = async () => {
        if (!await ensureAudioEnhancements()) return;
        const next = !stableVolume;
        const compressor = compressorRef.current;
        if (compressor) {
            compressor.threshold.value = next ? -28 : 0;
            compressor.knee.value = next ? 24 : 0;
            compressor.ratio.value = next ? 8 : 1;
            compressor.attack.value = next ? 0.01 : 0;
            compressor.release.value = next ? 0.25 : 0.05;
        }
        setStableVolume(next);
        showSkipOverlay(next ? 'Stable volume on' : 'Stable volume off');
    };

    const toggleVoiceBoost = async () => {
        if (!await ensureAudioEnhancements()) return;
        const next = !voiceBoost;
        if (voiceFilterRef.current) voiceFilterRef.current.gain.value = next ? 7 : 0;
        setVoiceBoost(next);
        showSkipOverlay(next ? 'Voice boost on' : 'Voice boost off');
    };

    // Toggle Subtitles (CC)
    const handleToggleSubtitles = React.useCallback(() => {
        const video = videoRef.current;
        if (!video) return;

        const nextState = !subtitlesEnabled;
        setSubtitlesEnabled(nextState);

        for (let i = 0; i < video.textTracks.length; i++) {
            video.textTracks[i].mode = nextState ? 'showing' : 'disabled';
        }
    }, [subtitlesEnabled]);

    // Subtitles track initializer effect
    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;

        const handleTrackInit = () => {
            for (let i = 0; i < video.textTracks.length; i++) {
                video.textTracks[i].mode = subtitlesEnabled ? 'showing' : 'disabled';
            }
        };

        video.addEventListener('loadedmetadata', handleTrackInit);
        handleTrackInit();

        return () => {
            video.removeEventListener('loadedmetadata', handleTrackInit);
        };
    }, [subtitlesEnabled, subtitles]);

    const stopHoldBoost = () => {
        if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
        if (longPressActiveRef.current && videoRef.current) {
            videoRef.current.playbackRate = previousPlaybackRateRef.current;
            setPlaybackRate(previousPlaybackRateRef.current);
        }
        longPressActiveRef.current = false;
        setIsHoldBoostActive(false);
    };

    const enterMobileLandscape = async () => {
        const container = containerRef.current;
        if (!container) return;
        try {
            if (!document.fullscreenElement) await container.requestFullscreen();
            const orientation = screen.orientation as ScreenOrientation & { lock?: (mode: 'landscape') => Promise<void> };
            await orientation.lock?.('landscape');
            setIsFullscreen(true);
            showSkipOverlay('Landscape mode');
        } catch (error) {
            console.warn('Landscape mode request was not available:', error);
            const mobileVideo = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
            if (!document.fullscreenElement && mobileVideo?.webkitEnterFullscreen) {
                mobileVideo.webkitEnterFullscreen();
            }
            setIsFullscreen(Boolean(document.fullscreenElement));
        }
    };

    const exitMobileLandscape = async () => {
        try {
            const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
            orientation.unlock?.();
            if (document.fullscreenElement) await document.exitFullscreen();
            setIsFullscreen(false);
        } catch (error) {
            console.warn('Could not exit landscape mode:', error);
        }
    };

    // Mobile gestures: center vertical swipe changes orientation; side hold enables temporary 2x.
    const handleTouchStart = (e: React.TouchEvent) => {
        if (e.touches.length === 1) {
            const rect = containerRef.current?.getBoundingClientRect();
            const localX = e.touches[0].clientX - (rect?.left || 0);
            const width = rect?.width || window.innerWidth;
            touchStartRef.current = {
                x: localX,
                y: e.touches[0].clientY,
                time: e.timeStamp,
                volume,
                brightness
            };
            if (localX < width * 0.35 || localX > width * 0.65) {
                longPressTimerRef.current = setTimeout(() => {
                    const video = videoRef.current;
                    if (!video) return;
                    previousPlaybackRateRef.current = video.playbackRate;
                    video.playbackRate = 2;
                    setPlaybackRate(2);
                    longPressActiveRef.current = true;
                    setIsHoldBoostActive(true);
                }, 450);
            }
        }
    };

    const handleTouchMove = (e: React.TouchEvent) => {
        const start = touchStartRef.current;
        if (!start || e.touches.length !== 1 || longPressActiveRef.current) return;
        const rect = containerRef.current?.getBoundingClientRect();
        const localX = e.touches[0].clientX - (rect?.left || 0);
        if (Math.abs(localX - start.x) > 14 || Math.abs(e.touches[0].clientY - start.y) > 14) {
            if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
    };

    const handleTouchEnd = (e: React.TouchEvent) => {
        if (!touchStartRef.current || e.changedTouches.length !== 1) return;

        if (longPressActiveRef.current) {
            stopHoldBoost();
            touchStartRef.current = null;
            return;
        }
        if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;

        const rect = containerRef.current?.getBoundingClientRect();
        const endX = e.changedTouches[0].clientX - (rect?.left || 0);
        const deltaX = endX - touchStartRef.current.x;
        const deltaY = e.changedTouches[0].clientY - touchStartRef.current.y;

        const containerWidth = containerRef.current?.clientWidth || window.innerWidth;
        const isVertical = Math.abs(deltaY) > Math.abs(deltaX);
        if (isVertical && Math.abs(deltaY) > 35) {
            const isCenterGesture = touchStartRef.current.x >= containerWidth * 0.35 && touchStartRef.current.x <= containerWidth * 0.65;
            if (isCenterGesture && deltaY < -55) {
                void enterMobileLandscape();
                touchStartRef.current = null;
                return;
            }
            if (isCenterGesture && deltaY > 55 && document.fullscreenElement) {
                void exitMobileLandscape();
                touchStartRef.current = null;
                return;
            }
            const amount = Math.max(-1, Math.min(1, -deltaY / 180));
            if (touchStartRef.current.x < containerWidth / 2) {
                const nextBrightness = Math.max(0.25, Math.min(1, touchStartRef.current.brightness + amount));
                setBrightness(nextBrightness);
                showSkipOverlay(`Brightness ${Math.round(nextBrightness * 100)}%`);
            } else {
                const nextVolume = Math.max(0, Math.min(1, touchStartRef.current.volume + amount));
                if (videoRef.current) videoRef.current.volume = nextVolume;
                setVolume(nextVolume);
                setIsMuted(nextVolume === 0);
                showSkipOverlay(`Volume ${Math.round(nextVolume * 100)}%`);
            }
        } else if (!isVertical && Math.abs(deltaX) > 45) {
            seekBy(Math.round(deltaX / 10));
        } else if (e.timeStamp - touchStartRef.current.time < 280) {
            const now = e.timeStamp;
            if (lastTapRef.current && now - lastTapRef.current.time < 350) {
                const x = endX;
                if (x < containerWidth * 0.35) seekBy(-10);
                else if (x > containerWidth * 0.65) seekBy(10);
                else handleTogglePlay();
                lastTapRef.current = null;
            } else lastTapRef.current = { time: now, x: endX };
        }
        touchStartRef.current = null;
    };

    // Draggable Custom Miniplayer Mode (Floating & Positionable on Screen)
    const handleToggleMini = React.useCallback(() => {
        if (!isMini) {
            const miniWidth = Math.min(340, window.innerWidth - 24);
            const miniHeight = miniWidth * 9 / 16;
            const initialX = Math.max(12, window.innerWidth - miniWidth - 12);
            const initialY = Math.max(12, window.innerHeight - miniHeight - 12);
            setMiniPosition({ x: initialX, y: initialY });
            setIsMini(true);
            onCompactChange?.(true);
        } else {
            setIsMini(false);
            onCompactChange?.(false);
        }
    }, [isMini, onCompactChange]);

    const handleMiniDragStart = (e: React.MouseEvent | React.TouchEvent) => {
        if (!isMini) return;

        // Prevent dragging if clicking controls or inputs
        const target = e.target as HTMLElement;
        if (target.closest('button') || target.closest('input') || target.closest('.control-bar')) {
            return;
        }

        isDraggingRef.current = true;
        
        const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
        const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
        
        dragStartRef.current = {
            x: clientX - miniPosition.x,
            y: clientY - miniPosition.y
        };
    };

    const handleMiniDragMove = (e: React.MouseEvent | React.TouchEvent) => {
        if (!isDraggingRef.current) return;
        
        const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
        const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
        
        // Calculate new drag offset
        const newX = clientX - dragStartRef.current.x;
        const newY = clientY - dragStartRef.current.y;
        
        // Restrict within screen bounds
        const bounds = containerRef.current?.getBoundingClientRect();
        const maxX = window.innerWidth - (bounds?.width || Math.min(340, window.innerWidth - 24));
        const maxY = window.innerHeight - (bounds?.height || 191);
        
        setMiniPosition({
            x: Math.max(0, Math.min(Math.max(0, maxX), newX)),
            y: Math.max(0, Math.min(Math.max(0, maxY), newY))
        });
    };

    const handleMiniDragEnd = () => {
        isDraggingRef.current = false;
    };

    useEffect(() => {
        const video = videoRef.current;
        if (!video || !url) return;

        let hls: Hls;
        let retryTimer: ReturnType<typeof setTimeout> | undefined;
        let directMetadataHandler: (() => void) | undefined;
        let disposed = false;

        // Determine stream type:
        // - HLS (.m3u8) → use hls.js
        // - Telegram proxy or any other direct URL → set as direct video src
        const isTelegramStream = url.includes('stream-telegram') || url.includes('/api/videos/');
        const isHlsUrl = url.includes('.m3u8');

        if (Hls.isSupported() && isHlsUrl && !isTelegramStream) {
            hls = new Hls({
                maxBufferLength: 30,
                maxMaxBufferLength: 60,
                manifestLoadingMaxRetry: 12,
                levelLoadingMaxRetry: 12,
                fragLoadingMaxRetry: 12,
                manifestLoadingRetryDelay: 3000,
                levelLoadingRetryDelay: 3000,
                fragLoadingRetryDelay: 3000,
            });
            hls.loadSource(url);
            hls.attachMedia(video);

            hls.on(Hls.Events.MANIFEST_PARSED, function (_event, data) {
                setQualities(data.levels);
                if (maxVideoHeight) {
                    const allowed = data.levels.reduce((highest: number, level: PlayerQuality, index: number) => Number(level.height) <= maxVideoHeight ? index : highest, -1);
                    hls.autoLevelCapping = Math.max(allowed, 0);
                }
            });

            hls.on(Hls.Events.LEVEL_SWITCHED, function () {
                setCurrentQuality(hls.currentLevel);
            });

            hls.on(Hls.Events.ERROR, function (_event, data) {
                if (!data.fatal || disposed) return;
                if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                    if (retryTimer) clearTimeout(retryTimer);
                    retryTimer = setTimeout(() => {
                        if (!disposed) hls.loadSource(url);
                    }, 5000);
                } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                    hls.recoverMediaError();
                }
            });

            hlsInstanceRef.current = hls;
        } else if (!isTelegramStream && video.canPlayType('application/vnd.apple.mpegurl')) {
            // Safari native HLS
            video.src = url;
        } else {
            // Direct MP4 / Telegram stream proxy — set src directly
            video.src = url;
            directMetadataHandler = () => setQualities([{ height: 'Original (MP4)' }]);
            video.addEventListener('loadedmetadata', directMetadataHandler, { once: true });
        }

        return () => {
            disposed = true;
            if (retryTimer) clearTimeout(retryTimer);
            if (directMetadataHandler) video.removeEventListener('loadedmetadata', directMetadataHandler);
            if (hls) {
                hls.destroy();
            }
            hlsInstanceRef.current = null;
        };
    }, [url, maxVideoHeight]);

    useEffect(() => {
        if (!videoId) return;
        const token = localStorage.getItem("accessToken");
        fetch(buildApiUrl(`/api/videos/${videoId}/player`), {
            headers: token ? { Authorization: `Bearer ${token}` } : undefined
        }).then(async (res) => res.ok ? res.json() : null).then((data) => {
            const position = data?.player?.resume?.positionSeconds;
            const heightLimit = data?.player?.subscription?.maxVideoHeight;
            setMaxVideoHeight(typeof heightLimit === "number" ? heightLimit : null);
            if (videoRef.current && position > 0 && !resumeAppliedRef.current) {
                videoRef.current.currentTime = position;
                resumeAppliedRef.current = true;
                showSkipOverlay(`Resumed at ${Math.floor(position / 60)}:${String(Math.floor(position % 60)).padStart(2, '0')}`);
            }
        }).catch(() => undefined);
    }, [videoId]);

    useEffect(() => {
        if (!videoId) return;
        const sessionStorageKey = `view-session:${videoId}`;
        const deviceStorageKey = 'podlive-device-id';
        const createClientId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const sessionId = sessionStorage.getItem(sessionStorageKey) || createClientId();
        const deviceId = localStorage.getItem(deviceStorageKey) || createClientId();
        sessionStorage.setItem(sessionStorageKey, sessionId);
        localStorage.setItem(deviceStorageKey, deviceId);

        const reportView = () => {
            const video = videoRef.current;
            if (!video || viewHeartbeatInFlightRef.current || !Number.isFinite(video.duration) || video.duration <= 0) return;
            let watchedSeconds = 0;
            for (let index = 0; index < video.played.length; index += 1) {
                watchedSeconds += Math.max(video.played.end(index) - video.played.start(index), 0);
            }
            if (watchedSeconds <= 0) return;
            viewHeartbeatInFlightRef.current = true;
            const token = localStorage.getItem('accessToken');
            fetch(buildApiUrl(`/api/videos/${videoId}/view`), {
                method: 'POST',
                keepalive: true,
                headers: {
                    'Content-Type': 'application/json',
                    'X-Device-Id': deviceId,
                    ...(token ? { Authorization: `Bearer ${token}` } : {})
                },
                body: JSON.stringify({
                    sessionId,
                    deviceId,
                    watchTimeSeconds: Math.floor(watchedSeconds),
                    durationSeconds: video.duration,
                    completionRate: watchedSeconds / video.duration
                })
            }).then(async (response) => response.ok ? response.json() : null)
                .then((data) => data?.views && onViewUpdate?.(data.views))
                .catch(() => undefined)
                .finally(() => { viewHeartbeatInFlightRef.current = false; });
        };

        const interval = window.setInterval(reportView, 10000);
        window.addEventListener('pagehide', reportView);
        return () => {
            window.clearInterval(interval);
            window.removeEventListener('pagehide', reportView);
            reportView();
        };
    }, [videoId, onViewUpdate]);

    useEffect(() => {
        if (!videoId) return;
        const saveProgress = () => {
            const token = localStorage.getItem("accessToken");
            const video = videoRef.current;
            if (!token || !video || !Number.isFinite(video.duration)) return;
            fetch(buildApiUrl(`/api/videos/${videoId}/history`), {
                method: "POST",
                keepalive: true,
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                body: JSON.stringify({
                    positionSeconds: Math.floor(video.currentTime),
                    completed: video.duration > 0 && video.currentTime / video.duration >= 0.95
                })
            }).catch(() => undefined);
        };
        const interval = window.setInterval(saveProgress, 15000);
        window.addEventListener("pagehide", saveProgress);
        return () => {
            window.clearInterval(interval);
            window.removeEventListener("pagehide", saveProgress);
            saveProgress();
        };
    }, [videoId]);

    const handleTogglePlay = () => {
        const video = videoRef.current;
        if (!video) return;
        if (video.paused) {
            video.play().catch((error) => {
                if (error?.name !== 'AbortError') console.error('Video playback failed:', error);
            });
        } else {
            video.pause();
        }
    };

    const handleVolumeSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = parseFloat(e.target.value);
        setVolume(val);
        setIsMuted(val === 0);
        if (videoRef.current) {
            videoRef.current.volume = val;
            videoRef.current.muted = val === 0;
        }
    };

    const handleToggleMute = React.useCallback(() => {
        const video = videoRef.current;
        if (!video) return;
        const nextMute = !isMuted;
        setIsMuted(nextMute);
        video.muted = nextMute;
        if (!nextMute && volume === 0) {
            setVolume(0.5);
            video.volume = 0.5;
        }
    }, [isMuted, volume]);

    const formatTime = (secs: number) => {
        if (isNaN(secs)) return "00:00";
        const m = Math.floor(secs / 60);
        const s = Math.floor(secs % 60);
        const h = Math.floor(m / 60);

        const mStr = String(m % 60).padStart(2, "0");
        const sStr = String(s).padStart(2, "0");

        if (h > 0) {
            return `${String(h).padStart(2, "0")}:${mStr}:${sStr}`;
        }
        return `${mStr}:${sStr}`;
    };

    const handleProgressClick = (e: React.MouseEvent<HTMLDivElement>) => {
        const bar = progressBarRef.current;
        const video = videoRef.current;
        if (!bar || !video || duration === 0) return;

        const rect = bar.getBoundingClientRect();
        const clickX = e.clientX - rect.left;
        const width = rect.width;
        const pct = Math.max(0, Math.min(1, clickX / width));
        
        video.currentTime = pct * duration;
        setCurrentTime(pct * duration);
    };

    const handleProgressDrag = (e: React.MouseEvent<HTMLDivElement>) => {
        if (e.buttons !== 1) return;
        handleProgressClick(e);
    };

    const handleToggleFullscreen = async () => {
        const container = containerRef.current;
        if (!container) return;
        const webkitContainer = container as HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void };
        const webkitDocument = document as Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
        try {
            if (!document.fullscreenElement && !webkitDocument.webkitFullscreenElement) {
                if (container.requestFullscreen) await container.requestFullscreen();
                else await webkitContainer.webkitRequestFullscreen?.();
                setIsFullscreen(true);
            } else {
                if (document.exitFullscreen) await document.exitFullscreen();
                else await webkitDocument.webkitExitFullscreen?.();
                setIsFullscreen(false);
            }
        } catch (error) {
            console.error("Fullscreen failed:", error);
        }
    };

    useEffect(() => {
        const onFullscreenChange = () => {
            const webkitDocument = document as Document & { webkitFullscreenElement?: Element | null };
            setIsFullscreen(Boolean(document.fullscreenElement || webkitDocument.webkitFullscreenElement));
        };
        document.addEventListener("fullscreenchange", onFullscreenChange);
        document.addEventListener("webkitfullscreenchange", onFullscreenChange);
        return () => {
            document.removeEventListener("fullscreenchange", onFullscreenChange);
            document.removeEventListener("webkitfullscreenchange", onFullscreenChange);
        };
    }, []);

    // Auto-hide controls
    useEffect(() => {
        let timer: NodeJS.Timeout;
        const handleMouseMove = () => {
            setShowControls(true);
            clearTimeout(timer);
            if (isPlaying) {
                timer = setTimeout(() => {
                    setShowControls(false);
                    setShowSettings(false);
                }, 3000);
            }
        };

        const container = containerRef.current;
        if (container) {
            container.addEventListener("mousemove", handleMouseMove);
            container.addEventListener("mouseleave", () => {
                if (isPlaying) {
                    setShowControls(false);
                    setShowSettings(false);
                }
            });
        }

        return () => {
            if (container) {
                container.removeEventListener("mousemove", handleMouseMove);
            }
            clearTimeout(timer);
        };
    }, [isPlaying]);

    // Complete keyboard control set.
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
            const video = videoRef.current;
            if (!video) return;
            const key = e.key.toLowerCase();
            switch (key) {
                case 'arrowleft':
                    e.preventDefault();
                    seekBy(-5);
                    break;
                case 'arrowright':
                    e.preventDefault();
                    seekBy(5);
                    break;
                case ' ':
                case 'k':
                    e.preventDefault();
                    handleTogglePlay();
                    break;
                case 'j': seekBy(-10); break;
                case 'l': seekBy(10); break;
                case 'arrowup': video.volume = Math.min(1, video.volume + 0.05); e.preventDefault(); break;
                case 'arrowdown': video.volume = Math.max(0, video.volume - 0.05); e.preventDefault(); break;
                case 'm': handleToggleMute(); break;
                case 'f': handleToggleFullscreen(); break;
                case 'i': handleToggleMini(); break;
                case 'c': handleToggleSubtitles(); break;
                case 'r': setIsLooping((value) => !value); break;
                case '[': setLoopRange((range) => ({ ...range, start: video.currentTime })); showSkipOverlay('Loop start set'); break;
                case ']': setLoopRange((range) => ({ ...range, end: video.currentTime })); showSkipOverlay('Loop end set'); break;
                case ',': if (video.paused) video.currentTime = Math.max(0, video.currentTime - 1 / 30); break;
                case '.': if (video.paused) video.currentTime = Math.min(video.duration, video.currentTime + 1 / 30); break;
                case '?': setShowShortcuts((value) => !value); break;
                case 'home': video.currentTime = 0; e.preventDefault(); break;
                case 'end': video.currentTime = video.duration; e.preventDefault(); break;
                case '>': video.playbackRate = Math.min(4, playbackRate + 0.25); setPlaybackRate(video.playbackRate); break;
                case '<': video.playbackRate = Math.max(0.25, playbackRate - 0.25); setPlaybackRate(video.playbackRate); break;
                default:
                    if (/^[0-9]$/.test(key)) video.currentTime = video.duration * Number(key) / 10;
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [duration, playbackRate, seekBy, handleToggleMute, handleToggleSubtitles, handleToggleMini]);

    const handleQualityChange = (levelIndex: number) => {
        const hls = hlsInstanceRef.current;
        const requestedHeight = levelIndex >= 0 ? Number(qualities[levelIndex]?.height) : 0;
        if (maxVideoHeight && requestedHeight > maxVideoHeight) {
            showSkipOverlay(`Upgrade plan for ${requestedHeight}p`);
            return;
        }
        if (hls) {
            hls.currentLevel = levelIndex;
            setCurrentQuality(levelIndex);
            setShowSettings(false);
        }
    };

    const handleSpeedChange = (rate: number) => {
        const video = videoRef.current;
        if (video) {
            video.playbackRate = rate;
            setPlaybackRate(rate);
            setShowSettings(false);
        }
    };

    const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;

    return (
        <div
            ref={containerRef}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={() => {
                stopHoldBoost();
                touchStartRef.current = null;
            }}
            onMouseDown={(e) => {
                if (isMini) handleMiniDragStart(e);
            }}
            onMouseMove={(e) => {
                if (isMini) handleMiniDragMove(e);
            }}
            onMouseUp={handleMiniDragEnd}
            onTouchStartCapture={(e) => {
                if (isMini) handleMiniDragStart(e);
            }}
            onTouchMoveCapture={(e) => {
                if (isMini) handleMiniDragMove(e);
            }}
            onTouchEndCapture={handleMiniDragEnd}
            style={isMini ? {
                position: 'fixed',
                left: `${miniPosition.x}px`,
                top: `${miniPosition.y}px`,
                width: 'min(340px, calc(100vw - 24px))',
                height: 'auto',
                zIndex: 9999,
                cursor: 'grab'
            } : undefined}
            data-theme-surface="dark"
            className={`podlive-player relative -mx-4 aspect-video w-[calc(100%_+_2rem)] bg-black overflow-hidden border-y border-white/10 shadow-2xl group/player select-none touch-pan-y sm:mx-0 sm:w-full sm:rounded-2xl sm:border fullscreen:m-0 fullscreen:h-screen fullscreen:w-screen fullscreen:aspect-auto fullscreen:rounded-none fullscreen:border-0 fullscreen:bg-black ${
                isFullscreen ? "!fixed !inset-0 !z-[99999] !m-0 !h-[100dvh] !max-h-none !w-[100dvw] !max-w-none !aspect-auto !rounded-none !border-0" : ""
            } ${
                isMini ? "shadow-[0_20px_50px_rgba(0,0,0,0.5)] border-indigo-500/30" : ""
            }`}
        >
            {isMini && (
                <div className="absolute top-2 right-2 z-50 flex items-center gap-2 bg-black/85 p-1 rounded-lg border border-white/10 backdrop-blur-md">
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            setIsMini(false);
                            onCompactChange?.(false);
                        }}
                        className="p-1 hover:bg-white/10 rounded text-zinc-300 hover:text-white transition-colors"
                        title="Restore"
                    >
                        <Maximize className="w-3.5 h-3.5" />
                    </button>
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            setIsMini(false);
                            videoRef.current?.pause();
                            onCompactChange?.(false);
                        }}
                        className="p-1 hover:bg-red-500/20 rounded text-zinc-300 hover:text-red-500 transition-colors"
                        title="Close"
                    >
                        ✕
                    </button>
                </div>
            )}

            <video
                ref={videoRef}
                crossOrigin="anonymous"
                className="absolute inset-0 h-full w-full max-h-none max-w-none cursor-pointer object-contain"
                style={{ filter: `brightness(${brightness})` }}
                poster={poster}
                onClick={handleTogglePlay}
                onDoubleClick={handleToggleFullscreen}
                onLoadStart={() => setVideoError(null)}
                onPlay={() => { setIsPlaying(true); setVideoError(null); }}
                onPause={() => setIsPlaying(false)}
                onTimeUpdate={() => {
                    const video = videoRef.current;
                    if (!video) return;
                    if (loopRange.start !== null && loopRange.end !== null && loopRange.end > loopRange.start && video.currentTime >= loopRange.end) {
                        video.currentTime = loopRange.start;
                    }
                    setCurrentTime(video.currentTime);
                    if (video.buffered.length && video.duration) {
                        setBufferedPercent((video.buffered.end(video.buffered.length - 1) / video.duration) * 100);
                    }
                }}
                onDurationChange={() => videoRef.current && setDuration(videoRef.current.duration)}
                onVolumeChange={() => {
                    if (videoRef.current) {
                        setVolume(videoRef.current.volume);
                        setIsMuted(videoRef.current.muted);
                    }
                }}
                onEnded={() => {
                    if (isLooping && videoRef.current) {
                        videoRef.current.currentTime = 0;
                        videoRef.current.play().catch(() => undefined);
                    } else if (onEnded) onEnded();
                }}
                onError={(e) => {
                    const video = e.currentTarget;
                    const isTelegramSrc = video.src && (video.src.includes('stream-telegram') || video.src.includes('/api/videos/'));
                    // MEDIA_ERR_SRC_NOT_SUPPORTED (code 4) — no usable source
                    if (video.error?.code === 4 || !video.src) {
                        if (isTelegramSrc) {
                            setVideoError('This video is currently unavailable for streaming. It was stored using Telegram (max 20 MB limit). Please ask the creator to re-upload it — new uploads support files up to 5 GB via Bunny Stream CDN.');
                        } else {
                            setVideoError('Video playback failed. The stream source is not available or not supported by your browser.');
                        }
                    } else if (video.error?.code === 2) {
                        // MEDIA_ERR_NETWORK
                        setVideoError('Network error while loading video. Please check your connection and try refreshing.');
                    }
                    console.error('[Player] Video element error:', video.error?.message, 'src:', video.src);
                }}
            >

                {subtitles && subtitles.map((sub, idx: number) => (
                    <track
                        key={sub.id}
                        kind="subtitles"
                        srcLang={sub.language}
                        label={sub.label}
                        src={sub.vtt_url}
                        default={idx === 0}
                    />
                ))}
            </video>

            {/* Video Error Overlay — shown when stream fails (e.g., Telegram 20MB limit) */}
            {videoError && (
                <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/90 px-6 text-center">
                    <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-500/20 text-red-400">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.293 4.293a1 1 0 011.414 0L21 13.586V19a2 2 0 01-2 2H5a2 2 0 01-2-2v-5.414l9.293-9.293z" />
                            <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.5" fill="none" />
                            <line x1="12" y1="8" x2="12" y2="12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                            <circle cx="12" cy="16" r="0.5" fill="currentColor" stroke="currentColor" strokeWidth="1.5" />
                        </svg>
                    </div>
                    <h3 className="mb-2 text-lg font-bold text-white">Video Unavailable</h3>
                    <p className="max-w-sm text-sm text-zinc-400 leading-relaxed">{videoError}</p>
                    <button
                        onClick={() => { setVideoError(null); window.location.reload(); }}
                        className="mt-5 rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors"
                    >
                        Refresh Page
                    </button>
                </div>
            )}

            {/* Custom Play/Pause Large Center Icon Overlay */}
            <div
                onClick={handleTogglePlay}
                className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 active:opacity-100 hover:bg-black/10 transition-all duration-300 cursor-pointer z-10"
            >
                <div className="w-16 h-16 bg-black/60 rounded-full flex items-center justify-center text-white scale-90 group-active/player:scale-100 transition-transform">
                    {isPlaying ? <Pause className="w-8 h-8 fill-current" /> : <Play className="w-8 h-8 fill-current ml-1" />}
                </div>
            </div>

            {/* Skip Overlay Feedback */}
            {skipOverlay && (
                <div className="absolute inset-0 flex items-center justify-center z-15 pointer-events-none">
                    <div className="bg-black/70 text-white text-lg font-bold px-6 py-3 rounded-xl backdrop-blur-sm animate-bounce-once">
                        {skipOverlay}
                    </div>
                </div>
            )}

            {isHoldBoostActive && (
                <div className="pointer-events-none absolute left-1/2 top-4 z-40 -translate-x-1/2 rounded-full border border-white/15 bg-black/75 px-4 py-2 text-sm font-bold text-white shadow-xl backdrop-blur-md">
                    2x speed
                </div>
            )}

            {controlsLocked && (
                <button onClick={() => setControlsLocked(false)} className="absolute z-40 right-3 top-1/2 -translate-y-1/2 rounded-full border border-white/10 bg-black/75 p-3 text-white shadow-xl backdrop-blur-md sm:right-5" title="Unlock controls" aria-label="Unlock controls">
                    <Lock className="h-5 w-5" />
                </button>
            )}

            {showShortcuts && (
                <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm" onClick={() => setShowShortcuts(false)}>
                    <div className="max-h-[85%] w-full max-w-xl overflow-auto rounded-2xl border border-white/10 bg-zinc-950 p-5" onClick={(e) => e.stopPropagation()}>
                        <div className="mb-4 flex items-center justify-between"><h3 className="font-bold">Keyboard shortcuts</h3><button onClick={() => setShowShortcuts(false)}>✕</button></div>
                        <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                            {[['Space / K','Play or pause'],['J / L','Back or forward 10s'],['← / →','Back or forward 5s'],['↑ / ↓','Volume'],['M','Mute'],['F','Fullscreen'],['I','Compact player'],['C','Captions'],['< / >','Playback speed'],['0–9','Jump to percentage'],[', / .','Frame step while paused'],['R','Loop video'],['[ / ]','Set loop range'],['?','Shortcut help']].map(([key, action]) => <div key={key} className="flex justify-between gap-3 rounded-lg bg-white/5 px-3 py-2"><kbd className="font-mono text-red-400">{key}</kbd><span className="text-zinc-300">{action}</span></div>)}
                        </div>
                    </div>
                </div>
            )}

            {/* Video controls container */}
            <div
                className={`absolute bottom-0 left-0 right-0 z-20 bg-gradient-to-t from-black via-black/70 to-transparent px-2.5 pb-2.5 pt-8 flex flex-col gap-2 transition-opacity duration-300 sm:px-4 sm:pb-4 sm:pt-12 sm:gap-3 ${
                    showControls && !controlsLocked ? "opacity-100" : "opacity-0 pointer-events-none"
                }`}
            >
                {/* 1. Progress Bar / Red Scrubber */}
                <div
                    ref={progressBarRef}
                    onClick={handleProgressClick}
                    onMouseMove={handleProgressDrag}
                    className="w-full h-1.5 hover:h-2 bg-white/20 rounded-full cursor-pointer relative group/scrubber transition-all touch-none"
                >
                    <div className="absolute top-0 left-0 h-full rounded-full bg-white/25" style={{ width: `${bufferedPercent}%` }} />
                    {/* Played progress fill */}
                    <div
                        className="absolute top-0 left-0 h-full bg-red-600 rounded-full flex items-center justify-end"
                        style={{ width: `${progressPercent}%` }}
                    >
                        {/* Scrubber Knob */}
                        <div className="w-3.5 h-3.5 bg-red-600 rounded-full scale-0 group-hover/scrubber:scale-100 group-hover/player:scale-100 absolute right-[-7px] top-1/2 -translate-y-1/2 shadow-lg transition-transform duration-100" />
                    </div>
                </div>

                {/* 2. Control bar items */}
                <div className="flex min-w-0 items-center justify-between gap-2">
                    {/* Left: Play/Pause, Volume, Time */}
                    <div className="flex min-w-0 items-center gap-2 sm:gap-3 lg:gap-4">
                        <button
                            onClick={handleTogglePlay}
                            className="grid size-9 shrink-0 place-items-center rounded-full text-white transition-colors hover:bg-white/10 hover:text-red-500 sm:size-8"
                            aria-label={isPlaying ? "Pause" : "Play"}
                        >
                            {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
                        </button>

                        {/* Skip Backward 5s */}
                        <button
                            onClick={handleSkipBackward}
                            className="relative hidden size-8 shrink-0 place-items-center rounded-full text-white transition-colors hover:bg-white/10 hover:text-red-500 min-[390px]:grid"
                            title="Back 5 seconds"
                        >
                            <SkipBack className="w-5 h-5" />
                            <span className="absolute -top-1 -right-1 text-[8px] font-bold bg-white/20 rounded px-0.5">5</span>
                        </button>

                        {/* Skip Forward 5s */}
                        <button
                            onClick={handleSkipForward}
                            className="relative hidden size-8 shrink-0 place-items-center rounded-full text-white transition-colors hover:bg-white/10 hover:text-red-500 min-[390px]:grid"
                            title="Forward 5 seconds"
                        >
                            <SkipForward className="w-5 h-5" />
                            <span className="absolute -top-1 -right-1 text-[8px] font-bold bg-white/20 rounded px-0.5">5</span>
                        </button>

                        {/* Previous Video */}
                        {hasPrev && onPrev && (
                            <button
                                onClick={onPrev}
                                className="hidden size-8 shrink-0 place-items-center rounded-full text-white transition-colors hover:bg-white/10 hover:text-red-500 lg:grid"
                                title="Previous video"
                            >
                                <ChevronFirst className="w-5 h-5" />
                            </button>
                        )}

                        {/* Next Video */}
                        {hasNext && onNext && (
                            <button
                                onClick={onNext}
                                className="hidden size-8 shrink-0 place-items-center rounded-full text-white transition-colors hover:bg-white/10 hover:text-red-500 lg:grid"
                                title="Next video"
                            >
                                <ChevronLast className="w-5 h-5" />
                            </button>
                        )}

                        <div className="hidden items-center gap-1 group/volume sm:flex">
                            <button
                                onClick={handleToggleMute}
                                className="grid size-8 shrink-0 place-items-center rounded-full text-white transition-colors hover:bg-white/10 hover:text-red-500"
                            >
                                {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
                            </button>
                            <input
                                type="range"
                                min={0}
                                max={1}
                                step={0.05}
                                value={isMuted ? 0 : volume}
                                onChange={handleVolumeSliderChange}
                                className="hidden h-1 w-16 cursor-pointer appearance-none rounded-lg bg-white/30 accent-red-600 lg:block"
                            />
                        </div>

                        <div className="whitespace-nowrap text-[11px] font-medium tabular-nums text-zinc-200 sm:text-xs">
                            <span>{formatTime(currentTime)}</span>
                            <span className="mx-1 hidden text-zinc-500 min-[460px]:inline">/</span>
                            <span className="hidden min-[460px]:inline">{formatTime(duration)}</span>
                        </div>
                    </div>

                    {/* Right: Subtitles, Miniplayer, Settings, Fullscreen */}
                    <div className="flex shrink-0 items-center gap-1 sm:gap-2">
                        <button onClick={() => setIsLooping(!isLooping)} className={`hidden size-8 place-items-center rounded-full transition-colors hover:bg-white/10 sm:grid ${isLooping ? "text-red-500" : "text-white hover:text-red-500"}`} title="Loop video" aria-label="Loop video">
                            <Repeat2 className="w-5 h-5" />
                        </button>

                        <button
                            onClick={handleToggleSubtitles}
                            className={`hidden size-8 place-items-center rounded-full text-white transition-colors hover:bg-white/10 hover:text-red-500 sm:grid ${
                                subtitlesEnabled ? "text-red-500" : ""
                            }`}
                            title="Subtitles/Closed Captions"
                        >
                            <Subtitles className="w-5 h-5" />
                        </button>

                        <button
                            onClick={handleToggleMini}
                            className={`grid size-8 place-items-center rounded-full text-white transition-colors hover:bg-white/10 hover:text-red-500 ${
                                isMini ? "text-red-500 animate-pulse" : ""
                            }`}
                            title="Compact player"
                            aria-label="Open compact player and browse"
                        >
                            <PictureInPicture2 className="w-5 h-5" />
                        </button>

                        <button
                            aria-label="Player settings"
                            aria-expanded={showSettings}
                            onClick={(event) => {
                                event.stopPropagation();
                                setShowSettings((visible) => !visible);
                            }}
                            className={`grid size-9 place-items-center rounded-full text-white transition-colors hover:bg-white/10 hover:text-red-500 sm:size-8 ${
                                showSettings ? "text-red-500 rotate-45" : ""
                            } transition-transform duration-300`}
                        >
                            <Settings className="w-5 h-5" />
                        </button>

                        <button
                            onClick={handleToggleFullscreen}
                            aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                            className="grid size-9 place-items-center rounded-full text-white transition-colors hover:bg-white/10 hover:text-red-500 sm:size-8"
                        >
                            {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
                        </button>

                        {/* Custom Quality / Speed Settings menu overlay */}
                        {showSettings && (
                            <div
                                onClick={(event) => event.stopPropagation()}
                                className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 max-h-[75dvh] w-auto overscroll-contain overflow-y-auto rounded-2xl border border-white/10 bg-zinc-950/95 text-white shadow-2xl backdrop-blur-xl animate-fade-in sm:absolute sm:inset-x-auto sm:bottom-11 sm:right-0 sm:max-h-[min(70vh,34rem)] sm:w-72"
                            >
                                <div className="sticky top-0 z-10 flex items-center justify-between border-b border-white/10 bg-zinc-950/95 px-4 py-3 backdrop-blur-xl">
                                    <span className="text-sm font-semibold">Player settings</span>
                                    <button onClick={() => setShowSettings(false)} className="grid size-7 place-items-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white" aria-label="Close settings">✕</button>
                                </div>
                                <div className="grid grid-cols-2 gap-2 p-2">
                                    <button
                                        onClick={() => { setShowSettings(false); setControlsLocked(true); }}
                                        className="flex min-h-12 items-center gap-2 rounded-xl bg-white/5 px-3 text-left text-xs font-medium text-zinc-100 transition-colors hover:bg-white/10"
                                    >
                                        <Lock className="h-4 w-4 text-red-400" /> Lock controls
                                    </button>
                                    <button
                                        onClick={() => { setShowSettings(false); setShowShortcuts(true); }}
                                        className="flex min-h-12 items-center gap-2 rounded-xl bg-white/5 px-3 text-left text-xs font-medium text-zinc-100 transition-colors hover:bg-white/10"
                                    >
                                        <Keyboard className="h-4 w-4 text-red-400" /> Shortcuts
                                    </button>
                                </div>
                                <div className="border-t border-white/10 px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                                    Audio & captions
                                </div>
                                <div className="space-y-1 p-2 pt-0">
                                    <button onClick={() => void toggleStableVolume()} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-zinc-200 hover:bg-white/5">
                                        <Volume2 className="h-4 w-4 text-zinc-400" />
                                        <span className="flex-1"><span className="block">Stable volume</span><span className="block text-[10px] text-zinc-500">Balances quiet and loud audio</span></span>
                                        <span className={`relative h-5 w-9 rounded-full transition-colors ${stableVolume ? 'bg-red-600' : 'bg-zinc-700'}`}><span className={`absolute top-0.5 size-4 rounded-full bg-white transition-transform ${stableVolume ? 'translate-x-[18px]' : 'translate-x-0.5'}`} /></span>
                                    </button>
                                    <button onClick={() => void toggleVoiceBoost()} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-zinc-200 hover:bg-white/5">
                                        <Activity className="h-4 w-4 text-zinc-400" />
                                        <span className="flex-1"><span className="block">Voice boost</span><span className="block text-[10px] text-zinc-500">Improves spoken voice clarity</span></span>
                                        <span className={`relative h-5 w-9 rounded-full transition-colors ${voiceBoost ? 'bg-red-600' : 'bg-zinc-700'}`}><span className={`absolute top-0.5 size-4 rounded-full bg-white transition-transform ${voiceBoost ? 'translate-x-[18px]' : 'translate-x-0.5'}`} /></span>
                                    </button>
                                    <button onClick={handleToggleSubtitles} disabled={!subtitles?.length} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-zinc-200 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40">
                                        <Subtitles className="h-4 w-4 text-zinc-400" />
                                        <span className="flex-1">Subtitles / CC</span>
                                        <span className={`relative h-5 w-9 rounded-full transition-colors ${subtitlesEnabled ? 'bg-red-600' : 'bg-zinc-700'}`}><span className={`absolute top-0.5 size-4 rounded-full bg-white transition-transform ${subtitlesEnabled ? 'translate-x-[18px]' : 'translate-x-0.5'}`} /></span>
                                    </button>
                                </div>
                                <div className="px-3 py-2 border-b border-white/10 text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                                    Quality
                                </div>
                                <div className="max-h-32 overflow-y-auto">
                                    <button
                                        onClick={() => handleQualityChange(-1)}
                                        className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-white/5 transition-colors cursor-pointer border-none bg-transparent outline-none ${
                                            currentQuality === -1 ? "text-red-500 font-bold bg-red-500/10" : "text-zinc-200"
                                        }`}
                                    >
                                        Auto
                                        {currentQuality === -1 && <CheckCircle2 className="w-3.5 h-3.5 text-red-500" />}
                                    </button>
                                    {qualities.length === 1 && qualities[0].height === "Original (MP4)" ? (
                                        <button className="w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-white/5 transition-colors border-t border-white/5 text-red-500 font-bold bg-red-500/10 cursor-pointer border-none bg-transparent outline-none">
                                            Original (MP4)
                                            <CheckCircle2 className="w-3.5 h-3.5 text-red-500" />
                                        </button>
                                    ) : (
                                        [...qualities].reverse().map((level, i) => {
                                            const actualIndex = qualities.length - 1 - i;
                                            const isActive = currentQuality === actualIndex;
                                            const locked = Boolean(maxVideoHeight && Number(level.height) > maxVideoHeight);
                                            return (
                                                <button
                                                    key={actualIndex}
                                                    onClick={() => handleQualityChange(actualIndex)}
                                                    className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-white/5 transition-colors border-t border-white/5 cursor-pointer border-none bg-transparent outline-none ${locked ? "text-zinc-600" :
                                                        isActive ? "text-red-500 font-bold bg-red-500/10" : "text-zinc-200"
                                                    }`}
                                                >
                                                    {level.height}p {locked && "· Premium"}
                                                    {isActive && <CheckCircle2 className="w-3.5 h-3.5 text-red-500" />}
                                                </button>
                                            );
                                        })
                                    )}
                                </div>

                                <div className="px-3 py-2 border-t border-b border-white/10 text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                                    Speed
                                </div>
                                <div className="grid grid-cols-4 gap-1.5 p-2">
                                    {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4].map((rate) => (
                                        <button
                                            key={rate}
                                            onClick={() => handleSpeedChange(rate)}
                                            className={`rounded-lg px-1.5 py-2 text-center text-[11px] transition-colors ${
                                                playbackRate === rate ? "text-red-500 font-bold bg-red-500/10" : "text-zinc-200"
                                            }`}
                                        >
                                            {rate === 1 ? "Normal" : `${rate}x`}
                                        </button>
                                    ))}
                                </div>
                                <div className="px-3 py-2 border-t border-b border-white/10 text-[10px] font-bold text-zinc-400 uppercase tracking-wider flex items-center gap-2">
                                    <Timer className="h-3 w-3" /> Sleep timer
                                </div>
                                <div className="grid grid-cols-4 gap-1 p-2">
                                    {[null, 15, 30, 60].map((minutes) => (
                                        <button key={minutes ?? 'off'} onClick={() => setSleepTimer(minutes)} className={`rounded px-1 py-2 text-[10px] ${sleepMinutes === minutes ? 'bg-red-500/20 text-red-400' : 'bg-white/5 text-zinc-300'}`}>
                                            {minutes ? `${minutes}m` : 'Off'}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function WatchPage() {
    const router = useRouter();
    const params = useParams();
    const [recording, setRecording] = useState<RecordingDetails | null>(null);
    const [loading, setLoading] = useState(true);
    const [isLiked, setIsLiked] = useState(false);
    const [isDisliked, setIsDisliked] = useState(false);
    const [isFollowing, setIsFollowing] = useState(false);
    const [newComment, setNewComment] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);

    // Playlist & Report & Menu states
    const [isBookmarked, setIsBookmarked] = useState(false);
    const [showPlaylistModal, setShowPlaylistModal] = useState(false);
    const [playlists, setPlaylists] = useState<VideoPlaylist[]>([]);
    const [newPlaylistTitle, setNewPlaylistTitle] = useState("");
    const [showReportModal, setShowReportModal] = useState(false);
    const [reportReason, setReportReason] = useState("");
    const [reportDetails, setReportDetails] = useState("");
    const [showMenu, setShowMenu] = useState(false);

    // Suggested videos states
    const [recommendedVideos, setRecommendedVideos] = useState<RecommendedVideo[]>([]);
    const [recommendedLoading, setRecommendedLoading] = useState(true);
    const [recommendedFilter, setRecommendedFilter] = useState<'all' | 'creator' | 'related'>('all');
    const [autoPlayEnabled, setAutoPlayEnabled] = useState(true);
    const [videoSubtitles, setVideoSubtitles] = useState<SubtitleTrack[]>([]);
    const [isCompactBrowsing, setIsCompactBrowsing] = useState(false);

    useEffect(() => {
        if (typeof window !== "undefined") {
            const u = localStorage.getItem("user");
            if (u) {
                try {
                    setCurrentUser(JSON.parse(u));
                } catch (e) {
                    console.error("Failed to parse user data", e);
                }
            }
        }
    }, []);

    useEffect(() => {
        let cancelled = false;
        let refreshTimer: ReturnType<typeof setTimeout> | undefined;

        const fetchRecording = async () => {
            try {
                const token = localStorage.getItem("accessToken");
                const res = await fetch(buildApiUrl(`/api/live/${params.id}/recording`), {
                    headers: token ? { Authorization: `Bearer ${token}` } : undefined
                });
                const data = await res.json();
                if (res.ok) {
                    if (cancelled) return;
                    const processingStatus = data?.video?.processing_status;
                    setRecording({
                        ...data,
                        is_processing: processingStatus === 'queued' || processingStatus === 'processing'
                    });
                    if (processingStatus === 'queued' || processingStatus === 'processing') {
                        refreshTimer = setTimeout(fetchRecording, 10000);
                    }
                } else {
                    console.error("Failed to fetch video:", data.error || res.status);
                }
            } catch (err) {
                console.error("Failed to fetch recording:", err);
            } finally {
                setLoading(false);
            }
        };

        const checkLikeStatus = async () => {
            try {
                const token = localStorage.getItem("accessToken");
                if (!token) return;
                const res = await fetch(buildApiUrl(`/api/live/${params.id}/like-status`), {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                const data = await res.json();
                if (res.ok) {
                    setIsLiked(data.liked);
                    setIsDisliked(data.disliked);
                }
            } catch (err) {
                console.error("Failed to fetch like status", err);
            }
        };

        if (params.id) {
            fetchRecording();
            checkLikeStatus();
        }

        return () => {
            cancelled = true;
            if (refreshTimer) clearTimeout(refreshTimer);
        };
    }, [params.id]);

    useEffect(() => {
        const checkFollowStatus = async () => {
            try {
                const token = localStorage.getItem("accessToken");
                if (!token || !recording?.host?.id) return;
                const res = await fetch(buildApiUrl(`/api/user/follow-status/${recording.host.id}`), {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                const data = await res.json();
                if (res.ok) {
                    setIsFollowing(data.following);
                }
            } catch (err) {
                console.error("Failed to fetch follow status", err);
            }
        };

        const checkBookmarkStatus = async () => {
            try {
                const token = localStorage.getItem("accessToken");
                if (!token || !recording?.video?.id) return;
                const res = await fetch(buildApiUrl("/api/videos/playlists"), {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                const data = await res.json();
                if (res.ok && Array.isArray(data.playlists)) {
                    const availablePlaylists = data.playlists as VideoPlaylist[];
                    const watchLater = availablePlaylists.find((p) => p.kind === 'watch_later');
                    if (watchLater) {
                        const hasVideo = watchLater.videos?.some((v) => v.video?.id === recording.video?.id);
                        setIsBookmarked(!!hasVideo);
                    }
                }
            } catch (err) {
                console.error("Failed to fetch bookmark status", err);
            }
        };

        if (recording && recording.host) {
            checkFollowStatus();
            checkBookmarkStatus();
        }
    }, [recording]);

    useEffect(() => {
        const fetchRecommendations = async () => {
            if (!recording) return;
            setRecommendedLoading(true);
            try {
                const res = await fetch(buildApiUrl("/api/live/videos?limit=30"));
                const data = await res.json();
                if (res.ok) {
                    const filtered = (data as RecommendedVideo[]).filter((vod) => vod.id !== params.id);
                    setRecommendedVideos(filtered);
                }
            } catch (err) {
                console.error("Failed to fetch recommended videos:", err);
            } finally {
                setRecommendedLoading(false);
            }
        };

        if (recording) {
            fetchRecommendations();
        }
    }, [recording, params.id]);

    // Fetch subtitles from video API
    useEffect(() => {
        const fetchSubtitles = async () => {
            if (!recording?.video?.id) return;
            try {
                const token = localStorage.getItem("accessToken");
                const res = await fetch(buildApiUrl(`/api/videos/${recording.video.id}/subtitles`), {
                    headers: token ? { Authorization: `Bearer ${token}` } : undefined
                });
                const data = await res.json();
                if (res.ok && data.subtitles) {
                    setVideoSubtitles(data.subtitles);
                }
            } catch (err) {
                console.error('Failed to fetch subtitles:', err);
            }
        };
        fetchSubtitles();
    }, [recording]);

    // Next/Previous video navigation
    const currentVideoIndex = recommendedVideos.findIndex((v) => v.id === params.id);
    const hasNextVideo = recommendedVideos.length > 0;
    const hasPrevVideo = currentVideoIndex > 0;

    const handleNextVideo = () => {
        if (recommendedVideos.length === 0) return;
        // If current video is in list, go to next; otherwise go to first
        const nextIndex = currentVideoIndex >= 0 ? currentVideoIndex + 1 : 0;
        const nextVideo = recommendedVideos[nextIndex] || recommendedVideos[0];
        if (nextVideo) {
            router.push(`/watch/${nextVideo.id}`);
        }
    };

    const handlePrevVideo = () => {
        if (currentVideoIndex > 0) {
            const prevVideo = recommendedVideos[currentVideoIndex - 1];
            if (prevVideo) {
                router.push(`/watch/${prevVideo.id}`);
            }
        }
    };

    const handleVideoEnded = () => {
        if (autoPlayEnabled && recommendedVideos.length > 0) {
            handleNextVideo();
        }
    };

    const handleViewUpdate = React.useCallback((views: string) => {
        setRecording((previous) => previous ? { ...previous, views } : previous);
    }, []);

    const displayedVideos = recommendedVideos.filter((vod) => {
        if (recommendedFilter === 'creator') return vod.host?.id === recording?.host?.id;
        if (recommendedFilter === 'related') return vod.category === recording?.category;
        return true;
    });

    const handleFollowToggle = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (!recording) return;
        try {
            const token = localStorage.getItem("accessToken");
            if (!token) {
                alert("Please login to follow creators");
                return;
            }

            const res = await fetch(buildApiUrl("/api/user/follow"), {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`
                },
                body: JSON.stringify({ creatorId: recording.host.id })
            });
            const data = await res.json();
            if (res.ok) {
                setIsFollowing(data.following);
                setRecording((prev) => prev ? ({
                    ...prev,
                    host: {
                        ...prev.host,
                        follower_count: data.following ? prev.host.follower_count + 1 : prev.host.follower_count - 1
                    }
                }) : prev);
            }
        } catch (error) {
            console.error("Error toggling follow:", error);
        }
    };

    const handleReactionToggle = async (type: 'like' | 'dislike') => {
        try {
            const token = localStorage.getItem("accessToken");
            if (!token) {
                alert(`Please log in to ${type} videos.`);
                return;
            }

            const res = await fetch(buildApiUrl(`/api/live/${params.id}/like`), {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`
                },
                body: JSON.stringify({ type })
            });

            const data = await res.json();
            if (res.ok) {
                setIsLiked(data.liked);
                setIsDisliked(data.disliked);
                setRecording((prev) => prev ? ({
                    ...prev,
                    like_count: data.like_count,
                    dislike_count: data.dislike_count
                }) : prev);
            }
        } catch (error) {
            console.error(`Error toggling ${type}:`, error);
        }
    };

    const handleBookmarkToggle = async () => {
        try {
            const token = localStorage.getItem("accessToken");
            if (!token) {
                alert("Please log in to bookmark videos.");
                return;
            }
            if (!recording?.video?.id) {
                alert("This recording is still processing and cannot be bookmarked yet.");
                return;
            }

            const playlistsRes = await fetch(buildApiUrl("/api/videos/playlists"), {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const playlistsData = await playlistsRes.json();
            if (!playlistsRes.ok) throw new Error(playlistsData.error || "Failed to fetch playlists");

            let watchLater = (playlistsData.playlists as VideoPlaylist[] | undefined)?.find((p) => p.kind === 'watch_later');

            if (!watchLater) {
                const createRes = await fetch(buildApiUrl("/api/videos/playlists"), {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Authorization": `Bearer ${token}`
                    },
                    body: JSON.stringify({ title: "Watch Later", kind: "watch_later" })
                });
                const createData = await createRes.json();
                if (!createRes.ok) throw new Error(createData.error || "Failed to create Watch Later playlist");
                watchLater = createData.playlist;
            }

            if (!watchLater) throw new Error("Watch Later playlist is unavailable");

            const videoId = recording.video.id;
            if (isBookmarked) {
                const removeRes = await fetch(buildApiUrl(`/api/videos/playlists/${watchLater.id}/videos/${videoId}`), {
                    method: "DELETE",
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                if (removeRes.ok) {
                    setIsBookmarked(false);
                }
            } else {
                const addRes = await fetch(buildApiUrl(`/api/videos/playlists/${watchLater.id}/videos`), {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Authorization": `Bearer ${token}`
                    },
                    body: JSON.stringify({ videoId })
                });
                if (addRes.ok) {
                    setIsBookmarked(true);
                }
            }
        } catch (error: unknown) {
            console.error("Bookmark toggle failed:", error);
            alert(error instanceof Error ? error.message : "Failed to toggle bookmark");
        }
    };

    const handleAddToPlaylistClick = async () => {
        try {
            const token = localStorage.getItem("accessToken");
            if (!token) {
                alert("Please log in to manage playlists.");
                return;
            }
            if (!recording?.video?.id) {
                alert("This recording is still processing and cannot be added to playlists yet.");
                return;
            }

            const res = await fetch(buildApiUrl("/api/videos/playlists"), {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const data = await res.json();
            if (res.ok) {
                setPlaylists(data.playlists || []);
                setShowPlaylistModal(true);
            }
        } catch (err) {
            console.error("Failed to fetch playlists:", err);
        }
    };

    const handleTogglePlaylistVideo = async (playlistId: string, isAlreadyIn: boolean) => {
        if (!recording?.video?.id) return;
        try {
            const token = localStorage.getItem("accessToken");
            const videoId = recording.video.id;

            if (isAlreadyIn) {
                const res = await fetch(buildApiUrl(`/api/videos/playlists/${playlistId}/videos/${videoId}`), {
                    method: "DELETE",
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                if (res.ok) {
                    setPlaylists(prev => prev.map(p => p.id === playlistId ? {
                        ...p,
                        videos: p.videos?.filter((v) => v.video?.id !== videoId)
                    } : p));
                }
            } else {
                const res = await fetch(buildApiUrl(`/api/videos/playlists/${playlistId}/videos`), {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Authorization": `Bearer ${token}`
                    },
                    body: JSON.stringify({ videoId })
                });
                if (res.ok) {
                    setPlaylists(prev => prev.map(p => p.id === playlistId ? {
                        ...p,
                        videos: [...(p.videos || []), { video: { id: videoId } }]
                    } : p));
                }
            }
        } catch (err) {
            console.error("Playlist toggle failed:", err);
        }
    };

    const handleCreatePlaylist = async () => {
        if (!newPlaylistTitle.trim()) return;
        try {
            const token = localStorage.getItem("accessToken");
            const res = await fetch(buildApiUrl("/api/videos/playlists"), {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`
                },
                body: JSON.stringify({ title: newPlaylistTitle.trim() })
            });
            const data = await res.json();
            if (res.ok) {
                setPlaylists(prev => [data.playlist, ...prev]);
                setNewPlaylistTitle("");
            }
        } catch (err) {
            console.error("Create playlist failed:", err);
        }
    };

    const handleReportVideo = async () => {
        if (!reportReason.trim()) {
            alert("Please select or enter a reason for reporting.");
            return;
        }
        try {
            const token = localStorage.getItem("accessToken");
            if (!token) {
                alert("Please log in to report videos.");
                return;
            }
            if (!recording?.video?.id) {
                alert("Cannot report this video yet.");
                return;
            }

            const res = await fetch(buildApiUrl(`/api/videos/${recording.video.id}/report`), {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`
                },
                body: JSON.stringify({ reason: reportReason, details: reportDetails })
            });
            if (res.ok) {
                alert("Thank you! The video has been reported to the moderators.");
                setShowReportModal(false);
                setReportReason("");
                setReportDetails("");
            } else {
                const data = await res.json();
                alert(data.error || "Failed to submit report.");
            }
        } catch (err) {
            console.error("Report failed:", err);
        }
    };

    const handleDeleteRecording = async () => {
        if (!confirm("Are you sure you want to delete this podcast video? This action cannot be undone.")) return;
        try {
            const token = localStorage.getItem("accessToken");
            const res = await fetch(buildApiUrl(`/api/live/${params.id}`), {
                method: "DELETE",
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (res.ok) {
                alert("Podcast deleted successfully.");
                router.push("/dashboard");
            } else {
                const data = await res.json();
                alert(data.error || "Failed to delete podcast.");
            }
        } catch (err) {
            console.error("Delete failed:", err);
        }
    };

    const handleToggleComments = async () => {
        if (!recording) return;
        try {
            const token = localStorage.getItem("accessToken");
            const nextState = !recording.chat_enabled;
            const res = await fetch(buildApiUrl(`/api/live/${params.id}/settings`), {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`
                },
                body: JSON.stringify({ chat_enabled: nextState })
            });
            if (res.ok) {
                setRecording((prev) => prev ? ({ ...prev, chat_enabled: nextState }) : prev);
            }
        } catch (err) {
            console.error("Failed to toggle comments:", err);
        }
    };

    const handleShare = async () => {
        if (!recording) return;
        const shareData = {
            title: recording.title,
            text: `Check out this podcast: ${recording.title} on PodLive!`,
            url: window.location.href,
        };

        try {
            if (navigator.share) {
                await navigator.share(shareData);
            } else {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    await navigator.clipboard.writeText(window.location.href);
                } else {
                    const textArea = document.createElement("textarea");
                    textArea.value = window.location.href;
                    document.body.appendChild(textArea);
                    textArea.select();
                    document.execCommand("copy");
                    document.body.removeChild(textArea);
                }
                alert("Link copied to clipboard!");
            }
        } catch (err) {
            console.error("Share failed:", err);
        }
    };

    const handlePostComment = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        if (!newComment.trim()) return;

        setIsSubmitting(true);
        try {
            const token = localStorage.getItem("accessToken");
            if (!token) {
                alert("Please log in to post a comment.");
                setIsSubmitting(false);
                return;
            }

            const res = await fetch(buildApiUrl(`/api/live/${params.id}/comment`), {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`
                },
                body: JSON.stringify({ message: newComment })
            });

            const data = await res.json();
            if (res.ok) {
                setRecording((prev) => prev ? ({
                    ...prev,
                    chat_messages: [...(prev.chat_messages || []), data.comment]
                }) : prev);
                setNewComment("");
            } else {
                alert(data.error || 'Failed to post comment');
            }
        } catch (err) {
            console.error("Error posting comment", err);
        } finally {
            setIsSubmitting(false);
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center">
                <Loader2 className="w-10 h-10 animate-spin text-indigo-500" />
            </div>
        );
    }

    if (!recording) {
        return (
            <div className="min-h-screen bg-[#0a0a0a] flex flex-col items-center justify-center text-white">
                <h1 className="text-2xl font-bold mb-2">Video Not Found</h1>
                <p className="text-zinc-400 mb-6">This recording may have been deleted or is unavailable.</p>
                <button onClick={() => router.push('/')} className="px-6 py-2 bg-indigo-600 rounded-full font-medium hover:bg-indigo-500 transition-colors">
                    Go Home
                </button>
            </div>
        );
    }

    const host = recording.host;
    const avatarUrl = host.avatar_url || `https://ui-avatars.com/api/?name=${host.display_name}&background=random`;
    const isOwner = currentUser && host?.id === currentUser.id;

    return (
        <div className="min-h-screen bg-[#0a0a0a] text-white selection:bg-indigo-500/30 font-sans pb-20">

            <div className={isCompactBrowsing ? "fixed inset-0 z-40 overflow-y-auto bg-[#080808]" : "hidden"}>
                {isCompactBrowsing && <VideoFeed />}
            </div>

            {!isCompactBrowsing && <BrowseNavigation />}
            <main className="browse-content mx-auto max-w-[1800px] px-4 pt-0 sm:pt-4 md:px-6 md:pt-6 xl:px-8">
                <div className="flex flex-col gap-6 lg:flex-row xl:gap-8">

                    {/* ===== LEFT COLUMN (VIDEO & INFO) ===== */}
                    <div className="w-full min-w-0 flex-1">

                        {/* VIDEO PLAYER CONTAINER */}
                        {recording.is_processing ? (
                            <div className="relative -mx-4 flex aspect-video w-[calc(100%_+_2rem)] flex-col items-center justify-center overflow-hidden border-y border-white/10 bg-zinc-900 p-5 text-center shadow-2xl sm:mx-0 sm:w-full sm:rounded-2xl sm:border sm:p-8">
                                <Activity className="w-12 h-12 text-indigo-500 animate-pulse mb-6" />
                                <h2 className="text-2xl font-bold text-white mb-2">Processing High-Quality Video</h2>
                                <p className="text-zinc-400 max-w-md">
                                    We&apos;re currently converting this video into multiple resolutions (1080p, 720p, 480p) for smooth, buffer-free adaptive streaming.
                                </p>
                                <div className="mt-8 flex items-center gap-2 text-indigo-400 text-sm font-semibold bg-indigo-500/10 px-4 py-2 rounded-full">
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    Please check back in a few moments...
                                </div>
                            </div>
                        ) : (
                            <HlsPlayer
                                videoId={recording.video?.id}
                                url={recording.recording_url}
                                poster={recording.thumbnail_url || "https://images.unsplash.com/photo-1611162617474-5b21e879e113?auto=format&fit=crop&q=80&w=1200"}
                                subtitles={videoSubtitles.length > 0 ? videoSubtitles : (recording.subtitles || [])}
                                onNext={handleNextVideo}
                                onPrev={handlePrevVideo}
                                onEnded={handleVideoEnded}
                                onViewUpdate={handleViewUpdate}
                                onCompactChange={setIsCompactBrowsing}
                                hasNext={hasNextVideo}
                                hasPrev={hasPrevVideo}
                            />
                        )}

                        {/* Auto-play toggle */}
                        <div className="flex items-center justify-end mt-2 gap-2">
                            <span className="text-xs text-zinc-400">Auto-play</span>
                            <button
                                onClick={() => setAutoPlayEnabled(!autoPlayEnabled)}
                                className={`relative w-10 h-5 rounded-full transition-colors duration-200 ${
                                    autoPlayEnabled ? 'bg-red-600' : 'bg-zinc-700'
                                }`}
                            >
                                <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform duration-200 ${
                                    autoPlayEnabled ? 'translate-x-5' : 'translate-x-0.5'
                                }`} />
                            </button>
                        </div>

                        {/* VIDEO INFO */}
                        <div className="mt-6">
                            <div className="flex flex-wrap gap-2 mb-3">
                                <span className="px-2.5 py-1 rounded-md bg-indigo-500/10 text-indigo-400 text-xs font-bold uppercase tracking-wider border border-indigo-500/20">
                                    {recording.category || 'Podcast'}
                                </span>
                                <span className="px-2.5 py-1 rounded-md bg-zinc-800 text-zinc-300 text-xs font-medium flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {formatDistanceToNow(new Date(recording.ended_at || recording.created_at), { addSuffix: true })}
                                </span>
                            </div>

                            <h1 className="text-2xl md:text-3xl font-bold tracking-tight mb-4">
                                {recording.title}
                            </h1>

                            {/* ACTION BAR */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-4 border-y border-white/10">
                                <div className="flex flex-wrap items-center gap-3 text-sm text-zinc-400">
                                    <div className="flex items-center gap-1.5 bg-white/5 py-1.5 px-3 rounded-lg border border-white/5">
                                        <Users className="w-4 h-4 text-indigo-400" />
                                        <span className="font-medium text-white">{recording.views || 0} Views</span>
                                    </div>
                                    <div className="flex items-center gap-1.5 bg-white/5 py-1.5 px-3 rounded-lg border border-white/5">
                                        <Activity className="w-4 h-4 text-zinc-300" />
                                        <span className="font-medium text-white">{recording.viewer_count_peak || 25} Peak</span>
                                    </div>
                                </div>

                                <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap sm:gap-3">
                                    <div className="flex shrink-0 items-center rounded-full border border-white/10 bg-white/5 p-0.5">
                                        <button
                                            onClick={() => handleReactionToggle('like')}
                                            className={`flex items-center gap-1.5 rounded-full px-3 py-2 font-medium transition-all sm:px-4 ${isLiked ? 'bg-pink-500/20 text-pink-500 border border-pink-500/30' : 'hover:bg-white/5 text-white'}`}
                                        >
                                            <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                                            <span>{recording.like_count || 0}</span>
                                        </button>
                                        <div className="w-[1px] h-5 bg-white/10 mx-1" />
                                        <button
                                            onClick={() => handleReactionToggle('dislike')}
                                            className={`flex items-center gap-1.5 rounded-full px-3 py-2 font-medium transition-all sm:px-4 ${isDisliked ? 'bg-red-500/20 text-red-500 border border-red-500/30' : 'hover:bg-white/5 text-white'}`}
                                        >
                                            <ThumbsDown className={`w-4 h-4 ${isDisliked ? 'fill-current' : ''}`} />
                                            <span>{recording.dislike_count || 0}</span>
                                        </button>
                                    </div>
                                    <button
                                        onClick={handleShare}
                                        className="flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-indigo-500/20 bg-indigo-600/10 px-3 py-2 font-medium text-indigo-400 transition-all hover:bg-indigo-600/20 sm:px-4"
                                    >
                                        <Share2 className="w-5 h-5" />
                                        <span className="hidden min-[420px]:inline">Share</span>
                                    </button>
                                    <button
                                        onClick={handleBookmarkToggle}
                                        className={`flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-2 rounded-full px-3 py-2 font-medium transition-all sm:px-4 ${isBookmarked ? 'bg-amber-500/20 text-amber-500 border border-amber-500/50' : 'bg-white/5 hover:bg-white/10 text-white border border-transparent'}`}
                                    >
                                        <Bookmark className={`w-5 h-5 ${isBookmarked ? 'fill-current' : ''}`} />
                                        <span className="hidden md:inline">{isBookmarked ? 'Bookmarked' : 'Bookmark'}</span>
                                    </button>
                                    <div className="relative ml-auto shrink-0 sm:ml-0">
                                        <button
                                            onClick={() => setShowMenu(!showMenu)}
                                            className="grid min-h-10 min-w-10 place-items-center rounded-full bg-white/5 text-white transition-colors hover:bg-white/10"
                                        >
                                            <MoreVertical className="w-5 h-5" />
                                        </button>
                                        {showMenu && (
                                            <div className="absolute right-0 mt-2 w-48 bg-zinc-900 border border-zinc-800 rounded-xl shadow-xl z-50 p-1">
                                                <button
                                                    onClick={() => {
                                                        setShowMenu(false);
                                                        handleAddToPlaylistClick();
                                                    }}
                                                    className="w-full text-left px-4 py-2 hover:bg-white/5 text-sm rounded-lg text-zinc-300 hover:text-white transition-colors flex items-center gap-2"
                                                >
                                                    Add to Playlist
                                                </button>
                                                <button
                                                    onClick={() => {
                                                        setShowMenu(false);
                                                        setShowReportModal(true);
                                                    }}
                                                    className="w-full text-left px-4 py-2 hover:bg-white/5 text-sm rounded-lg text-red-400 hover:text-red-300 transition-colors flex items-center gap-2"
                                                >
                                                    <Flag className="w-4 h-4" />
                                                    Report Video
                                                </button>
                                                {isOwner && (
                                                    <button
                                                        onClick={() => {
                                                            setShowMenu(false);
                                                            handleDeleteRecording();
                                                        }}
                                                        className="w-full text-left px-4 py-2 hover:bg-red-500/10 text-sm rounded-lg text-red-500 hover:text-red-400 transition-colors flex items-center gap-2 border-t border-white/5"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                        Delete Video
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* HOST PROFILE BANNER */}
                            <div className="mt-6 p-4 rounded-xl bg-gradient-to-r from-zinc-900 to-zinc-950 border border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div
                                    className="flex items-center gap-4 cursor-pointer group"
                                    onClick={() => router.push(`/creator/${host.id}`)}
                                >
                                    <div className="relative">
                                        <Image unoptimized src={avatarUrl} alt={host.display_name} width={56} height={56} className="w-14 h-14 rounded-full object-cover border-2 border-transparent group-hover:border-indigo-500 transition-colors" />
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <h3 className="font-bold text-lg text-white group-hover:text-indigo-400 transition-colors">{host.display_name}</h3>
                                            {host.is_verified && <CheckCircle2 className="w-4 h-4 text-blue-500" fill="currentColor" stroke="white" />}
                                        </div>
                                        <p className="text-sm text-zinc-400 font-medium">@{host.unique_handle} • {host.follower_count || 0} Followers</p>
                                    </div>
                                </div>

                                <button
                                    onClick={handleFollowToggle}
                                    className={`px-6 py-2.5 rounded-full font-bold transition-all duration-300 w-full sm:w-auto ${isFollowing
                                        ? "bg-zinc-800 text-white hover:bg-zinc-700"
                                        : "bg-white text-black hover:bg-zinc-200 shadow-[0_0_15px_rgba(255,255,255,0.2)]"
                                        }`}
                                >
                                    {isFollowing ? "Following" : "Follow"}
                                </button>
                            </div>                            {/* DESCRIPTION SECTION */}
                            <div className="mt-6 p-5 rounded-xl bg-zinc-900/50 border border-white/5">
                                <h4 className="font-semibold text-white mb-2">Description</h4>
                                <p className="text-zinc-300 leading-relaxed whitespace-pre-wrap text-sm md:text-base">
                                    {recording.description || "No description provided for this broadcast."}
                                </p>
                            </div>

                            {/* Wider comments section */}
                            <div className="mt-8 bg-zinc-900/30 border border-white/5 rounded-2xl flex flex-col overflow-hidden">
                                <div className="p-4 border-b border-white/5 flex items-center justify-between bg-zinc-950/20">
                                    <h3 className="font-bold flex items-center gap-2">
                                        <MessageSquare className="w-5 h-5 text-indigo-400" />
                                        Comments ({recording.chat_messages?.length || 0})
                                    </h3>
                                </div>

                                {isOwner && (
                                    <div className="flex items-center justify-between p-3 mx-4 mt-4 rounded-xl bg-indigo-500/10 border border-indigo-500/20">
                                        <div className="flex items-center gap-2">
                                            <Settings className="w-4 h-4 text-indigo-400" />
                                            <span className="text-sm font-semibold text-white">Creator comment control</span>
                                        </div>
                                        <button
                                            onClick={handleToggleComments}
                                            className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${recording.chat_enabled ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30' : 'bg-green-500/20 text-green-400 hover:bg-green-500/30'}`}
                                        >
                                            {recording.chat_enabled ? "Disable Comments" : "Enable Comments"}
                                        </button>
                                    </div>
                                )}

                                {recording.chat_enabled ? (
                                    <>
                                        {/* Comment Input */}
                                        <div className="p-4 bg-zinc-950/10 border-b border-white/5">
                                            <form onSubmit={handlePostComment} className="flex items-center gap-3">
                                                <input
                                                    type="text"
                                                    value={newComment}
                                                    onChange={(e) => setNewComment(e.target.value)}
                                                    placeholder="Add a public comment..."
                                                    className="w-full bg-zinc-900/80 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-indigo-500/70 placeholder:text-zinc-500 text-white"
                                                    disabled={isSubmitting}
                                                />
                                                <button
                                                    type="submit"
                                                    disabled={!newComment.trim() || isSubmitting}
                                                    className="px-5 py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-95 text-sm shrink-0 flex items-center gap-2"
                                                >
                                                    {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                                                    Comment
                                                </button>
                                            </form>
                                        </div>

                                        {/* Comment List */}
                                        <div className="p-5 max-h-[400px] overflow-y-auto space-y-4">
                                            {(!recording.chat_messages || recording.chat_messages.length === 0) ? (
                                                <div className="flex flex-col items-center justify-center py-8 text-zinc-500">
                                                    <MessageSquare className="w-8 h-8 mb-2 opacity-50" />
                                                    <p className="text-sm">No comments yet. Share your thoughts!</p>
                                                </div>
                                            ) : (
                                                recording.chat_messages.map((chat) => {
                                                    const hash = [...chat.sender_handle].reduce((acc, char) => acc + char.charCodeAt(0), 0);
                                                    const colors = ['bg-orange-500', 'bg-green-500', 'bg-blue-500', 'bg-pink-500', 'bg-purple-500', 'bg-indigo-500'];
                                                    const textColor = colors[hash % colors.length].replace('bg-', 'text-');
                                                    const bgColor = colors[hash % colors.length];

                                                    return (
                                                        <div key={chat.id} className="flex gap-3">
                                                            <div className={`w-9 h-9 rounded-full ${bgColor} flex items-center justify-center shrink-0`}>
                                                                <span className="text-sm font-bold text-white uppercase">{chat.sender_handle.charAt(0)}</span>
                                                            </div>
                                                            <div>
                                                                <div className="flex items-baseline gap-2">
                                                                    <span className={`font-semibold text-sm ${textColor}`}>{chat.sender_handle}</span>
                                                                    <span className="text-[10px] text-zinc-500 font-medium">
                                                                        {new Date(chat.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                                    </span>
                                                                </div>
                                                                <p className="text-sm text-zinc-300 mt-1 whitespace-pre-wrap break-words">{chat.message}</p>
                                                            </div>
                                                        </div>
                                                    );
                                                })
                                            )}
                                        </div>
                                    </>
                                ) : (
                                    <div className="flex flex-col items-center justify-center py-12 text-zinc-500">
                                        <MessageSquare className="w-12 h-12 mb-3 opacity-30 text-indigo-400" />
                                        <p className="text-zinc-400 font-medium text-sm">Comments are disabled for this video.</p>
                                    </div>
                                )}
                            </div>

                        </div>
                    </div>

                    {/* ===== RIGHT COLUMN (SUGGESTED VIDEOS) ===== */}
                    <div className="w-full lg:w-[400px] shrink-0">
                        <div className="space-y-4">
                            {/* Header & Filter Pills */}
                            <div>
                                <h3 className="font-bold text-lg mb-3 text-white flex items-center gap-2">
                                    <Activity className="w-4 h-4 text-indigo-400" />
                                    Suggested Videos
                                </h3>
                                <div className="flex flex-wrap gap-2 mb-4">
                                    <button
                                        onClick={() => setRecommendedFilter('all')}
                                        className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
                                            recommendedFilter === 'all'
                                                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                                                : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-white'
                                        }`}
                                    >
                                        All
                                    </button>
                                    <button
                                        onClick={() => setRecommendedFilter('creator')}
                                        className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
                                            recommendedFilter === 'creator'
                                                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                                                : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-white'
                                        }`}
                                    >
                                        From Creator
                                    </button>
                                    <button
                                        onClick={() => setRecommendedFilter('related')}
                                        className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
                                            recommendedFilter === 'related'
                                                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                                                : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-white'
                                        }`}
                                    >
                                        Related (Category)
                                    </button>
                                </div>
                            </div>

                            {/* Videos Stack */}
                            <div className="space-y-3">
                                {recommendedLoading ? (
                                    [...Array(6)].map((_, i) => (
                                        <div key={i} className="flex gap-3 animate-pulse">
                                            <div className="w-32 aspect-video bg-zinc-900 rounded-lg shrink-0" />
                                            <div className="flex-1 space-y-2 py-1">
                                                <div className="h-3.5 bg-zinc-900 rounded w-11/12" />
                                                <div className="h-3 bg-zinc-900 rounded w-2/3" />
                                            </div>
                                        </div>
                                    ))
                                ) : displayedVideos.length === 0 ? (
                                    <p className="text-sm text-zinc-500 text-center py-8">No matching recommendations.</p>
                                ) : (
                                    displayedVideos.map((vod) => {
                                        return (
                                            <div
                                                key={vod.id}
                                                onClick={() => router.push(`/watch/${vod.id}`)}
                                                className="flex gap-3 group cursor-pointer hover:bg-white/[0.02] p-1.5 rounded-xl transition-all duration-200"
                                            >
                                                {/* Thumbnail */}
                                                <div className="relative w-32 aspect-video shrink-0 bg-zinc-900 rounded-lg overflow-hidden border border-white/5">
                                                    <Image
                                                        unoptimized
                                                        src={vod.thumbnail_url || "https://images.unsplash.com/photo-1611162617474-5b21e879e113?auto=format&fit=crop&q=80&w=600"}
                                                        alt={vod.title}
                                                        fill
                                                        sizes="128px"
                                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                                    />
                                                    {vod.video?.duration_seconds && (
                                                        <span className="absolute bottom-1 right-1 bg-black/80 text-white text-[10px] px-1 py-0.5 rounded font-mono font-bold z-10">
                                                            {(() => {
                                                                const secs = vod.video.duration_seconds;
                                                                if (isNaN(secs)) return "0:00";
                                                                const h = Math.floor(secs / 3600);
                                                                const m = Math.floor((secs % 3600) / 60);
                                                                const s = Math.floor(secs % 60);
                                                                const formattedS = s < 10 ? `0${s}` : s;
                                                                if (h > 0) {
                                                                    const formattedM = m < 10 ? `0${m}` : m;
                                                                    return `${h}:${formattedM}:${formattedS}`;
                                                                }
                                                                return `${m}:${formattedS}`;
                                                            })()}
                                                        </span>
                                                    )}
                                                </div>

                                                {/* Metadata */}
                                                <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                                                    <div>
                                                        <h4 className="text-xs font-bold text-zinc-100 group-hover:text-indigo-400 line-clamp-2 transition-colors leading-snug duration-150">
                                                            {vod.title}
                                                        </h4>
                                                    </div>
                                                    <p className="text-[10px] text-zinc-500 truncate mt-1">
                                                        {vod.views || 0} views • {formatDistanceToNow(new Date(vod.ended_at || vod.created_at), { addSuffix: true })}
                                                    </p>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </main>

            {/* Playlists Modal */}
            {showPlaylistModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-zinc-900 border border-white/10 rounded-2xl w-full max-w-md p-6 relative">
                        <button
                            onClick={() => setShowPlaylistModal(false)}
                            className="absolute top-4 right-4 text-zinc-400 hover:text-white transition-colors"
                        >
                            ✕
                        </button>
                        <h3 className="text-xl font-bold text-white mb-4">Save to Playlist</h3>
                        <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                            {playlists.length === 0 ? (
                                <p className="text-zinc-500 text-sm">No playlists found. Create one below!</p>
                            ) : (
                                playlists.map((p) => {
                                    const isAlreadyIn = p.videos?.some((v) => v.video?.id === recording?.video?.id);
                                    return (
                                        <label key={p.id} className="flex items-center gap-3 p-3 bg-white/5 rounded-xl border border-white/5 cursor-pointer hover:bg-white/10 transition-colors">
                                            <input
                                                type="checkbox"
                                                checked={!!isAlreadyIn}
                                                onChange={() => handleTogglePlaylistVideo(p.id, !!isAlreadyIn)}
                                                className="rounded border-white/20 bg-zinc-800 text-indigo-600 focus:ring-indigo-500 focus:ring-offset-zinc-900"
                                            />
                                            <span className="text-sm font-semibold text-white">{p.title}</span>
                                        </label>
                                    );
                                })
                            )}
                        </div>
                        <div className="border-t border-white/5 mt-5 pt-4">
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    placeholder="New playlist name..."
                                    value={newPlaylistTitle}
                                    onChange={(e) => setNewPlaylistTitle(e.target.value)}
                                    className="w-full bg-zinc-950 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500/70"
                                />
                                <button
                                    onClick={handleCreatePlaylist}
                                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl text-sm transition-colors"
                                >
                                    Create
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Report Modal */}
            {showReportModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-zinc-900 border border-white/10 rounded-2xl w-full max-w-md p-6 relative">
                        <button
                            onClick={() => setShowReportModal(false)}
                            className="absolute top-4 right-4 text-zinc-400 hover:text-white transition-colors"
                        >
                            ✕
                        </button>
                        <h3 className="text-xl font-bold text-white mb-4">Report Video</h3>
                        <div className="space-y-4">
                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5">Reason</label>
                                <select
                                    value={reportReason}
                                    onChange={(e) => setReportReason(e.target.value)}
                                    className="w-full bg-zinc-950 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500/70"
                                >
                                    <option value="">Select a reason...</option>
                                    <option value="Spam or misleading">Spam or misleading</option>
                                    <option value="Sexual content">Sexual content</option>
                                    <option value="Violent or repulsive content">Violent or repulsive content</option>
                                    <option value="Hateful or abusive content font-medium">Hateful or abusive content</option>
                                    <option value="Harmful or dangerous acts">Harmful or dangerous acts</option>
                                    <option value="Child abuse">Child abuse</option>
                                    <option value="Infringes my rights">Infringes my rights</option>
                                    <option value="Other">Other</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1.5">Details (Optional)</label>
                                <textarea
                                    placeholder="Provide additional details..."
                                    value={reportDetails}
                                    onChange={(e) => setReportDetails(e.target.value)}
                                    rows={3}
                                    className="w-full bg-zinc-950 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500/70 resize-none"
                                />
                            </div>
                            <button
                                onClick={handleReportVideo}
                                className="w-full py-2.5 bg-red-600 hover:bg-red-500 text-white font-bold rounded-xl text-sm transition-colors mt-2"
                            >
                                Submit Report
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
