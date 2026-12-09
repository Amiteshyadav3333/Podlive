"use client";

import { useEffect, useState, useRef, useCallback, useMemo } from "react";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Mic, MicOff, VideoIcon, VideoOff, Users, MessageSquare, Loader2, Share2, UserX, Maximize, Minimize, Eye, EyeOff, Clock, Settings2 } from "lucide-react";
import {
    LiveKitRoom,
    RoomAudioRenderer,
    PreJoin,
    useParticipants,
    useTracks,
    ParticipantTile,
    ControlBar,
    StartAudio,
    useLocalParticipant,
    useParticipantInfo
} from "@livekit/components-react";

import { createLocalScreenTracks, Track, type LocalTrack, type Participant } from "livekit-client";
import type { Socket } from "socket.io-client";
import type { LocalUserChoices, TrackReferenceOrPlaceholder } from "@livekit/components-react";
import "@livekit/components-styles";
import axios from "axios";
import { useSocket } from "@/providers/SocketProvider";
import { buildApiUrl, fetchLiveKitWsUrl } from "@/lib/api";
import type { ChatMessage, InviteStatusMessage, StageGuest, StageInvite } from "@/lib/models";
import { getErrorMessage } from "@/lib/models";

const LIVE_ROOM_OPTIONS = {
    adaptiveStream: true,
    dynacast: true,
};




// ─────────────────────────────────────────────────────────────
// RoomHeader
// ─────────────────────────────────────────────────────────────
function RoomHeader({
    roomName,
    isHost,
    id,
    freeAccessEndsAt,
    onTrialExpired,
}: {
    roomName: string;
    isHost: boolean;
    id: string;
    freeAccessEndsAt?: string | null;
    onTrialExpired?: () => void;
}) {
    const router = useRouter();
    const participants = useParticipants();
    const viewerCount = Math.max(0, participants.length - 1);
    const [isSaving, setIsSaving] = useState(false);
    const [secondsLeft, setSecondsLeft] = useState<number | null>(() => {
        if (!freeAccessEndsAt) return null;
        return Math.max(0, Math.floor((new Date(freeAccessEndsAt).getTime() - Date.now()) / 1000));
    });

    useEffect(() => {
        if (!freeAccessEndsAt) {
            setSecondsLeft(null);
            return;
        }

        const checkTime = () => {
            const diff = Math.max(0, Math.floor((new Date(freeAccessEndsAt).getTime() - Date.now()) / 1000));
            setSecondsLeft(diff);
            if (diff <= 0) {
                onTrialExpired?.();
            }
        };

        checkTime();
        const interval = setInterval(checkTime, 1000);
        return () => clearInterval(interval);
    }, [freeAccessEndsAt, onTrialExpired]);

    const formatRemaining = (sec: number) => {
        const mins = Math.floor(sec / 60);
        const secs = sec % 60;
        return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
    };

    const handleShare = async () => {
        const shareData = {
            title: `Live Podcast: ${roomName}`,
            text: `Join my live podcast on PodLive: ${roomName}!`,
            url: window.location.href,
        };
        let shared = false;
        try {
            if (navigator.share) {
                await navigator.share(shareData);
                shared = true;
            }
        } catch {
            // Share permission denied or not supported; fallback to clipboard
        }

        if (!shared) {
            try {
                await navigator.clipboard.writeText(window.location.href);
                alert("Link copied to clipboard!");
            } catch (copyErr) {
                console.error("Copy link failed:", copyErr);
            }
        }
    };

    const handleEndStream = async () => {
        if (!isHost) {
            router.push("/discover");
            return;
        }

        setIsSaving(true);
        const lsToken = localStorage.getItem("accessToken");

        try {
            // Mark session as ended on backend (no video upload)
            await axios.post(
                buildApiUrl(`/api/live/${id}/end`),
                {},
                { headers: { Authorization: `Bearer ${lsToken}` } }
            );
        } catch (err) {
            console.error("Failed to end stream:", err);
        } finally {
            router.push("/dashboard");
        }
    };

    return (
        <header className="relative z-20 flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-white/10 bg-[#14141e] px-3 py-2 sm:px-6">
            <div className="flex items-center gap-2 sm:gap-4 min-w-0">
                <Link href="/discover" aria-label="Browse live streams" className="hidden min-h-10 shrink-0 items-center text-sm font-semibold text-zinc-300 sm:flex">PodLive</Link>
                <div className="flex items-center gap-1.5 bg-red-500/20 text-red-500 px-2 py-1 sm:px-3 sm:py-1.5 rounded-md text-xs sm:text-sm font-bold shrink-0">
                    <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-red-500 animate-pulse"></span>
                    LIVE
                </div>

                {isHost && secondsLeft !== null && (
                    <div
                        className={`flex items-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg text-xs sm:text-sm font-bold shrink-0 border ${
                            secondsLeft < 300
                                ? "bg-red-500/20 text-red-400 border-red-500/40 animate-pulse"
                                : "bg-amber-500/15 text-amber-300 border-amber-500/30"
                        }`}
                        title="Free 1-Hour Live Streaming Trial Remaining"
                    >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Trial: {formatRemaining(secondsLeft)}</span>
                    </div>
                )}

                <span className="font-semibold px-2 sm:px-4 border-l border-white/10 text-zinc-300 text-xs sm:text-sm truncate max-w-[45vw] sm:max-w-[40vw]">
                    {roomName || id}
                </span>
            </div>

            <div className="flex items-center gap-2 sm:gap-4 md:gap-6 shrink-0">
                <button
                    aria-label="Share live podcast"
                    onClick={handleShare}
                    className="flex min-h-10 items-center gap-1.5 px-2 sm:px-3 bg-indigo-600/10 hover:bg-indigo-600/20 rounded-lg font-medium text-indigo-400 transition-all border border-indigo-500/20 text-xs sm:text-sm"
                >
                    <Share2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    <span className="hidden sm:inline">Share</span>
                </button>
                <div className="flex items-center gap-1.5 text-zinc-400 font-semibold px-2 py-1.5 sm:px-4 sm:py-1.5 rounded-full bg-zinc-900 border border-zinc-800 text-xs sm:text-sm">
                    <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-400" />
                    <span>{viewerCount}</span>
                </div>
                <button
                    onClick={handleEndStream}
                    disabled={isSaving}
                    className="min-h-10 bg-red-600 hover:bg-red-500 px-3 sm:px-4 rounded-lg font-bold flex items-center gap-1.5 transition-colors border-none cursor-pointer disabled:opacity-50 text-xs sm:text-sm"
                >
                    {isSaving ? (
                        <>
                            <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin" />
                            <span>Saving…</span>
                        </>
                    ) : isHost ? (
                        <>
                            <span className="hidden sm:inline">End Podcast</span>
                            <span className="sm:hidden">End</span>
                        </>
                    ) : (
                        <>
                            <span className="hidden sm:inline">Leave Room</span>
                            <span className="sm:hidden">Leave</span>
                        </>
                    )}
                </button>
            </div>
        </header>
    );
}

// ─────────────────────────────────────────────────────────────
// StageLayout
// ─────────────────────────────────────────────────────────────
type StageView = { hidden: string[]; focus?: string | null; size: number; solo: boolean };

const defaultStage: StageView = { hidden: [], size: 70, solo: false };
const stageTrackId = (track: TrackReferenceOrPlaceholder) => `${track.participant.identity}-${track.source}`;

function stageMetadata(metadata?: string): { role?: string; stage?: StageView } {
    try {
        return JSON.parse(metadata || "{}") || {};
    } catch {
        return {};
    }
}

function stageTracks(tracks: TrackReferenceOrPlaceholder[]) {
    return tracks.filter(({ participant, publication }) => {
        const { role } = stageMetadata(participant.metadata);
        return role === "host" || role === "stage" || Boolean(publication && !publication.isMuted);
    });
}

