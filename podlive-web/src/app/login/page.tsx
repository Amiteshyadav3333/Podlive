"use client";

import { useState, useEffect } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { buildApiUrl } from "@/lib/api";
import AuthShell from "@/components/AuthShell";

export default function Login() {
  const router = useRouter();
  const [formData, setFormData] = useState({ email: "", password: "" });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expiredMsg, setExpiredMsg] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("expired") === "true") {
        setExpiredMsg(true);
      }
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true); setError("");
    try {
      const res = await fetch(buildApiUrl("/api/auth/login"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...formData, email: formData.email.trim().toLowerCase() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || (res.status >= 500
          ? "PodLive is temporarily unavailable. Please try again shortly."
          : "Login failed. Please check your details and try again."));
      }
      if (!data?.accessToken || !data?.refreshToken || !data?.user) {
        throw new Error("The server returned an incomplete sign-in response. Please try again.");
      }
      localStorage.setItem("accessToken", data.accessToken);
      localStorage.setItem("refreshToken", data.refreshToken);
      localStorage.setItem("user", JSON.stringify(data.user));
      window.dispatchEvent(new Event("podlive-auth-change"));
      const next = new URLSearchParams(window.location.search).get("next");
      router.push(next?.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
    } catch (err: unknown) {
      setError(err instanceof TypeError
        ? "Could not connect to PodLive. Check your connection and try again."
        : err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <h1 className="mb-2 text-2xl font-bold">Sign in to PodLive</h1>
      <p className="mb-6 text-sm text-zinc-400">
        New to PodLive? <Link href="/register" className="font-semibold text-indigo-400 hover:underline">Create an account</Link>
      </p>

      <form onSubmit={handleSubmit} className="space-y-4">
        {expiredMsg && (
          <div className="bg-amber-500/10 border border-amber-500/30 text-amber-400 text-sm p-3 rounded-xl text-center">
            Session expired. Please log in again.
          </div>
        )}

        {error && (
          <div role="alert" className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm p-3 rounded-xl text-center">
            {error}
          </div>
        )}

        <div>
          <label htmlFor="login-email" className="mb-2 block text-sm font-semibold">Email</label>
          <input
            id="login-email" autoComplete="username" type="email" required
            value={formData.email}
            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
            placeholder="you@example.com"
            className="w-full bg-zinc-900/60 border border-white/[0.08] rounded-xl px-4 py-3 text-base focus:outline-none focus:border-indigo-500/70 transition-all text-white placeholder:text-zinc-600"
          />
        </div>

        <div>
          <label htmlFor="login-password" className="mb-2 block text-sm font-semibold">Password</label>
          <div className="relative">
            <input
              id="login-password" autoComplete="current-password" type={showPassword ? "text" : "password"} required
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              placeholder="••••••••"
              className="w-full bg-zinc-900/60 border border-white/[0.08] rounded-xl px-4 py-3 pr-12 text-base focus:outline-none focus:border-indigo-500/70 transition-all text-white placeholder:text-zinc-600"
            />
            <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-zinc-500 hover:text-zinc-300">
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <button
          type="submit" disabled={loading}
          className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 mt-2"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Sign in"}
        </button>
      </form>
    </AuthShell>
  );
}
