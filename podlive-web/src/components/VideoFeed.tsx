"use client";

import { useEffect, useState } from "react";
import { Radio, Users, Play, Video, TrendingUp, Eye, ChevronRight } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import axios from "axios";
import { buildApiUrl } from "@/lib/api";
import { formatDistanceToNow } from "date-fns";
import BrowseNavigation from "@/components/BrowseNavigation";

const formatTime = (secs: number) => {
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
};

interface HomeSession {
  id: string;
  title: string;
  thumbnail_url?: string | null;
  category?: string | null;
  viewer_count_peak?: number;
  views?: number | string;
  ended_at?: string | null;
  created_at: string;
  is_processing?: boolean;
  video?: { duration_seconds?: number | null } | null;
  host?: { id?: string; avatar_url?: string | null; display_name?: string; unique_handle?: string; username?: string };
}


function VideoCard({ session, isLive = false }: { session: HomeSession; isLive?: boolean }) {
  const [failedThumbnail, setFailedThumbnail] = useState<string | null>(null);
  const href = isLive ? `/live/${session.id}` : `/watch/${session.id}`;
  const avatar = session.host?.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(session.host?.display_name || "H")}&background=6366f1&color=fff`;

  const creatorHref = session.host?.id ? `/creator/${session.host.id}` : undefined;
  const creatorName = session.host?.display_name || session.host?.unique_handle || "PodLive creator";

  return (
    <article className="group min-w-0 fade-up">
      {/* Thumbnail */}
      <Link href={href} aria-label={session.title} className="relative block aspect-video overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 transition-colors group-hover:border-indigo-400/60">
        {session.thumbnail_url && failedThumbnail !== session.thumbnail_url ? (
          <Image
            unoptimized
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
            src={session.thumbnail_url}
            alt=""
            onError={() => setFailedThumbnail(session.thumbnail_url ?? null)}
            className="w-full h-full object-cover motion-safe:group-hover:scale-[1.035] motion-safe:transition-transform motion-safe:duration-300"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-zinc-900 to-zinc-800 flex items-center justify-center">
            {isLive ? (
              <div className="flex flex-col items-center gap-2">
                <div className="w-12 h-12 rounded-full bg-red-500/20 border border-red-500/30 flex items-center justify-center">
                  <Radio className="w-6 h-6 text-red-400 animate-pulse" />
                </div>
                <span className="text-xs text-zinc-500 font-medium">Live Stream</span>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2">
                <div className="w-12 h-12 rounded-full bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center">
                  <Video className="w-6 h-6 text-indigo-400" />
                </div>

              </div>
            )}
          </div>
        )}

        {/* Hover overlay with Join/Play button */}
        <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 motion-safe:transition-opacity">
          <div className={`flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm text-white ${
            isLive ? "bg-red-600 shadow-lg shadow-red-900/50" : "bg-white/20 backdrop-blur-md border border-white/30"
          }`}>
            {isLive ? (
              <><Users className="w-4 h-4" /> Join Live</>
            ) : (
              <><Play className="w-4 h-4" fill="white" /> Watch</>
            )}
          </div>
        </div>

        {/* LIVE badge */}
        {isLive && (
          <div className="absolute top-2 left-2 bg-red-600 text-white text-[11px] font-bold px-2 py-0.5 rounded flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 bg-white rounded-full live-dot" />
            LIVE
          </div>
        )}

        {/* Viewer count */}
        {isLive && (
          <div className="absolute top-2 right-2 bg-black/70 backdrop-blur-sm text-white text-xs font-semibold px-2 py-0.5 rounded flex items-center gap-1">
            <Users className="w-3 h-3" />
            {session.viewer_count_peak || 0}
          </div>
        )}

        {/* Processing badge */}
        {!isLive && session.is_processing && (
          <div className="absolute bottom-2 left-2 bg-amber-500 text-black text-[10px] font-bold px-2 py-0.5 rounded">Processing...</div>
        )}

        {/* Duration badge */}
        {!isLive && !session.is_processing && session.video?.duration_seconds && (
          <div className="absolute bottom-2 left-2 bg-black/85 text-white text-[10px] font-bold px-2 py-0.5 rounded font-mono">
            {formatTime(session.video.duration_seconds)}
          </div>
        )}

        {/* Category tag */}
        {session.category && (
          <div className="absolute bottom-2 right-2 bg-black/70 backdrop-blur-sm text-white text-[10px] font-semibold px-2 py-0.5 rounded">
            {session.category}
          </div>
        )}
      </Link>

      {/* Info */}
      <div className="mt-3 flex gap-3">
        <div className="mt-0.5 shrink-0">
          <Image unoptimized width={36} height={36} src={avatar} alt={session.host?.display_name || "Creator"} className="w-9 h-9 rounded-full object-cover border border-white/10 hover:border-indigo-500 transition-colors" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-sm text-white line-clamp-2 leading-snug group-hover:text-indigo-400 transition-colors"><Link href={href}>{session.title}</Link></h3>
          {creatorHref ? (
            <Link href={creatorHref} className="mt-1 block truncate text-xs text-zinc-400 hover:text-white">{creatorName}</Link>
          ) : <p className="mt-1 truncate text-xs text-zinc-400">{creatorName}</p>}
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500">
            {isLive ? (
              <span className="text-red-400 font-medium flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-red-500 live-dot" />Live now</span>
            ) : (
              <><Eye className="w-3 h-3" /><span>{session.views || session.viewer_count_peak || 0} views</span><span>•</span><span>{formatDistanceToNow(new Date(session.ended_at || session.created_at), { addSuffix: true })}</span></>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

const CATEGORIES = ["All", "Technology", "Music", "Comedy", "Education", "Finance", "Gaming", "General"];

export default function VideoFeed({ title = "Videos and replays" }: { title?: string }) {
  const [lives, setLives] = useState<HomeSession[]>([]);
  const [vods, setVods] = useState<HomeSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [vodsLoading, setVodsLoading] = useState(true);
  const [videoError, setVideoError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [activeCategory, setActiveCategory] = useState("All");

  useEffect(() => {
    const controller = new AbortController();
    const fetchLives = async () => {
      try {
        const res = await axios.get(buildApiUrl("/api/live/active"), { signal: controller.signal, timeout: 8000 });
        setLives(Array.isArray(res.data) ? res.data : []);
      } catch (error) {
        if (!axios.isCancel(error)) console.error("Unable to load live streams", error);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    const fetchVods = async () => {
      try {
        const res = await axios.get(buildApiUrl("/api/live/videos"), { signal: controller.signal, timeout: 8000 });
        setVods(Array.isArray(res.data) ? res.data : []);
        setVideoError(false);
      } catch {
        if (!controller.signal.aborted) setVideoError(true);
      } finally {
        if (!controller.signal.aborted) setVodsLoading(false);
      }
    };

    fetchLives();
    fetchVods();
    const liveInterval = setInterval(fetchLives, 10000);
    const videoInterval = setInterval(fetchVods, 30000);
    return () => { controller.abort(); clearInterval(liveInterval); clearInterval(videoInterval); };
  }, [refresh]);

  const categories = new Map<string, string>();
  for (const category of [...CATEGORIES, ...vods.flatMap((video) => video.category ? [video.category] : [])]) {
    const key = category.toLowerCase();
    if (!categories.has(key)) categories.set(key, category);
  }
  const filteredVods = activeCategory === "All" ? vods : vods.filter((video) => video.category?.toLowerCase() === activeCategory);

  return (
    <div className="min-h-dvh bg-[#111118] text-white">
      <BrowseNavigation />
      <main className="browse-content">
        <div className="max-w-[1600px] mx-auto px-4 md:px-6 py-6 space-y-8 md:py-8">

          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
            <Link href="/discover" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-indigo-300/25 bg-indigo-400/10 px-3 text-sm font-semibold text-indigo-100 hover:bg-indigo-400/20">
              <Radio aria-hidden="true" className="size-4" /> Browse live <ChevronRight aria-hidden="true" className="size-4" />
            </Link>
          </div>

          {(loading || lives.length > 0) && <section aria-busy={loading}>
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-red-500 live-dot" />
                Live Now
              </h2>
              <Link href="/discover" className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1 transition-colors">
                See all <ChevronRight className="w-3 h-3" />
              </Link>
            </div>

            {loading ? (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {[...Array(4)].map((_, i) => (
                  <div key={i} className="aspect-video rounded-xl skeleton" />
                ))}
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                {lives.slice(0, 8).map(s => <VideoCard key={s.id} session={s} isLive />)}
              </div>
            )}
          </section>}

          <section aria-busy={vodsLoading}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-indigo-400" />
                Recorded Videos
              </h2>
            </div>

            {/* Category Filter Chips */}
            <div aria-label="Video categories" className="-mx-1 mb-4 flex gap-2 overflow-x-auto px-1 pb-3 pt-1">
              {[...categories].map(([cat, label]) => (
                <button
                  key={cat}
                  aria-pressed={activeCategory.toLowerCase() === cat}
                  onClick={() => setActiveCategory(cat === "all" ? "All" : cat)}
                  className={`min-h-10 rounded-xl px-4 text-sm font-medium whitespace-nowrap transition-colors ${activeCategory.toLowerCase() === cat
                    ? "bg-white text-black shadow-sm"
                    : "bg-zinc-900 border border-white/[0.07] text-zinc-300 hover:bg-zinc-800"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {vodsLoading ? (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {[...Array(8)].map((_, i) => (
                  <div key={i}>
                    <div className="aspect-video rounded-xl skeleton mb-3" />
                    <div className="flex gap-2">
                      <div className="w-9 h-9 rounded-full skeleton shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3 skeleton rounded w-3/4" />
                        <div className="h-3 skeleton rounded w-1/2" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : videoError && vods.length === 0 ? (
              <div role="status" className="rounded-2xl border border-white/10 bg-zinc-900/70 p-6 text-sm text-zinc-300">
                <p>Videos couldn’t load.</p>
                <button type="button" onClick={() => { setVodsLoading(true); setRefresh((value) => value + 1); }} className="mt-2 min-h-11 rounded-xl bg-indigo-500/20 px-4 font-semibold text-indigo-100">Try again</button>
              </div>
            ) : filteredVods.length === 0 ? (
              <div className="text-center py-16 text-zinc-500">
                <Video className="w-12 h-12 mx-auto mb-3 text-zinc-700" />
                <p className="font-medium text-zinc-400">No videos in this category yet</p>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                {filteredVods.map(s => <VideoCard key={s.id} session={s} />)}
              </div>
            )}
          </section>

        </div>
      </main>
    </div>
  );
}