function StageLayout({
    isBroadcaster, allTracks, view, focus,
}: {
    isBroadcaster: boolean;
    allTracks: TrackReferenceOrPlaceholder[];
    view: StageView;
    focus: string | null;
}) {
    const { localParticipant, isMicrophoneEnabled } = useLocalParticipant();
    const [screenTracks, setScreenTracks] = useState<LocalTrack[]>([]);
    const screenTracksRef = useRef<LocalTrack[]>([]);
    const [isScreenShareStarting, setIsScreenShareStarting] = useState(false);
    const [screenShareError, setScreenShareError] = useState("");
    const [isScreenAudioPublished, setIsScreenAudioPublished] = useState(false);
    const isScreenShareEnabled = screenTracks.length > 0;

    const stopScreenShare = useCallback(async () => {
        const tracksToStop = [...screenTracksRef.current];
        screenTracksRef.current = [];
        setScreenTracks([]);
        setIsScreenAudioPublished(false);
        setScreenShareError("");

        await Promise.allSettled(
            tracksToStop.map((track) => localParticipant.unpublishTrack(track, true))
        );
        tracksToStop.forEach((track) => track.stop());
    }, [localParticipant]);

    const startScreenShare = useCallback(async () => {
        setIsScreenShareStarting(true);
        setScreenShareError("");

        try {
            const tracks = await createLocalScreenTracks({
                audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false,
                },
                // Prefer a browser tab because it is the most reliable way to
                // receive an audio track across desktop browsers.
                video: { displaySurface: "browser" },
                systemAudio: "include",
                selfBrowserSurface: "include",
                surfaceSwitching: "include",
                suppressLocalAudioPlayback: false,
                contentHint: "motion",
            });

            const screenAudioTrack = tracks.find(
                (track) => track.source === Track.Source.ScreenShareAudio
            );
            if (!screenAudioTrack) {
                tracks.forEach((track) => track.stop());
                throw new Error(
                    'Screen audio nahi mila. Chrome Tab select karke "Share tab audio" ON karein. Window/Entire Screen tabhi use karein jab browser audio option dikhaye.'
                );
            }

            const streamName = `screen-${localParticipant.identity}`;
            const publishResults = await Promise.allSettled(
                tracks.map((track) => localParticipant.publishTrack(track, {
                        source: track.source,
                        stream: streamName,
                    }))
            );
            const failedPublish = publishResults.find(
                (result) => result.status === "rejected"
            );
            if (failedPublish) {
                await Promise.allSettled(
                    tracks.map((track) => localParticipant.unpublishTrack(track, true))
                );
                tracks.forEach((track) => track.stop());
                throw new Error("Screen video/audio LiveKit par publish nahi ho paya. Dobara try karein.");
            }

            tracks.forEach((track) => {
                track.mediaStreamTrack.onended = () => {
                    void stopScreenShare();
                };
            });

            screenTracksRef.current = tracks;
            setScreenTracks(tracks);
            setIsScreenAudioPublished(true);
        } catch (error: unknown) {
            setScreenShareError(getErrorMessage(error, "Screen share start nahi ho paya."));
        } finally {
            setIsScreenShareStarting(false);
        }
    }, [localParticipant, stopScreenShare]);

    const handleScreenShareToggle = useCallback(() => {
        if (isScreenShareEnabled) {
            void stopScreenShare();
        } else {
            void startScreenShare();
        }
    }, [isScreenShareEnabled, startScreenShare, stopScreenShare]);

    useEffect(() => {
        return () => {
            screenTracksRef.current.forEach((track) => {
                localParticipant.unpublishTrack(track, true).catch(() => {});
                track.stop();
            });
            screenTracksRef.current = [];
        };
    }, [localParticipant]);

    const visible = stageTracks(allTracks).filter((track) => !view.hidden.includes(stageTrackId(track)));
    const featured = visible.find((track) => stageTrackId(track) === focus);
    const others = visible.filter((track) => track !== featured);
    const showMediaTools = isMicrophoneEnabled || isScreenShareEnabled;
    const stageElement = useRef<HTMLDivElement>(null);
    const fullscreenButton = useRef<HTMLButtonElement>(null);
    const [isExpanded, setIsExpanded] = useState(false);
    const [fillScreen, setFillScreen] = useState(false);

    const collapseStage = useCallback(() => {
        setIsExpanded(false);
        setFillScreen(false);
        if (document.fullscreenElement === stageElement.current) {
            void document.exitFullscreen().catch(() => {});
        }
        fullscreenButton.current?.focus({ preventScroll: true });
    }, []);

    useEffect(() => {
        if (!isExpanded) return;
        const stage = stageElement.current;
        const { style } = document.documentElement;
        const previousOverflow = style.overflow;
        style.overflow = "hidden";
        fullscreenButton.current?.focus({ preventScroll: true });

        // Native exit is also triggered by browser gestures and system controls.
        const onFullscreenChange = () => {
            if (!document.fullscreenElement) collapseStage();
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                collapseStage();
            }
            if (event.key !== "Tab" || !stage) return;
            const buttons = [...stage.querySelectorAll<HTMLButtonElement>("button:not([disabled])")]
                .filter((button) => button.getClientRects().length > 0);
            const first = buttons[0];
            const last = buttons.at(-1);
            if (first && last && (!stage.contains(document.activeElement) ||
                document.activeElement === (event.shiftKey ? first : last))) {
                event.preventDefault();
                (event.shiftKey ? last : first).focus();
            }
        };
        document.addEventListener("fullscreenchange", onFullscreenChange);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            style.overflow = previousOverflow;
            document.removeEventListener("fullscreenchange", onFullscreenChange);
            document.removeEventListener("keydown", onKeyDown);
            if (document.fullscreenElement === stage) void document.exitFullscreen().catch(() => {});
        };
    }, [collapseStage, isExpanded]);

    const expandStage = () => {
        const stage = stageElement.current;
        if (!stage) return;
        // Keep the fixed viewport layout when the browser cannot fullscreen an element.
        setIsExpanded(true);
        if (document.fullscreenEnabled && stage.requestFullscreen) {
            void stage.requestFullscreen().catch(() => {});
        }
    };

    const tile = (track: TrackReferenceOrPlaceholder) => (
        <div key={stageTrackId(track)} className="live-stage-tile relative min-h-0 min-w-0 overflow-hidden rounded-xl border border-white/10 bg-[#161621]">
            <ParticipantTile trackRef={track} className="!m-0 h-full w-full" />
        </div>
    );

    return (
        <section aria-label="Podcast stage" className="flex min-w-0 flex-col gap-3">
            <div
                ref={stageElement}
                role={isExpanded ? "dialog" : undefined}
                aria-modal={isExpanded || undefined}
                aria-label={isExpanded ? "Fullscreen podcast stage" : undefined}
                data-theme-surface="dark"
                data-expanded={isExpanded}
                data-fill={fillScreen}
                className="live-stage-frame relative rounded-2xl border border-white/10 bg-[#0b0b11] p-2 sm:p-3"
            >
                {featured ? (
                    <div className="live-featured-stage" style={{ "--featured-width": `${view.size}%` } as React.CSSProperties}>
                        {tile(featured)}
                        {!view.solo && others.length > 0 && <div className="live-stage-strip">{others.map(tile)}</div>}
                    </div>
                ) : visible.length > 0 ? (
                    <div className={`live-stage-grid ${visible.length === 1 ? "live-stage-grid-single" : ""}`} data-two-tiles={visible.length === 2}>{visible.map(tile)}</div>
                ) : (
                    <div className="grid min-h-44 place-content-center gap-3 text-center text-sm text-zinc-400">
                        <VideoIcon aria-hidden="true" className="mx-auto size-7" />
                        Waiting for a visible stream
                    </div>
                )}
                <div className="live-stage-actions">
                    {isExpanded && visible.length > 0 && (
                        <button type="button" aria-pressed={fillScreen} onClick={() => setFillScreen((fill) => !fill)} className="min-h-11 rounded-full border border-white/20 bg-black/80 px-3 text-sm font-semibold text-white hover:bg-zinc-800">
                            {fillScreen ? "Fit video" : "Fill screen"}
                        </button>
                    )}
                    <button
                        ref={fullscreenButton}
                        type="button"
                        aria-label={isExpanded ? "Exit fullscreen" : "Enter fullscreen"}
                        title={isExpanded ? "Exit fullscreen" : "Enter fullscreen"}
                        className="grid size-11 shrink-0 place-items-center rounded-full border border-white/20 bg-black/80 text-white hover:bg-zinc-800"
                        onClick={isExpanded ? collapseStage : expandStage}
                    >
                        {isExpanded ? <Minimize aria-hidden="true" className="size-5" /> : <Maximize aria-hidden="true" className="size-5" />}
                    </button>
                </div>
                {!isBroadcaster && (
                    <StartAudio label="Enable podcast audio" className="live-stage-audio absolute left-3 top-3 z-10 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold" />
                )}
            </div>
            {isBroadcaster && (
                <div className="rounded-xl border border-white/10 bg-zinc-900 p-2">
                    {!isMicrophoneEnabled && <p className="px-2 pb-2 text-sm text-zinc-300">Turn on your microphone to unlock stage tools.</p>}
                    <div className="flex flex-wrap items-center gap-2">
                        <ControlBar controls={{ camera: isMicrophoneEnabled, microphone: true, screenShare: false, leave: false, chat: false }} />
                        {showMediaTools && <button type="button" onClick={handleScreenShareToggle} disabled={isScreenShareStarting} className="lk-button">
                            {isScreenShareStarting ? "Starting…" : isScreenShareEnabled ? "Stop screen share" : "Share screen"}
                        </button>}
                        {isScreenAudioPublished && <span className="px-2 text-xs text-emerald-300">Screen audio live</span>}
                    </div>
                    {screenShareError && <p role="alert" className="px-2 pt-2 text-sm text-amber-200">{screenShareError}</p>}
                </div>
            )}
            <RoomAudioRenderer />
        </section>
    );
}

