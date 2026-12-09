"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { Home, Radio, UploadCloud, Video, Users, Settings, LogOut, ChevronRight, Palette, Crown, BookOpen, BarChart3, Menu } from "lucide-react";
import { detectLanguage, type SupportedLanguage } from "@/lib/language";
import BrandLogo from "@/components/BrandLogo";

const NAV = [
  { href: "/dashboard", icon: Home, label: { en: "Home", hi: "होम" } },
  { href: "/dashboard/setup", icon: Radio, label: { en: "Go Live", hi: "लाइव जाएँ" } },
  { href: "/dashboard/upload", icon: UploadCloud, label: { en: "Upload", hi: "अपलोड" } },
  { href: "/dashboard/recordings", icon: Video, label: { en: "Videos", hi: "वीडियो" } },
  { href: "/dashboard/creator", icon: BarChart3, label: { en: "Creator", hi: "क्रिएटर" } },
  { href: "/dashboard/audience", icon: Users, label: { en: "Audience", hi: "ऑडियंस" } },
  { href: "/dashboard/channel", icon: Palette, label: { en: "Channel", hi: "चैनल" } },
  { href: "/dashboard/memberships", icon: Crown, label: { en: "Memberships", hi: "मेंबरशिप" } },
  { href: "/dashboard/courses", icon: BookOpen, label: { en: "Courses", hi: "कोर्स" } },
];

const MOBILE_NAV = [
  { href: "/dashboard", icon: Home, label: { en: "Home", hi: "होम" } },
  { href: "/dashboard/upload", icon: UploadCloud, label: { en: "Upload", hi: "अपलोड" } },
  { href: "/dashboard/creator", icon: BarChart3, label: { en: "Creator", hi: "क्रिएटर" } },
  { href: "/dashboard/recordings", icon: Video, label: { en: "Video", hi: "वीडियो" } },
];

interface StoredUser {
  display_name?: string;
  unique_handle?: string;
  avatar_url?: string;
}

