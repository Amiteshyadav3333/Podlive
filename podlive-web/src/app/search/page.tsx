"use client";

import Image from "next/image";
import { useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Search, User, Video, Play } from "lucide-react";
import Link from "next/link";
import axios from "axios";
import { buildApiUrl } from "@/lib/api";
import type { SearchResults } from "@/lib/models";
import BrowseNavigation from "@/components/BrowseNavigation";

function SearchContent() {
    const searchParams = useSearchParams();
    const q = searchParams.get('q') || '';
    const videosOnly = searchParams.get("type") === "videos";

    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [results, setResults] = useState<SearchResults>({ users: [], sessions: [] });

    useEffect(() => {
        const controller = new AbortController();
        const fetchResults = async () => {
            setFailed(false);
            if (!q) {
                setResults({ users: [], sessions: [] });
                setLoading(false);
                return;
            }
            setLoading(true);
            try {
                const res = await axios.get(buildApiUrl(`/api/search?q=${encodeURIComponent(q)}`), { signal: controller.signal, timeout: 8000 });
                setResults(res.data);
            } catch {
                if (!controller.signal.aborted) setFailed(true);
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        };
        void fetchResults();
        return () => controller.abort();
    }, [q, attempt]);

    const users = videosOnly ? [] : results.users ?? [];
    const sessions = (results.sessions ?? []).filter((session) => !videosOnly || session.status !== "live");

    return (
        <div className="min-h-dvh bg-[#0f0f0f] text-white">
            <BrowseNavigation key={q} initialQuery={q} />
            <main className="browse-content mx-auto max-w-7xl px-4 pt-6 sm:px-6 sm:pt-10">
                <h1 className="mb-6 break-words text-xl font-bold tracking-tight sm:text-3xl">
                    {q ? <>{videosOnly ? "Video results for" : "Search results for"} <span className="text-indigo-400">&quot;{q}&quot;</span></> : "Search PodLive"}
                </h1>

                {q && <nav aria-label="Search result filters" className="mb-6 flex flex-wrap gap-2">
                    <Link href={`/search?q=${encodeURIComponent(q)}`} aria-current={!videosOnly ? "page" : undefined} className="grid min-h-10 place-items-center rounded-xl border border-white/10 px-4 text-sm font-medium text-zinc-300 hover:bg-white/10 aria-[current=page]:bg-indigo-400/20 aria-[current=page]:text-white">All results</Link>
                    <Link href={`/search?q=${encodeURIComponent(q)}&type=videos`} aria-current={videosOnly ? "page" : undefined} className="grid min-h-10 place-items-center rounded-xl border border-white/10 px-4 text-sm font-medium text-zinc-300 hover:bg-white/10 aria-[current=page]:bg-indigo-400/20 aria-[current=page]:text-white">Videos</Link>
                </nav>}
                {loading ? (
                    <div role="status" aria-label="Loading search results" className="flex items-center justify-center py-20">
                        <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
                    </div>
                ) : failed ? (
                    <div role="status" className="rounded-2xl border border-white/10 bg-zinc-900 p-6 text-sm text-zinc-300">
                        <p>Search results couldn’t load.</p>
                        <button type="button" onClick={() => setAttempt((value) => value + 1)} className="mt-3 min-h-11 rounded-xl bg-indigo-500/20 px-4 font-semibold text-indigo-100">Try again</button>
                    </div>
                ) : (
                    <div className="space-y-8">
                        {(!users.length && !sessions.length) && (
                            <div className="text-center py-20 text-zinc-500">
                                <Search className="w-12 h-12 mx-auto mb-4 opacity-50" />
                                <h3 className="text-xl font-bold text-white mb-2">{q ? (videosOnly ? "No matching videos" : "No results found") : "Find videos and creators"}</h3>
                                <p>{q ? "Try searching with different keywords" : "Enter a video title, creator name or handle above."}</p>
                            </div>
                        )}

                        {users.length > 0 && (
                            <section>
                                <h2 className="text-xl font-bold mb-6 flex items-center gap-2">
                                    <User className="w-5 h-5 text-purple-400" />
                                    Creators
                                </h2>
                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                                    {users.map(user => (
                                        <Link href={`/creator/${user.id}`} key={user.id} className="bg-zinc-900/50 border border-white/5 p-4 rounded-2xl flex items-center gap-4 hover:bg-zinc-900 transition-colors group">
                                            <div className="w-12 h-12 rounded-full overflow-hidden shrink-0 border-2 border-transparent group-hover:border-purple-500 transition-all">
                                                <Image unoptimized width={1200} height={675} src={user.avatar_url || `https://ui-avatars.com/api/?name=${user.display_name}&background=random`} alt={user.display_name} className="w-full h-full object-cover" />
                                            </div>
                                            <div className="overflow-hidden">
                                                <h3 className="font-bold text-white truncate group-hover:text-purple-400 transition-colors">{user.display_name}</h3>
                                                <p className="text-sm text-zinc-400 truncate">@{user.unique_handle}</p>
                                                <p className="text-xs text-zinc-500 mt-1">{user.follower_count || 0} followers</p>
                                            </div>
                                        </Link>
                                    ))}
                                </div>
                            </section>
                        )}

                        {sessions.length > 0 && (
                            <section>
                                <h2 className="text-xl font-bold mb-6 flex items-center gap-2">
                                    <Video className="w-5 h-5 text-indigo-400" />
                                    {videosOnly ? "Videos" : "Podcasts & Live Streams"}
                                </h2>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                                    {sessions.map((session) => (
                                        <Link href={session.status === 'live' ? `/live/${session.id}` : `/watch/${session.id}`} key={session.id} className="group relative rounded-2xl overflow-hidden bg-zinc-900 border border-white/5 hover:border-indigo-500/50 transition-all hover:-translate-y-1 block">
                                            <div className="aspect-video bg-zinc-800 relative">
                                                {session.status === 'live' && (
                                                    <div className="absolute top-3 left-3 bg-red-500 text-white text-xs font-bold px-2 py-1 rounded-md flex items-center gap-1 z-10">
                                                        <span className="w-1.5 h-1.5 bg-white rounded-full animate-pulse"></span>
                                                        LIVE
                                                    </div>
                                                )}
                                                {session.thumbnail_url ? (
                                                    <Image unoptimized width={1200} height={675} src={session.thumbnail_url} className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" alt={session.title} />
                                                ) : (
                                                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                                        <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center">
                                                            <Play className="w-5 h-5 text-black ml-1" />
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                            <div className="p-4">
                                                <h3 className="font-bold text-lg mb-1 truncate text-white group-hover:text-indigo-400 transition-colors">{session.title}</h3>
                                                <div className="flex items-center gap-2 mt-2">
                                                    <div className="w-5 h-5 rounded-full bg-gradient-to-tr from-indigo-500 to-purple-500 overflow-hidden shrink-0">
                                                        <Image unoptimized width={1200} height={675} src={session.host?.avatar_url || `https://ui-avatars.com/api/?name=${session.host?.display_name || "Host"}&background=random`} alt="host" className="w-full h-full object-cover" />
                                                    </div>
                                                    <span className="text-sm font-medium text-zinc-400 truncate hover:text-white transition-colors">@{session.host?.unique_handle || session.host?.username || "Host"}</span>
                                                </div>
                                                <div className="mt-3 inline-block bg-white/5 border border-white/10 px-2 py-1 rounded text-xs text-zinc-400">
                                                    {session.category || 'Podcast'}
                                                </div>
                                            </div>
                                        </Link>
                                    ))}
                                </div>
                            </section>
                        )}
                    </div>
                )}
            </main>
        </div>
    );
}

export default function SearchPage() {
    return (
        <Suspense fallback={<div className="min-h-screen bg-black flex items-center justify-center"><div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin"></div></div>}>
            <SearchContent />
        </Suspense>
    );
}