// ─────────────────────────────────────────────────────────────
// CustomChat
// ─────────────────────────────────────────────────────────────
function CustomChat({ socket, sessionId }: { socket: Socket | null; sessionId: string }) {
    const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    const [connected, setConnected] = useState(false);
    const canSend = typeof window !== "undefined" && Boolean(localStorage.getItem("accessToken"));

    useEffect(() => {
        if (!socket) return;
        const onConnect = () => {
            setConnected(true);
            socket.emit("join_chat_room", sessionId, { history: true });
        };
        const onDisconnect = () => setConnected(false);
        const onError = (data: { message: string }) => setError(data.message);
        const onMessage = (data: ChatMessage) => {
            if (data.sessionId && data.sessionId !== sessionId) return;
            setChatMessages((previous) => data.id && previous.some((item) => item.id === data.id) ? previous : [...previous, data].slice(-200));
        };
        const onHistory = (data: { sessionId: string; messages: ChatMessage[] }) => {
            if (data.sessionId !== sessionId) return;
            setChatMessages((previous) => {
                const known = new Set(data.messages.map((item) => item.id));
                return [...data.messages, ...previous.filter((item) => !known.has(item.id))]
                    .sort((first, second) => (first.created_at || "").localeCompare(second.created_at || ""))
                    .slice(-200);
            });
        };
        socket.on("connect", onConnect);
        socket.on("disconnect", onDisconnect);
        socket.on("chat_error", onError);
        socket.on("receive_chat_message", onMessage);
        socket.on("live_chat_history", onHistory);
        if (socket.connected) onConnect();
        return () => {
            socket.off("connect", onConnect);
            socket.off("disconnect", onDisconnect);
            socket.off("chat_error", onError);
            socket.off("receive_chat_message", onMessage);
            socket.off("live_chat_history", onHistory);
        };
    }, [socket, sessionId]);

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div role="log" aria-label="Chat messages" className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain p-3">
                <div className="space-y-2">
                    {chatMessages.length === 0 && <p className="p-3 text-sm text-zinc-400">{connected ? "No messages yet." : "Connecting to live chat…"}</p>}
                    {chatMessages.map((item, index) => (
                        <p key={item.id || index} className="break-words rounded-xl bg-white/[.045] px-3 py-2 text-sm leading-5 text-zinc-200">
                            <span className="mr-2 font-semibold text-indigo-300">{item.senderHandle}</span>{item.message}
                        </p>
                    ))}
                </div>
            </div>
            {error && <p role="alert" className="px-3 pb-2 text-xs text-amber-300">{error}</p>}
            {canSend ? (
                <form className="flex shrink-0 gap-2 border-t border-white/10 p-3" onSubmit={(event) => {
                    event.preventDefault();
                    if (!connected || !message.trim()) return;
                    setError("");
                    socket?.emit("send_chat_message", { sessionId, message: message.trim() });
                    setMessage("");
                }}>
                    <input aria-label="Chat message" maxLength={500} placeholder={connected ? "Send a message" : "Connecting to chat…"} value={message} onChange={(event) => setMessage(event.target.value)} className="min-h-11 min-w-0 flex-1 rounded-lg border border-white/15 bg-zinc-900 px-3 text-base" />
                    <button type="submit" disabled={!connected || !message.trim()} className="min-h-11 rounded-lg bg-indigo-600 px-3 text-sm font-semibold disabled:opacity-50">Send</button>
                </form>
            ) : (
                <Link href={`/login?next=${encodeURIComponent(`/live/${sessionId}`)}`} className="border-t border-white/10 p-3 text-center text-sm font-semibold text-indigo-300">Sign in to chat</Link>
            )}
        </div>
    );
}

// ─────────────────────────────────────────────────────────────
// GuestSocketListener — listens for host commands on guest side
// ─────────────────────────────────────────────────────────────
function GuestSocketListener({ socket }: { socket: Socket | null }) {
    const { localParticipant } = useLocalParticipant();

    useEffect(() => {
        if (!socket) return;
        const handleRemoved = () => {
            alert("The host dropped your stage connection.");
            window.location.reload();
        };
        const handleMuted = () => {
            if (localParticipant) {
                localParticipant.setMicrophoneEnabled(false);
                alert("🔇 The host has muted your microphone.");
            }
        };
        const handleCameraDisabled = () => {
            if (localParticipant) {
                localParticipant.setCameraEnabled(false);
                alert("📷 The host has turned off your camera.");
            }
        };
        socket.on("guest_removed", handleRemoved);
        socket.on("guest_muted", handleMuted);
        socket.on("guest_camera_disabled", handleCameraDisabled);
        return () => {
            socket.off("guest_removed", handleRemoved);
            socket.off("guest_muted", handleMuted);
            socket.off("guest_camera_disabled", handleCameraDisabled);
        };
    }, [socket, localParticipant]);

    return null;
}


