"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BookOpen, Compass, Home, Radio, Search, User, Video } from "lucide-react";
import BrandLogo from "@/components/BrandLogo";

const destinations = [
  { href: "/", label: "Home", icon: Home },
  { href: "/videos", label: "Videos", icon: Video },
  { href: "/discover", label: "Live", icon: Compass },
  { href: "/courses", label: "Courses", icon: BookOpen },
];

export default function BrowseNavigation({ initialQuery = "" }: { initialQuery?: string }) {
  const [query, setQuery] = useState(initialQuery);
  const [signedIn, setSignedIn] = useState(false);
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
    };
  }, []);

  const account = signedIn
    ? { href: "/dashboard", label: "Studio", icon: Radio }
    : { href: "/login", label: "Log in", icon: User };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0f0f0f]/95 backdrop-blur-lg">
        <div className="mx-auto flex min-h-16 max-w-[1800px] items-center gap-2 px-3 sm:gap-5 sm:px-6">
          <Link href="/" aria-label="PodLive home" className="grid min-h-11 shrink-0 items-center rounded-lg">
            <BrandLogo iconClassName="size-8 sm:size-9" textClassName="hidden text-lg sm:inline" />
          </Link>
          <form role="search" className="mx-auto flex min-w-0 max-w-xl flex-1 overflow-hidden rounded-full border border-white/15 bg-black/40 focus-within:border-indigo-400" onSubmit={(event) => {
            event.preventDefault();
            if (query.trim()) router.push(`/search?q=${encodeURIComponent(query.trim())}`);
          }}>
            <input type="search" aria-label="Search videos and creators" placeholder="Search PodLive" value={query} onChange={(event) => setQuery(event.target.value)} className="h-11 min-w-0 flex-1 bg-transparent px-3 text-base placeholder:text-zinc-400 focus:outline-none sm:px-4 sm:text-sm" />
            <button type="submit" aria-label="Search" className="grid h-11 w-11 shrink-0 place-items-center border-l border-white/10 bg-white/5 hover:bg-white/10">
              <Search className="size-4" />
            </button>
          </form>
          <Link href={account.href} aria-label={account.label} className="grid size-11 shrink-0 place-items-center rounded-full bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25">
            {signedIn ? <Radio className="size-5" /> : <User className="size-5" />}
          </Link>
          {!signedIn && <Link href="/register" className="hidden shrink-0 rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-black sm:block">Sign up</Link>}
        </div>
      </header>
      <nav aria-label="Browse PodLive" className="browse-navigation fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#0f0f0f]/95 backdrop-blur-lg md:sticky md:top-16 md:border-t-0 md:border-b">
        <div className="mx-auto flex max-w-[1800px] md:gap-2 md:px-6">
          {[...destinations, account].map(({ href, label, icon: Icon }) => (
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