export default function DashboardSidebar() {
  const pathname = usePathname();
  const mobileMenu = useRef<HTMLDetailsElement>(null);
  const router = useRouter();
  const [user, setUser] = useState<StoredUser | null>(null);
  const [language, setLanguage] = useState<SupportedLanguage>("en");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLanguage(detectLanguage());
      const storedUser = localStorage.getItem("user");
      if (!storedUser) return;
      try {
        setUser(JSON.parse(storedUser) as StoredUser);
      } catch {
        localStorage.removeItem("user");
      }
    }, 0);
    const handleLanguage = (event: Event) => setLanguage((event as CustomEvent<SupportedLanguage>).detail);
    window.addEventListener("podlive-language-change", handleLanguage);
    return () => { window.clearTimeout(timer); window.removeEventListener("podlive-language-change", handleLanguage); };
  }, []);

  const handleLogout = () => {
    localStorage.removeItem("accessToken");
    localStorage.removeItem("refreshToken");
    localStorage.removeItem("user");
    window.dispatchEvent(new Event("podlive-auth-change"));
    router.push("/login");
  };

  const getAvatarUrl = () => {
    const name = user?.display_name || "U";
    return user?.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=6366f1&color=fff`;
  };

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="fixed left-0 top-0 h-dvh w-60 border-r border-white/[0.06] bg-[#0c0c0c] flex-col z-50 hidden lg:flex">
        {/* Logo */}
        <div className="px-5 py-5 border-b border-white/[0.06]">
          <Link href="/" className="group flex items-center">
            <BrandLogo iconClassName="size-9 transition-transform group-hover:scale-105" textClassName="text-base" />
          </Link>
        </div>

        {/* Nav */}
        <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
          {NAV.map(({ href, icon: Icon, label }) => {
            const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
            return (
              <Link
                key={href}
                aria-current={active ? "page" : undefined}
                href={href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all group ${
                  active
                    ? "bg-indigo-600/15 text-indigo-400 border border-indigo-500/20"
                    : "text-zinc-400 hover:text-white hover:bg-white/[0.05]"
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? "text-indigo-400" : "text-zinc-500 group-hover:text-white"}`} />
                {label[language]}
                {active && <ChevronRight className="w-3 h-3 ml-auto text-indigo-400/60" />}
              </Link>
            );
          })}
        </nav>

        {/* Bottom */}
        <div className="px-3 py-4 border-t border-white/[0.06] space-y-0.5">
          {user && (
            <Link href="/dashboard/settings" className="flex items-center gap-3 px-3 py-2.5 mb-2 rounded-xl hover:bg-white/[.05] transition-colors" aria-label="Open profile settings">
              <Image
                unoptimized
                width={32}
                height={32}
                src={getAvatarUrl()}
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(user?.display_name || "U")}&background=6366f1&color=fff`;
                }}
                className="w-8 h-8 rounded-full object-cover border border-white/10"
                alt={user.display_name || "User avatar"}
              />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-white truncate">{user.display_name}</p>
                <p className="text-xs text-zinc-500 truncate">{user.unique_handle}</p>
              </div>
            </Link>
          )}
          <Link
            href="/dashboard/settings"
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all group ${
              pathname === "/dashboard/settings"
                ? "bg-indigo-600/15 text-indigo-400"
                : "text-zinc-400 hover:text-white hover:bg-white/[0.05]"
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            {language === "hi" ? "सेटिंग्स" : "Settings"}
          </Link>
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-zinc-400 hover:text-red-400 hover:bg-red-500/[0.07] transition-all"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {language === "hi" ? "लॉग आउट" : "Log out"}
          </button>
        </div>
      </aside>

      {/* Mobile Bottom Navigation Bar (Always visible on mobile screens) */}
      <nav aria-label="Creator studio" className="studio-navigation fixed bottom-0 left-0 right-0 z-50 bg-[#0c0c0c]/95 backdrop-blur-xl border-t border-white/[0.08] px-1 py-1.5 flex items-center justify-around lg:hidden shadow-2xl">
        {MOBILE_NAV.map(({ href, icon: Icon, label }) => {
          const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
          return (
            <Link
              key={href}
                aria-current={active ? "page" : undefined}
              href={href}
              className={`flex min-h-12 min-w-12 flex-col items-center justify-center py-1 px-1 rounded-xl transition-all ${
                active ? "text-indigo-400" : "text-zinc-400 hover:text-white"
              }`}
            >
              <div className={`p-1.5 rounded-xl transition-colors ${active ? "bg-indigo-600/20 text-indigo-400" : ""}`}>
                <Icon className="w-5 h-5" />
              </div>
              <span className={`text-[10px] tracking-tight mt-0.5 ${active ? "font-bold text-indigo-400" : "font-medium text-zinc-400"}`}>
                {label[language]}
              </span>
            </Link>
          );
        })}
        <details ref={mobileMenu} className="group">
          <summary className="flex min-h-12 min-w-12 cursor-pointer list-none flex-col items-center justify-center gap-1 rounded-xl py-1 text-zinc-300 hover:bg-white/10 [&::-webkit-details-marker]:hidden">
            <Menu className="size-5" />
            <span className="text-[10px]">{language === "hi" ? "मेन्यू" : "Menu"}</span>
          </summary>
          <div className="absolute inset-x-2 bottom-full mb-2 max-h-[65dvh] overflow-y-auto rounded-2xl border border-white/10 bg-zinc-950 p-2 shadow-2xl sm:left-auto sm:w-80">
            {NAV.filter(({ href }) => !MOBILE_NAV.some((item) => item.href === href)).map(({ href, icon: Icon, label }) => (
              <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} onClick={() => { if (mobileMenu.current) mobileMenu.current.open = false; }} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm hover:bg-white/10 aria-[current=page]:bg-indigo-500/20">
                <Icon className="size-4" /> {label[language]}
              </Link>
            ))}
            <Link href="/dashboard/settings" onClick={() => { if (mobileMenu.current) mobileMenu.current.open = false; }} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm hover:bg-white/10">
              <Settings className="size-4" /> {language === "hi" ? "सेटिंग्स" : "Settings"}
            </Link>
            <Link href="/" className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm hover:bg-white/10">
              <Home className="size-4" /> PodLive
            </Link>
            <button onClick={handleLogout} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-red-300 hover:bg-white/10">
              <LogOut className="size-4" /> {language === "hi" ? "लॉग आउट" : "Log out"}
            </button>
          </div>
        </details>
      </nav>
    </>
  );
}
