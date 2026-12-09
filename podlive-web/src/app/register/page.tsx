"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Eye, EyeOff, Loader2, MailCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { buildApiUrl } from "@/lib/api";
import BrandLogo from "@/components/BrandLogo";

export default function Register() {
  const router = useRouter();
  const [formData, setFormData] = useState({ unique_handle: "", display_name: "", email: "", password: "" });
  const [step, setStep] = useState<"details" | "otp">("details");
  const [otp, setOtp] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const getNormalizedPayload = () => {
    let handle = formData.unique_handle.trim();
    if (!handle.startsWith("@")) handle = "@" + handle;
    return {
      ...formData,
      email: formData.email.trim().toLowerCase(),
      unique_handle: handle,
      display_name: formData.display_name.trim(),
    };
  };

  const requestOtp = async () => {
    setLoading(true);
    setError("");
    setInfo("");
    const payload = getNormalizedPayload();
    try {
      const res = await fetch(buildApiUrl("/api/auth/send-otp"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || (res.status >= 500
          ? "PodLive is temporarily unavailable. Please try again shortly."
          : "Could not send verification code. Please check your details."));
      }
      setStep("otp");
      setResendCooldown(Number(data?.resendCooldownSeconds || 60));
      setInfo(`We sent a 6-digit verification code to ${payload.email}`);
    } catch (err: unknown) {
      setError(err instanceof TypeError
        ? "Could not connect to PodLive. Check your connection and try again."
        : err instanceof Error ? err.message : "Could not send OTP");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step === "details") {
      await requestOtp();
      return;
    }

    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError("Please enter the 6-digit verification code.");
      return;
    }

    setLoading(true);
    setError("");
    setInfo("");
    const payload = getNormalizedPayload();
    try {
      const res = await fetch(buildApiUrl("/api/auth/register"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, otp: cleanOtp }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || (res.status >= 500
          ? "PodLive is temporarily unavailable. Please try again shortly."
          : "Registration failed. Please check your OTP and try again."));
      }
      if (!data?.accessToken || !data?.refreshToken || !data?.user) {
        throw new Error("The server returned an incomplete sign-in response. Please try again.");
      }
      localStorage.setItem("accessToken", data.accessToken);
      localStorage.setItem("refreshToken", data.refreshToken);
      localStorage.setItem("user", JSON.stringify(data.user));
      window.dispatchEvent(new Event("podlive-auth-change"));
      router.push("/dashboard");
    } catch (err: unknown) {
      setError(err instanceof TypeError
        ? "Could not connect to PodLive. Check your connection and try again."
        : err instanceof Error ? err.message : "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#080808] flex">
      {/* Left panel */}
      <div className="hidden lg:flex flex-1 relative overflow-hidden bg-gradient-to-br from-purple-950 via-[#0d0d1a] to-[#080808]">
        <div className="absolute top-1/3 left-1/3 w-64 h-64 bg-purple-600/20 rounded-full blur-3xl" />
        <div className="absolute bottom-1/3 right-1/3 w-48 h-48 bg-indigo-600/20 rounded-full blur-3xl" />
        <div className="relative z-10 p-12 flex flex-col justify-between h-full">
          <Link href="/" className="flex items-center">
            <BrandLogo iconClassName="size-10" textClassName="text-xl text-white" />
          </Link>
          <div>
            <h2 className="text-3xl font-extrabold text-white mb-3 leading-tight">
              thousands of  creators<br /> add on one place।
            </h2>
            <p className="text-zinc-400 text-sm leading-relaxed max-w-xs">
              Start your first live stream in minutes. No equipment needed — just your voice and your story.
            </p>
          </div>
        </div>
      </div>

      {/* Form */}
      <div className="flex-1 lg:max-w-md flex flex-col items-center justify-center px-8 py-12">
        <div className="w-full max-w-sm">
          <Link href="/" className="mb-8 flex items-center lg:hidden">
            <BrandLogo iconClassName="size-9" textClassName="text-lg text-white" />
          </Link>

          <h1 className="text-2xl font-bold text-white mb-1"> Create account</h1>
          <p className="text-sm text-zinc-400 mb-8">
             account  exists in db.{" "}
            <Link href="/login" className="text-indigo-400 hover:text-indigo-300 font-medium">Log in / लॉग इन</Link>
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm p-3 rounded-xl text-center">
                {error}
              </div>
            )}

            {info && (
              <div className="bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-sm p-3 rounded-xl flex items-center gap-2">
                <MailCheck className="w-4 h-4 shrink-0" />
                <span>{info}</span>
              </div>
            )}

            {step === "details" ? (
              <>
                <div>
                  <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">Handle</label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500 text-sm font-medium">@</span>
                    <input
                      type="text" required
                      value={formData.unique_handle}
                      onChange={(e) => setFormData({ ...formData, unique_handle: e.target.value })}
                      placeholder="yourname"
                      className="w-full bg-zinc-900/60 border border-white/[0.08] rounded-xl pl-8 pr-4 py-3 text-sm focus:outline-none focus:border-indigo-500/70 transition-all text-white placeholder:text-zinc-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">नाम / Display Name</label>
                  <input
                    type="text" required
                    value={formData.display_name}
                    onChange={(e) => setFormData({ ...formData, display_name: e.target.value })}
                    placeholder="Your Full Name"
                    className="w-full bg-zinc-900/60 border border-white/[0.08] rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-indigo-500/70 transition-all text-white placeholder:text-zinc-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">Email</label>
                  <input
                    type="email" required
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="you@example.com"
                    className="w-full bg-zinc-900/60 border border-white/[0.08] rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-indigo-500/70 transition-all text-white placeholder:text-zinc-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2"> Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"} required minLength={6}
                      value={formData.password}
                      onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                      placeholder="••••••••"
                      className="w-full bg-zinc-900/60 border border-white/[0.08] rounded-xl px-4 py-3 pr-10 text-sm focus:outline-none focus:border-indigo-500/70 transition-all text-white placeholder:text-zinc-600"
                    />
                    <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute inset-y-0 right-3 flex items-center text-zinc-500 hover:text-zinc-300">
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit" disabled={loading}
                  className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 mt-2"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Send Verification OTP"}
                </button>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">
                    6-Digit Email OTP
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="123456"
                    className="w-full bg-zinc-900/60 border border-white/[0.08] rounded-xl px-4 py-3 text-center text-xl font-bold tracking-[0.4em] focus:outline-none focus:border-indigo-500/70 transition-all text-white placeholder:text-zinc-600"
                  />
                </div>

                <button
                  type="submit" disabled={loading || otp.length !== 6}
                  className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 mt-2"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Verify & Create Account"}
                </button>

                <div className="flex items-center justify-between pt-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setStep("details");
                      setOtp("");
                      setError("");
                      setInfo("");
                    }}
                    className="inline-flex items-center gap-1 text-zinc-400 hover:text-white transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Change details
                  </button>

                  <button
                    type="button"
                    disabled={loading || resendCooldown > 0}
                    onClick={requestOtp}
                    className="text-indigo-400 hover:text-indigo-300 disabled:text-zinc-500 disabled:cursor-not-allowed font-medium transition-colors"
                  >
                    {resendCooldown > 0 ? `Resend OTP in ${resendCooldown}s` : "Resend OTP"}
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
