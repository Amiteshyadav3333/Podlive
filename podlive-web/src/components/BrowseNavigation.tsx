"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Compass, Home, BookOpen, Mic, MicOff, Radio, Search, Settings, Upload, User, Video } from "lucide-react";
import BrandLogo from "@/components/BrandLogo";

const destinations = [
  { href: "/", label: "Home", icon: Home },
  { href: "/videos", label: "Videos", icon: Video },
  { href: "/discover", label: "Live", icon: Compass },
  { href: "/courses", label: "Courses", icon: BookOpen },
];

const actions = [
  { href: "/dashboard/upload", label: "Upload", icon: Upload },
  { href: "/dashboard/setup", label: "Go live", icon: Radio },
  { href: "/dashboard/settings", label: "Settings", icon: Settings },
];

type SpeechInput = {
  lang: string;
  start(): void;
  abort(): void;
  onend: (() => void) | null;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechInput;
  webkitSpeechRecognition?: new () => SpeechInput;
};

export default function BrowseNavigation({ initialQuery = "" }: { initialQuery?: string }) {
  const [query, setQuery] = useState(initialQuery);
  const [signedIn, setSignedIn] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState("");
  const recognition = useRef<SpeechInput | null>(null);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const update = () => setSignedIn(Boolean(localStorage.getItem("accessToken")));
    update();
    window.addEventListener("podlive-auth-change", update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener("podlive-auth-change", update);
      window.removeEventListener("storage", update);
      const active = recognition.current;
      if (active) {
        active.onend = active.onerror = active.onresult = null;
        active.abort();
      }
    };
  }, []);

  const startVoiceSearch = () => {
    if (recognition.current) {
      recognition.current.abort();
      return;
    }
    const browser = window as SpeechWindow;
    const SpeechRecognition = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceStatus("Voice search is unavailable in this browser. Type to search.");
      return;
    }
    const input = new SpeechRecognition();
    input.lang = document.documentElement.lang || navigator.language;
    input.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript.trim();
      if (!transcript) return;
      setQuery(transcript);
      setVoiceStatus("");
      router.push(`/search?q=${encodeURIComponent(transcript)}&type=videos`);
    };
    input.onerror = ({ error }) => setVoiceStatus(error === "aborted" ? "" : "Voice search couldn’t hear you. Check microphone access or type your search.");
    input.onend = () => {
      recognition.current = null;
      setListening(false);
      setVoiceStatus((status) => status === "Listening…" ? "" : status);
    };
    try {
      input.start();
      recognition.current = input;
      setListening(true);
      setVoiceStatus("Listening…");
    } catch {
      setVoiceStatus("Microphone couldn’t start. Type to search.");
    }
  };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#101017]/95 backdrop-blur-lg">
        <div className="mx-auto grid max-w-[1800px] grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1 px-3 pb-2 sm:px-6 md:min-h-16 md:grid-cols-[1fr_minmax(0,2fr)_1fr] md:gap-x-4 md:pb-0">
          <Link href="/" aria-label="PodLive home" className="col-start-1 row-start-1 flex min-h-12 w-fit items-center rounded-lg">
            <BrandLogo iconClassName="size-8 sm:size-9" textClassName="text-lg" />
          </Link>
          <div className="relative col-span-2 row-start-2 min-w-0 md:col-span-1 md:col-start-2 md:row-start-1">
            <form role="search" className="mx-auto flex min-w-0 max-w-2xl rounded-full border border-white/15 bg-black/40 focus-within:border-indigo-400" onSubmit={(event) => {
              event.preventDefault();
              if (query.trim()) router.push(`/search?q=${encodeURIComponent(query.trim())}`);
            }}>
              <input type="search" aria-label="Search videos and creators" placeholder="Search PodLive" value={query} onChange={(event) => setQuery(event.target.value)} className="h-11 min-w-0 flex-1 rounded-l-full bg-transparent px-4 text-base placeholder:text-zinc-400 focus:outline-none md:text-sm" />
              <button type="button" aria-label={listening ? "Stop voice search" : "Search videos by voice"} aria-pressed={listening} onClick={startVoiceSearch} className="grid size-11 shrink-0 place-items-center hover:bg-white/10 aria-pressed:bg-red-500/20">
                {listening ? <MicOff className="size-4" /> : <Mic className="size-4" />}
              </button>
              <button type="submit" aria-label="Search" className="grid size-11 shrink-0 place-items-center rounded-r-full border-l border-white/10 bg-white/5 hover:bg-white/10">
                <Search className="size-4" />
              </button>
            </form>
            {voiceStatus && <p role="status" className="absolute top-full z-40 mt-1 w-full rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-zinc-200">{voiceStatus}</p>}
          </div>
          <nav aria-label="Creator actions" className="col-start-2 row-start-1 flex justify-self-end gap-1 md:col-start-3">
            {actions.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={signedIn ? href : `/login?next=${encodeURIComponent(href)}`} title={label} aria-label={label} className="flex min-h-11 min-w-10 items-center justify-center gap-2 rounded-xl px-2 text-sm font-semibold text-zinc-200 hover:bg-white/10 focus-visible:bg-white/10">
                <Icon aria-hidden="true" className="size-[18px]" />
                <span className="hidden whitespace-nowrap xl:inline">{label}</span>
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <nav aria-label="Browse PodLive" className="browse-navigation fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#101017]/95 backdrop-blur-lg md:sticky md:top-16 md:border-t-0 md:border-b">
        <div className="mx-auto flex max-w-[1800px] md:gap-2 md:px-6">
          {[...destinations, signedIn ? { href: "/dashboard", label: "Studio", icon: Radio } : { href: "/login", label: "Log in", icon: User }].map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className="flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-1 text-xs font-medium text-zinc-400 hover:text-white aria-[current=page]:text-indigo-200 md:min-h-12 md:flex-none md:flex-row md:gap-2 md:px-4 md:text-sm">
              <Icon aria-hidden="true" className="size-5 md:size-4" />
              <span>{label}</span>
            </Link>
          ))}
        </div>
      </nav>
    </>
  );
}
