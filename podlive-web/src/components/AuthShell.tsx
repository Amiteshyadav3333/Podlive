import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import BrandLogo from "@/components/BrandLogo";

export default function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-[#080808] px-4 pb-8 text-white sm:px-8">
      <header className="mx-auto flex min-h-20 max-w-6xl flex-wrap items-center justify-between gap-3 py-3">
        <Link href="/" aria-label="PodLive home" className="flex items-center"><BrandLogo /></Link>
        <Link href="/videos" className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-zinc-400 hover:text-white">
          <ArrowLeft aria-hidden="true" className="size-4" /> Browse videos
        </Link>
      </header>
      <div className="mx-auto mt-4 w-full max-w-md rounded-2xl border border-white/10 bg-zinc-950 p-5 shadow-xl sm:mt-10 sm:p-8">
        {children}
      </div>
      <footer className="mx-auto mt-5 flex max-w-md justify-center gap-5 text-sm text-zinc-500">
        <Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link>
      </footer>
    </main>
  );
}