// ─────────────────────────────────────────────────────────────
// GuestManager — host control panel for on-stage guests
// ─────────────────────────────────────────────────────────────
function GuestManager({ sessionId, isHost, socket }: { sessionId: string; isHost: boolean; socket: Socket | null }) {
    const [guests, setGuests] = useState<StageGuest[]>([]);
    const [busy, setBusy] = useState<Record<string, string>>({}); // guestId -> action
    const [toast, setToast] = useState<string>("");
    const participants = useParticipants();

    // Map handle → LiveKit participant
    const participantMap = useMemo(() => {
        const map = new Map<string, Participant>();
        participants.forEach((p) => map.set(p.identity, p));
        return map;
    }, [participants]);

    const showToast = (msg: string) => {
        setToast(msg);
        setTimeout(() => setToast(""), 2500);
    };

    const fetchGuests = useCallback(async () => {
        try {
            const lsToken = localStorage.getItem("accessToken");
            if (!lsToken) return;
            const res = await axios.get(buildApiUrl(`/api/stage/${sessionId}/guests`), {
                headers: { Authorization: `Bearer ${lsToken}` },
            });
            if (Array.isArray(res.data)) {
                setGuests(res.data);
            }
        } catch {
            // Ignore polling errors
        }
    }, [sessionId]);

    useEffect(() => {
        if (!isHost) return;
        fetchGuests();
        const interval = setInterval(fetchGuests, 4000);
        return () => clearInterval(interval);
    }, [fetchGuests, isHost]);

    // Listen for guest join/leave to refresh list
    useEffect(() => {
        if (!socket || !isHost) return;
        const handler = () => fetchGuests();
        socket.on("invite_accepted", handler);
        return () => { socket.off("invite_accepted", handler); };
    }, [fetchGuests, isHost, socket]);

    const muteMic = async (g: StageGuest) => {
        setBusy(p => ({ ...p, [g.invitee_id]: "mic" }));
        try {
            const token = localStorage.getItem("accessToken");
            await axios.post(buildApiUrl(`/api/stage/guest/${sessionId}/${g.invitee_id}/mute`), {}, {
                headers: { Authorization: `Bearer ${token}` },
            });
            socket?.emit("mute_guest", { sessionId, guestId: g.invitee_id });
            showToast(`🔇 Muted @${g.invitee?.unique_handle?.replace("@","")}`);
        } catch { showToast("Failed to mute"); }
        finally { setBusy(p => { const n = {...p}; delete n[g.invitee_id]; return n; }); }
    };

    const disableCamera = async (g: StageGuest) => {
        setBusy(p => ({ ...p, [g.invitee_id]: "cam" }));
        try {
            const token = localStorage.getItem("accessToken");
            await axios.post(buildApiUrl(`/api/stage/guest/${sessionId}/${g.invitee_id}/disable-camera`), {}, {
                headers: { Authorization: `Bearer ${token}` },
            });
            socket?.emit("disable_camera_guest", { sessionId, guestId: g.invitee_id });
            showToast(`📷 Camera off for @${g.invitee?.unique_handle?.replace("@","")}`);
        } catch { showToast("Failed to disable camera"); }
        finally { setBusy(p => { const n = {...p}; delete n[g.invitee_id]; return n; }); }
    };

    const removeGuest = async (g: StageGuest) => {
        setBusy(p => ({ ...p, [g.invitee_id]: "remove" }));
        try {
            const token = localStorage.getItem("accessToken");
            await axios.delete(buildApiUrl(`/api/stage/guest/${sessionId}/${g.invitee_id}`), {
                headers: { Authorization: `Bearer ${token}` },
            });
            socket?.emit("remove_guest", { sessionId, guestId: g.invitee_id });
            showToast(`❌ Removed @${g.invitee?.unique_handle?.replace("@","")}`);
            fetchGuests();
        } catch { showToast("Failed to remove"); }
        finally { setBusy(p => { const n = {...p}; delete n[g.invitee_id]; return n; }); }
    };

    if (!isHost) return null;

    return (
        <div className="border-b border-zinc-800/60">
            {/* Toast */}
            {toast && (
                <div className="mx-3 mt-3 px-3 py-2 bg-zinc-800 border border-white/10 rounded-lg text-xs text-zinc-200 text-center">
                    {toast}
                </div>
            )}

            <div className="px-4 pt-3 pb-1">
                <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-bold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                        On Stage ({guests.length})
                    </h4>
                </div>

                {guests.length === 0 ? (
                    <p className="text-xs text-zinc-600 italic pb-3">No guests on stage. Invite someone above.</p>
                ) : (
                    <div className="space-y-2 pb-3">
                        {guests.map((g) => {
                            const handle = (g.invitee?.unique_handle ?? "").replace("@", "");
                            const participant = participantMap.get(g.invitee?.unique_handle ?? "");
                            const micOn  = participant?.isMicrophoneEnabled ?? false;
                            const camOn  = participant?.isCameraEnabled ?? false;
                            const online = !!participant;
                            const action = busy[g.invitee_id];

                            return (
                                <div
                                    key={g.id}
                                    className="rounded-xl border border-white/[0.07] bg-zinc-900/80 overflow-hidden"
                                >
                                    {/* Guest header row */}
                                    <div className="flex items-center gap-2.5 px-3 py-2.5">
                                        {/* Avatar */}
                                        <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shrink-0 text-xs font-bold text-white">
                                            {handle.charAt(0).toUpperCase()}
                                        </div>

                                        {/* Name + status */}
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-sm font-semibold text-white truncate">@{handle}</span>
                                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                                    online ? "bg-green-500" : "bg-zinc-600"
                                                }`} />
                                            </div>
                                            <div className="flex gap-2 mt-0.5">
                                                <span className={`text-[10px] font-medium ${
                                                    micOn ? "text-green-400" : "text-red-400"
                                                }`}>
                                                    {micOn ? "🎤 Mic on" : "🔇 Mic off"}
                                                </span>
                                                <span className={`text-[10px] font-medium ${
                                                    camOn ? "text-green-400" : "text-zinc-500"
                                                }`}>
                                                    {camOn ? "📷 Cam on" : "📷 Cam off"}
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Control buttons */}
                                    <div className="grid grid-cols-3 border-t border-white/[0.05]">
                                        {/* Mute Mic */}
                                        <button
                                            onClick={() => muteMic(g)}
                                            disabled={!!action || !micOn}
                                            className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold transition-all border-r border-white/[0.05] ${
                                                !micOn
                                                    ? "text-zinc-600 cursor-not-allowed"
                                                    : "text-zinc-300 hover:bg-red-500/15 hover:text-red-400 active:scale-95"
                                            }`}
                                        >
                                            {action === "mic" ? (
                                                <Loader2 className="w-4 h-4 animate-spin" />
                                            ) : micOn ? (
                                                <Mic className="w-4 h-4" />
                                            ) : (
                                                <MicOff className="w-4 h-4 text-red-400" />
                                            )}
                                            {micOn ? "Mute" : "Muted"}
                                        </button>

                                        {/* Disable Camera */}
                                        <button
                                            onClick={() => disableCamera(g)}
                                            disabled={!!action || !camOn}
                                            className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold transition-all border-r border-white/[0.05] ${
                                                !camOn
                                                    ? "text-zinc-600 cursor-not-allowed"
                                                    : "text-zinc-300 hover:bg-orange-500/15 hover:text-orange-400 active:scale-95"
                                            }`}
                                        >
                                            {action === "cam" ? (
                                                <Loader2 className="w-4 h-4 animate-spin" />
                                            ) : camOn ? (
                                                <VideoIcon className="w-4 h-4" />
                                            ) : (
                                                <VideoOff className="w-4 h-4 text-orange-400" />
                                            )}
                                            {camOn ? "Cam Off" : "Off"}
                                        </button>

                                        {/* Remove */}
                                        <button
                                            onClick={() => removeGuest(g)}
                                            disabled={!!action}
                                            className="flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold text-zinc-300 hover:bg-red-600/20 hover:text-red-400 transition-all active:scale-95 disabled:opacity-40"
                                        >
                                            {action === "remove" ? (
                                                <Loader2 className="w-4 h-4 animate-spin" />
                                            ) : (
                                                <UserX className="w-4 h-4" />
                                            )}
                                            Remove
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}


// ─────────────────────────────────────────────────────────────
// HostPanel — tabbed panel: Controls | Chat
// ─────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────
// StreamsPanel — lists active/hidden streams & handles pin/hide
// ─────────────────────────────────────────────────────────────
function StreamsPanel({
    allTracks,
    hiddenTracks,
    setHiddenTracks,
    focusedTrackId,
    setFocusedTrackId
}: {
    allTracks: TrackReferenceOrPlaceholder[];
    hiddenTracks: string[];
    setHiddenTracks: React.Dispatch<React.SetStateAction<string[]>>;
    focusedTrackId: string | null;
    setFocusedTrackId: React.Dispatch<React.SetStateAction<string | null | undefined>>;
}) {
    const hiddenList = allTracks.filter((track) => hiddenTracks.includes(stageTrackId(track)));
    const visibleList = allTracks.filter((track) => !hiddenTracks.includes(stageTrackId(track)));

    const toggleHide = (trackId: string) => {
        if (hiddenTracks.includes(trackId)) {
            setHiddenTracks(prev => prev.filter(id => id !== trackId));
        } else {
            setHiddenTracks(prev => [...prev, trackId]);
        }
    };

    const toggleFocus = (trackId: string) => {
        if (focusedTrackId === trackId) {
            setFocusedTrackId(null);
        } else {
            setFocusedTrackId(trackId);
        }
    };

    return (
        <div className="flex-1 flex flex-col h-full bg-zinc-950 p-4 overflow-y-auto space-y-6">
            <div>
                <h4 className="text-xs font-bold text-zinc-500 uppercase tracking-wider mb-3">
                    Active Streams ({visibleList.length})
                </h4>
                {visibleList.length === 0 ? (
                    <p className="text-xs text-zinc-600 italic">No active streams on stage.</p>
                ) : (
                    <div className="space-y-2">
                        {visibleList.map(t => {
                            const trackId = `${t.participant.identity}-${t.source}`;
                            const isFocused = focusedTrackId === trackId;
                            const handle = t.participant.identity.replace("@", "");
                            const isScreen = t.source === Track.Source.ScreenShare;

                            return (
                                <div key={trackId} className="flex items-center justify-between p-2.5 bg-zinc-900 border border-white/[0.05] rounded-xl">
                                    <div className="flex items-center gap-2 min-w-0">
                                        {isScreen ? (
                                            <Share2 className="w-4 h-4 text-indigo-400 shrink-0" />
                                        ) : (
                                            <VideoIcon className="w-4 h-4 text-emerald-400 shrink-0" />
                                        )}
                                        <span className="text-sm font-semibold text-zinc-200 truncate">
                                            {isScreen ? `@${handle}'s Screen` : `@${handle}`}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                        <button
                                            onClick={() => toggleFocus(trackId)}
                                            aria-label={isFocused ? "Remove featured stream" : "Feature stream"}
                                            title={isFocused ? "Remove featured stream" : "Feature stream"}
                                            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                                isFocused 
                                                    ? "bg-indigo-600/20 text-indigo-400 border border-indigo-500/30"
                                                    : "text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                                            }`}
                                        >
                                            <Maximize className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                            onClick={() => toggleHide(trackId)}
                                            aria-label="Hide video for everyone"
                                            title="Hide video for everyone"
                                            className="p-1.5 rounded-lg text-zinc-500 hover:bg-red-500/15 hover:text-red-400 transition-colors cursor-pointer"
                                        >
                                            <Eye className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {hiddenList.length > 0 && (
                <div>
                    <h4 className="text-xs font-bold text-zinc-500 uppercase tracking-wider mb-3">
                        Hidden Streams ({hiddenList.length})
                    </h4>
                    <div className="space-y-2">
                        {hiddenList.map(t => {
                            const trackId = `${t.participant.identity}-${t.source}`;
                            const handle = t.participant.identity.replace("@", "");
                            const isScreen = t.source === Track.Source.ScreenShare;

                            return (
                                <div key={trackId} className="flex items-center justify-between p-2.5 bg-zinc-900/40 border border-white/[0.03] rounded-xl opacity-60">
                                    <div className="flex items-center gap-2 min-w-0">
                                        {isScreen ? (
                                            <Share2 className="w-4 h-4 text-zinc-500 shrink-0" />
                                        ) : (
                                            <VideoIcon className="w-4 h-4 text-zinc-500 shrink-0" />
                                        )}
                                        <span className="text-sm font-semibold text-zinc-400 truncate">
                                            {isScreen ? `@${handle}'s Screen` : `@${handle}`}
                                        </span>
                                    </div>
                                    <button
                                        onClick={() => toggleHide(trackId)}
                                        title="Show Stream"
                                        className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white transition-colors cursor-pointer"
                                    >
                                        <EyeOff className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}

// ─────────────────────────────────────────────────────────────
// ListenerPanel — tabbed panel for normal viewers: Chat | Streams
// ─────────────────────────────────────────────────────────────
function HostPanel({
    sessionId,
    socket,
    inviteHandle,
    setInviteHandle,
    handleSendInvite,
    allTracks,
    hiddenTracks,
    setHiddenTracks,
    focusedTrackId,
    setFocusedTrackId
}: {
    sessionId: string;
    socket: Socket | null;
    inviteHandle: string;
    setInviteHandle: (v: string) => void;
    handleSendInvite: () => void;
    allTracks: TrackReferenceOrPlaceholder[];
    hiddenTracks: string[];
    setHiddenTracks: React.Dispatch<React.SetStateAction<string[]>>;
    focusedTrackId: string | null;
    setFocusedTrackId: React.Dispatch<React.SetStateAction<string | null | undefined>>;
}) {
    const [tab, setTab] = useState<"controls" | "streams">("controls");
    const [inviteStatus, setInviteStatus] = useState<{ ok: boolean; msg: string } | null>(null);

    // Show invite status from socket
    useEffect(() => {
        if (!socket) return;
        const handler = (data: InviteStatusMessage) => {
            setInviteStatus({ ok: data.success, msg: data.message });
            setTimeout(() => setInviteStatus(null), 3000);
            if (data.success) setInviteHandle("");
        };
        socket.on("invite_status", handler);
        return () => { socket.off("invite_status", handler); };
    }, [setInviteHandle, socket]);

    const sendInvite = () => {
        if (!inviteHandle.trim()) return;
        handleSendInvite();
    };

    return (
        <div className="flex flex-col h-full">
            {/* Tab bar */}
            <div className="flex border-b border-white/[0.07] shrink-0">
                {(["controls", "streams"] as const).map(t => (
                    <button
                        key={t}
                        onClick={() => setTab(t)}
                        className={`flex-1 py-3 text-xs font-bold uppercase tracking-wider transition-colors relative cursor-pointer ${
                            tab === t ? "text-white" : "text-zinc-500 hover:text-zinc-300"
                        }`}
                    >
                        {t === "controls" ? "Guests" : "Streams"}
                        {tab === t && (
                            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-500 rounded-t-full" />
                        )}
                    </button>
                ))}
            </div>

            {tab === "controls" ? (
                <div className="flex-1 overflow-y-auto">
                    {/* Invite section */}
                    <div className="p-4 border-b border-zinc-800/60">
                        <p className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-3">Invite to Stage</p>

                        {inviteStatus && (
                            <div className={`text-xs px-3 py-2 rounded-lg mb-2 ${
                                inviteStatus.ok
                                    ? "bg-green-500/10 border border-green-500/20 text-green-400"
                                    : "bg-red-500/10 border border-red-500/20 text-red-400"
                            }`}>
                                {inviteStatus.msg}
                            </div>
                        )}

                        <div className="flex gap-2">
                            <input
                                type="text"
                                value={inviteHandle}
                                onChange={(e) => setInviteHandle(e.target.value)}
                                onKeyDown={(e) => { if (e.key === "Enter") sendInvite(); }}
                                placeholder="Enter @username or User ID"
                                aria-label="Guest username or user ID"
                                className="min-w-0 flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500 transition-colors"
                            />
                            <button
                                onClick={sendInvite}
                                disabled={!inviteHandle.trim()}
                                className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold text-sm px-4 rounded-lg transition-colors cursor-pointer"
                            >
                                Invite
                            </button>
                        </div>
                        <p className="text-[11px] text-zinc-600 mt-2">
                            User must be online and watching to receive invite.
                        </p>
                    </div>

                    {/* Guest controls */}
                    <GuestManager sessionId={sessionId} isHost={true} socket={socket} />
                </div>
            ) : (
                <div className="flex-1 overflow-hidden flex flex-col min-h-0">
                    <StreamsPanel
                        allTracks={allTracks}
                        hiddenTracks={hiddenTracks}
                        setHiddenTracks={setHiddenTracks}
                        focusedTrackId={focusedTrackId}
                        setFocusedTrackId={setFocusedTrackId}
                    />
                </div>
            )}
        </div>
    );
}

// ─────────────────────────────────────────────────────────────
// LiveRoomContent wrapper — runs inside LiveKitRoom
// ─────────────────────────────────────────────────────────────
function LiveRoomContent({
    id,
    roomName,
    isHost,
    onStage,
    socket,
    inviteHandle,
    setInviteHandle,
    handleSendInvite,
    freeAccessEndsAt,
    onTrialExpired,
    chatEnabled,
}: {
    id: string;
    roomName: string;
    isHost: boolean;
    onStage: boolean;
    socket: Socket | null;
    inviteHandle: string;
    setInviteHandle: React.Dispatch<React.SetStateAction<string>>;
    handleSendInvite: () => void;
    freeAccessEndsAt?: string | null;
    onTrialExpired?: () => void;
    chatEnabled: boolean;
}) {
    const { localParticipant, isMicrophoneEnabled } = useLocalParticipant();
    const participants = useParticipants();
    const host = participants.find((participant) => stageMetadata(participant.metadata).role === "host");
    const { metadata } = useParticipantInfo({ participant: host || localParticipant });
    const meta = stageMetadata(metadata);
    const view = (meta.role === "host" && meta.stage) || defaultStage;
    const [stagePending, setStagePending] = useState(false);
    const [stageError, setStageError] = useState("");
    const stageWriting = useRef(false);

    const allTracks = useTracks(
        [
            { source: Track.Source.Camera, withPlaceholder: true },
            { source: Track.Source.ScreenShare, withPlaceholder: false },
        ],
        { onlySubscribed: false }
    );
    const activeTracks = stageTracks(allTracks);
    const available = activeTracks.filter((track) => !view.hidden.includes(stageTrackId(track)));
    const automatic = available.find((track) => track.source === Track.Source.ScreenShare);
    const focus = view.focus === undefined
        ? automatic ? stageTrackId(automatic) : null
        : available.some((track) => stageTrackId(track) === view.focus) ? view.focus : null;

    const updateStage = async (next: StageView) => {
        if (!isHost || !isMicrophoneEnabled || stageWriting.current) return;
        stageWriting.current = true;
        setStagePending(true);
        setStageError("");
        try {
            await localParticipant.setMetadata(JSON.stringify({ ...stageMetadata(localParticipant.metadata), stage: next }));
        } catch {
            setStageError("Stage layout could not be updated. Try again.");
        } finally {
            stageWriting.current = false;
            setStagePending(false);
        }
    };
    const setHiddenTracks: React.Dispatch<React.SetStateAction<string[]>> = (update) => {
        const hidden = typeof update === "function" ? update(view.hidden) : update;
        void updateStage({ ...view, hidden, focus: view.focus && hidden.includes(view.focus) ? null : view.focus, solo: false });
    };
    const setFocusedTrackId: React.Dispatch<React.SetStateAction<string | null | undefined>> = (update) => {
        void updateStage({ ...view, focus: typeof update === "function" ? update(view.focus) : update, solo: false });
    };

    return (
        <div className="flex min-h-dvh w-full flex-col bg-[#0e0e14] text-white">
            {!isHost && onStage && <GuestSocketListener socket={socket} />}
            <RoomHeader roomName={roomName} isHost={isHost} id={id} freeAccessEndsAt={freeAccessEndsAt} onTrialExpired={onTrialExpired} />
            <div className="mx-auto grid w-full max-w-[1800px] flex-1 content-start gap-3 px-3 py-3 sm:gap-4 sm:p-4 md:grid-cols-[minmax(0,1fr)_minmax(16rem,30%)]">
                <main className="min-w-0 space-y-3">
                    <StageLayout isBroadcaster={isHost || onStage} allTracks={allTracks} view={view} focus={focus} />
                    {chatEnabled && <a href="#live-chat-panel" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/10 bg-zinc-900 px-3 text-sm font-semibold text-indigo-200 md:hidden">
                        <MessageSquare aria-hidden="true" className="size-4" /> Jump to chat
                    </a>}
                    {isHost && isMicrophoneEnabled && (
                        <details className="rounded-xl border border-white/10 bg-zinc-900/70">
                            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-semibold [&::-webkit-details-marker]:hidden">
                                <Settings2 aria-hidden="true" className="size-4 text-indigo-300" /> Host controls
                            </summary>
                            <fieldset disabled={stagePending} className="min-w-0 border-t border-white/10 p-3 disabled:opacity-70">
                                <legend className="sr-only">Stage layout and guest controls</legend>
                                <div className="mb-3 flex flex-wrap items-end gap-2">
                                    <label className="min-w-36 flex-1 text-xs text-zinc-400">
                                        Featured stream
                                        <select value={view.focus === undefined ? "automatic" : focus || ""} onChange={(event) => setFocusedTrackId(event.target.value === "automatic" ? undefined : event.target.value || null)} className="mt-1 block min-h-10 w-full rounded-lg border border-white/15 bg-zinc-950 px-2 text-sm text-white">
                                            <option value="">Equal tiles</option>
                                            <option value="automatic">Auto feature screen shares</option>
                                            {available.map((track) => <option key={stageTrackId(track)} value={stageTrackId(track)}>{track.participant.identity}{track.source === Track.Source.ScreenShare ? " · Screen" : ""}</option>)}
                                        </select>
                                    </label>
                                    {focus && <>
                                        <label className="text-xs text-zinc-400">
                                            Featured size
                                            <select value={view.size} disabled={view.solo} onChange={(event) => void updateStage({ ...view, size: Number(event.target.value) })} className="mt-1 block min-h-10 rounded-lg border border-white/15 bg-zinc-950 px-2 text-sm text-white">
                                                <option value={60}>60%</option><option value={70}>70%</option><option value={80}>80%</option>
                                            </select>
                                        </label>
                                        <button type="button" aria-pressed={view.solo} onClick={() => void updateStage({ ...view, solo: !view.solo })} className="min-h-10 rounded-lg border border-white/15 px-3 text-sm aria-pressed:bg-indigo-600">Solo view</button>
                                    </>}
                                </div>
                                <HostPanel sessionId={id} socket={socket} inviteHandle={inviteHandle} setInviteHandle={setInviteHandle} handleSendInvite={handleSendInvite} allTracks={activeTracks} hiddenTracks={view.hidden} setHiddenTracks={setHiddenTracks} focusedTrackId={focus} setFocusedTrackId={setFocusedTrackId} />
                            </fieldset>
                            {stageError && <p role="alert" className="px-3 pb-3 text-sm text-amber-200">{stageError}</p>}
                        </details>
                    )}
                </main>
                <aside id="live-chat-panel" tabIndex={-1} aria-label="Live chat" className="flex h-[min(34rem,62dvh)] min-h-64 min-w-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 scroll-mt-3 md:sticky md:top-3 md:h-[calc(100dvh-6rem)] md:max-h-[52rem]">
                    <div className="flex min-h-12 shrink-0 items-center gap-2 border-b border-white/10 px-4 font-semibold"><MessageSquare className="size-4 text-indigo-300" /> Live chat</div>
                    {chatEnabled ? <CustomChat key={id} socket={socket} sessionId={id} /> : <p className="p-4 text-sm text-zinc-400">The host turned off live chat for this podcast.</p>}
                </aside>
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────
// Main LiveRoom page
// ─────────────────────────────────────────────────────────────
export default function LiveRoom() {
    const params = useParams();
    const router = useRouter();
    const id = params.id as string;
    const { socket } = useSocket();

    const [token, setToken] = useState("");
    const [roomName, setRoomName] = useState("");
    const [chatEnabled, setChatEnabled] = useState(true);
    const [loading, setLoading] = useState(true);
    const [isHost, setIsHost] = useState(false);
    const [onStage, setOnStage] = useState(false);
    const [preJoinComplete, setPreJoinComplete] = useState(false);
    const [preJoinChoices, setPreJoinChoices] = useState<LocalUserChoices | null>(null);
    const [liveKitServerUrl, setLiveKitServerUrl] = useState("");
    const [connectError, setConnectError] = useState<string | null>(null);

    // Free trial & subscription state
    const [freeAccessEndsAt, setFreeAccessEndsAt] = useState<string | null>(null);
    const [trialExpired, setTrialExpired] = useState(false);

    // Stage invite state
    const [inviteHandle, setInviteHandle] = useState("");
    const [receivedInvite, setReceivedInvite] = useState<StageInvite | null>(null);

    const initRoom = useCallback(async () => {
        setLoading(true);
        setConnectError(null);
        try {
            let wsUrl = await fetchLiveKitWsUrl();
            if (!wsUrl) {
                wsUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL || "wss://podlike-r0rwil4t.livekit.cloud";
            }
            setLiveKitServerUrl(wsUrl);

            const lsToken = localStorage.getItem("accessToken");
            let tokenLoaded = false;

            if (lsToken) {
                try {
                    // Logged-in user: get proper token (host or viewer)
                    const privateInvite = new URLSearchParams(window.location.search).get("invite");
                    const tokenAttempt = await axios.get(buildApiUrl(`/api/live/${id}/token${privateInvite ? `?invite=${encodeURIComponent(privateInvite)}` : ""}`), {
                        headers: { Authorization: `Bearer ${lsToken}` },
                    });
                    setToken(tokenAttempt.data.token);
                    setRoomName(tokenAttempt.data.title || "Live podcast");
                    setChatEnabled(tokenAttempt.data.chatEnabled !== false);
                    const isUserHost = !!tokenAttempt.data.isHost;
                    const isUserStage = !!tokenAttempt.data.isStage;
                    setIsHost(isUserHost);
                    setOnStage(isUserStage);
                    if (tokenAttempt.data.freeAccessEndsAt) {
                        setFreeAccessEndsAt(tokenAttempt.data.freeAccessEndsAt);
                    }
                    setPreJoinComplete(!isUserHost && !isUserStage); // viewers skip prejoin
                    tokenLoaded = true;
                } catch (userTokenErr: unknown) {
                    if (axios.isAxiosError(userTokenErr) && (userTokenErr.response?.status === 402 || userTokenErr.response?.data?.code === 'payment_required')) {
                        setTrialExpired(true);
                        setLoading(false);
                        return;
                    }
                    console.warn("[Live] Authenticated token attempt failed, attempting guest fallback:", axios.isAxiosError(userTokenErr) ? userTokenErr.response?.data || userTokenErr.message : userTokenErr);
                }
            }

            if (!tokenLoaded) {
                // Anonymous or fallback guest viewer
                try {
                    const guestAttempt = await axios.get(buildApiUrl(`/api/live/${id}/guest-token`));
                    setToken(guestAttempt.data.token);
                    setRoomName(guestAttempt.data.title || "Live podcast");
                    setChatEnabled(guestAttempt.data.chatEnabled !== false);
                    setIsHost(false);
                    setOnStage(false);
                    setPreJoinComplete(true); // viewers skip prejoin
                    tokenLoaded = true;
                } catch (guestErr: unknown) {
                    if (axios.isAxiosError(guestErr) && (guestErr.response?.status === 402 || guestErr.response?.data?.code === 'payment_required')) {
                        setTrialExpired(true);
                        setLoading(false);
                        return;
                    }
                    if (axios.isAxiosError(guestErr) && guestErr.response?.status === 404) {
                        try {
                            const stats = await axios.get(buildApiUrl(`/api/live/${id}/stats`));
                            if (stats.data?.status === "ended") {
                                router.push(`/watch/${id}`);
                                return;
                            }
                        } catch { }
                    }
                    throw new Error(axios.isAxiosError(guestErr) ? guestErr.response?.data?.error || "Active live podcast not found." : "Active live podcast not found.");
                }
            }
        } catch (err: unknown) {
            console.error("[Live] Room init error:", err);
            setConnectError(getErrorMessage(err, "Failed to initialize live podcast room."));
        } finally {
            setLoading(false);
        }
    }, [id, router]);

    useEffect(() => {
        initRoom();
    }, [initRoom]);

    // Socket events
    useEffect(() => {
        if (!socket) return;
        const joinLiveRoom = () => {
            const userData = localStorage.getItem("user");
            if (userData) {
                try {
                    const user = JSON.parse(userData);
                    if (user?.id) socket.emit("register_user", user.id);
                } catch {}
            }
            socket.emit("join_chat_room", id);
        };
        socket.on("connect", joinLiveRoom);
        if (socket.connected) joinLiveRoom();

        const handleReceiveInvite = (data: StageInvite) => {
            if (data.sessionId === id) setReceivedInvite(data);
        };
        const handleInviteAccepted = () => {
            if (isHost) setInviteHandle(""); // clear input on accept
        };
        const handleInviteRejected = (data: { inviteeHandle: string }) => {
            console.log(`${data.inviteeHandle} declined invite`);
        };
        const handlePodcastEnded = () => {
            if (!isHost) {
                alert("The host has ended this podcast session.");
                router.push(`/watch/${id}`);
            }
        };

        socket.on("receive_invite", handleReceiveInvite);
        socket.on("invite_accepted", handleInviteAccepted);
        socket.on("invite_rejected", handleInviteRejected);
        socket.on("podcast_ended", handlePodcastEnded);

        return () => {
            socket.off("connect", joinLiveRoom);
            socket.emit("leave_chat_room", id);
            socket.off("receive_invite", handleReceiveInvite);
            socket.off("invite_accepted", handleInviteAccepted);
            socket.off("invite_rejected", handleInviteRejected);
            socket.off("podcast_ended", handlePodcastEnded);
        };
    }, [socket, id, isHost, router]);

    const handleSendInvite = () => {
        if (!inviteHandle || !socket) return;
        const userData = localStorage.getItem("user");
        const user = userData ? JSON.parse(userData) : null;
        socket.emit("send_invite", { sessionId: id, inviteeHandle: inviteHandle, hostId: user?.id });
    };

    const handleAcceptInvite = async () => {
        try {
            const lsToken = localStorage.getItem("accessToken");
            if (!lsToken) return;
            const res = await axios.get(buildApiUrl(`/api/live/${id}/upgrade`), {
                headers: { Authorization: `Bearer ${lsToken}` },
            });
            setToken(res.data.token);
            setOnStage(true);
            setPreJoinComplete(false);
            if (socket) {
                const userData = localStorage.getItem("user");
                const user = userData ? JSON.parse(userData) : null;
                socket.emit("accept_invite", {
                    sessionId: id,
                    hostId: receivedInvite?.host?.id,
                    inviteeHandle: user?.unique_handle,
                });
            }
            setReceivedInvite(null);
        } catch {
            alert("Failed to join the stage.");
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center text-white">
                <div className="w-16 h-16 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mb-4"></div>
                <p className="text-zinc-400">Connecting to PodLive Server...</p>
            </div>
        );
    }

    if (trialExpired) {
        return (
            <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center text-white px-6 text-center">
                <div className="bg-zinc-900 border border-amber-500/30 p-8 rounded-3xl max-w-md w-full shadow-2xl relative overflow-hidden">
                    <div className="w-16 h-16 bg-amber-500/20 text-amber-400 rounded-2xl flex items-center justify-center mx-auto mb-5 shadow-lg border border-amber-500/30">
                        <Clock className="w-8 h-8" />
                    </div>
                    <h2 className="text-2xl font-black text-white mb-2">1-Hour Free Trial Ended</h2>
                    <p className="text-zinc-400 text-sm leading-relaxed mb-6">
                        Aapka 1 ghante ka free live streaming trial complete ho gaya hai. Live stream continue karne ke liye PodLive Plus ya Max plan subscribe karein.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-3">
                        <button
                            onClick={() => router.push("/dashboard")}
                            className="flex-1 px-4 py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold text-sm transition"
                        >
                            Dashboard
                        </button>
                        <button
                            onClick={() => router.push("/subscribe")}
                            className="flex-1 px-4 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold text-sm shadow-lg transition"
                        >
                            Subscribe Plan ✨
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    if (connectError) {
        return (
            <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center text-white px-6 text-center">
                <div className="bg-zinc-900 border border-red-500/30 p-8 rounded-2xl max-w-md w-full shadow-2xl">
                    <h1 className="text-2xl font-bold mb-3 text-red-400">Connection Error</h1>
                    <p className="text-zinc-400 text-sm mb-6">
                        {connectError}
                    </p>
                    <div className="flex gap-3 justify-center">
                        <button
                            onClick={() => router.push("/dashboard")}
                            className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sm font-medium transition"
                        >
                            Back to Dashboard
                        </button>
                        <button
                            onClick={initRoom}
                            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-sm font-bold text-white transition shadow-lg"
                        >
                            Retry Connection
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    if (!token || !liveKitServerUrl) {
        return (
            <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center text-white px-6 text-center">
                <h1 className="text-2xl font-bold mb-3">Could not connect to LiveKit</h1>
                <p className="text-zinc-400 max-w-xl mb-6">
                    The server could not provide a LiveKit configuration or stream token.
                </p>
                <button
                    onClick={initRoom}
                    className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 font-bold text-white transition"
                >
                    Retry Connection
                </button>
            </div>
        );
    }

    const isBroadcaster = isHost || onStage;
    const videoEnabled = preJoinChoices ? preJoinChoices.videoEnabled : isBroadcaster;
    const audioEnabled = preJoinChoices ? preJoinChoices.audioEnabled : isBroadcaster;

    if (isBroadcaster && !preJoinComplete) {
        return (
            <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center text-white" data-lk-theme="default">
                <h2 className="mb-2 px-4 text-center text-2xl font-bold">Camera &amp; microphone setup</h2>
                <p className="mb-5 px-4 text-center text-sm text-zinc-400">Enable your microphone to join the stage. Camera is optional.</p>
                <div className="bg-zinc-900 border border-white/10 rounded-2xl p-6 w-[500px] max-w-[92vw]">
                    <PreJoin
                        onSubmit={(choices) => {
                            setPreJoinChoices(choices);
                            setPreJoinComplete(true);
                        }}
                        onValidate={(choices) => choices.audioEnabled && Boolean(choices.audioDeviceId)}
                    />
                </div>
            </div>
        );
    }

    return (
        <>
            {/* Stage Invite Modal */}
            {receivedInvite && !onStage && (
                <div className="fixed inset-0 bg-black/80 z-[100] flex items-center justify-center p-4">
                    <div className="bg-zinc-900 border border-indigo-500/30 p-8 rounded-2xl max-w-sm text-center">
                        <div className="w-16 h-16 bg-indigo-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                            <Mic className="text-indigo-500 w-8 h-8" />
                        </div>
                        <h2 className="text-xl font-bold text-white mb-2">Stage Invite</h2>
                        <p className="text-zinc-400 mb-8">
                            The host has invited you to join the stage. You can turn on your mic and camera to speak.
                        </p>
                        <div className="flex gap-3">
                            <button
                                onClick={() => {
                                    if (socket) {
                                        const userData = localStorage.getItem("user");
                                        const user = userData ? JSON.parse(userData) : null;
                                        socket.emit("reject_invite", {
                                            sessionId: id,
                                            hostId: receivedInvite?.host?.id,
                                            inviteeHandle: user?.unique_handle,
                                        });
                                    }
                                    setReceivedInvite(null);
                                }}
                                className="flex-1 px-4 py-2 rounded-lg bg-zinc-800 text-white font-medium hover:bg-zinc-700 transition"
                            >
                                Decline
                            </button>
                            <button
                                onClick={handleAcceptInvite}
                                className="flex-1 px-4 py-2 rounded-lg bg-indigo-600 text-white font-bold hover:bg-indigo-500 transition"
                            >
                                Accept & Join
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* In-stream Trial Expiry Popup */}
            {trialExpired && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-md z-[120] flex items-center justify-center p-4">
                    <div className="bg-zinc-900 border border-amber-500/30 p-8 rounded-3xl max-w-md w-full text-center shadow-2xl">
                        <div className="w-16 h-16 bg-amber-500/20 text-amber-400 rounded-2xl flex items-center justify-center mx-auto mb-5 shadow-lg border border-amber-500/30">
                            <Clock className="w-8 h-8" />
                        </div>
                        <h2 className="text-2xl font-black text-white mb-2">1-Hour Free Trial Ended</h2>
                        <p className="text-zinc-400 text-sm leading-relaxed mb-6">
                            Aapka 1-hour free trial khatam ho chuka hai. Stream continue karne ke liye apna subscription plan select karein.
                        </p>
                        <div className="flex flex-col sm:flex-row gap-3">
                            <button
                                onClick={() => router.push("/dashboard")}
                                className="flex-1 px-4 py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold text-sm transition"
                            >
                                Dashboard
                            </button>
                            <button
                                onClick={() => router.push("/subscribe")}
                                className="flex-1 px-4 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold text-sm shadow-lg transition"
                            >
                                Subscribe Plan ✨
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <LiveKitRoom
                video={videoEnabled && preJoinChoices?.videoDeviceId ? { deviceId: preJoinChoices.videoDeviceId } : videoEnabled}
                audio={audioEnabled && preJoinChoices?.audioDeviceId ? { deviceId: preJoinChoices.audioDeviceId } : audioEnabled}
                token={token}
                connect={isBroadcaster ? preJoinComplete : true}
                serverUrl={liveKitServerUrl}
                options={LIVE_ROOM_OPTIONS}
                data-lk-theme="default"
                onError={(err) => {
                    console.error("[LiveKitRoom Error]:", err);
                    setConnectError(err.message || "LiveKit streaming connection error.");
                }}
                style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", backgroundColor: "#000" }}
            >
                <LiveRoomContent
                    id={id}
                    chatEnabled={chatEnabled}
                    roomName={roomName}
                    isHost={isHost}
                    onStage={onStage}
                    socket={socket}
                    inviteHandle={inviteHandle}
                    setInviteHandle={setInviteHandle}
                    handleSendInvite={handleSendInvite}
                    freeAccessEndsAt={freeAccessEndsAt}
                    onTrialExpired={() => setTrialExpired(true)}
                />
            </LiveKitRoom>
        </>
    );
}
