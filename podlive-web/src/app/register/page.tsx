"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Eye, EyeOff, Loader2, MailCheck, CircleCheck } from "lucide-react";
import Link from "next/link";
import { buildApiUrl } from "@/lib/api";
import AuthShell from "@/components/AuthShell";

export default function Register() {
  const [formData, setFormData] = useState({ display_name: "", email: "", password: "" });
  const [step, setStep] = useState<"details" | "otp" | "complete">("details");
  const [assignedHandle, setAssignedHandle] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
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

  useEffect(() => {
    if (step !== "details") heading.current?.focus();
  }, [step]);

  const getNormalizedPayload = () => ({
    ...formData,
    email: formData.email.trim().toLowerCase(),
    display_name: formData.display_name.trim(),
  });

  const requestOtp = async () => {
    if (loading) return;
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
    if (loading || step === "complete") return;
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
      if (!data?.accessToken || !data?.refreshToken || !data?.user?.unique_handle) {
        throw new Error("The server returned an incomplete sign-in response. Please try again.");
      }
      localStorage.setItem("accessToken", data.accessToken);
      localStorage.setItem("refreshToken", data.refreshToken);
      localStorage.setItem("user", JSON.stringify(data.user));
      window.dispatchEvent(new Event("podlive-auth-change"));
      setAssignedHandle(data.user.unique_handle);
      setStep("complete");
    } catch (err: unknown) {
      setError(err instanceof TypeError
        ? "Could not connect to PodLive. Check your connection and try again."
        : err instanceof Error ? err.message : "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  if (step === "complete") {
    return (
      <AuthShell>
        <CircleCheck aria-hidden="true" className="mb-4 size-8 text-emerald-400" />
        <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold">Your account is ready</h1>
        <div className="mt-4 rounded-xl border border-white/10 bg-zinc-900 p-4">
          <p className="text-sm text-zinc-400">Your PodLive handle</p>
          <p className="mt-1 break-all text-lg font-bold text-indigo-400">@{assignedHandle}</p>
        </div>
        <p className="mt-3 text-sm text-zinc-400">Share this handle so other people can find you or invite you on stage.</p>
        <Link href="/" replace className="mt-5 flex min-h-12 items-center justify-center rounded-xl bg-indigo-600 font-semibold text-white">Open PodLive</Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <h1 ref={heading} tabIndex={-1} className="mb-2 text-2xl font-bold">
        {step === "otp" ? "Verify your email" : "Create your account"}
      </h1>
      <p className="mb-6 text-sm text-zinc-400">
        {step === "otp" ? "Enter the 6-digit code to finish signing up." : <>Already have an account? <Link href="/login" className="font-semibold text-indigo-400 hover:underline">Sign in</Link></>}
      </p>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div role="alert" className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm p-3 rounded-xl text-center">
            {error}
          </div>
        )}

        {info && (
          <div role="status" className="bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-sm p-3 rounded-xl flex items-center gap-2">
            <MailCheck className="w-4 h-4 shrink-0" />
            <span>{info}</span>
          </div>
        )}

        {step === "details" ? (
          <>
            <div>
              <label htmlFor="signup-name" className="mb-2 block text-sm font-semibold">Display Name</label>
              <input
                id="signup-name" autoComplete="name" type="text" required
                value={formData.display_name}
                onChange={(e) => setFormData({ ...formData, display_name: e.target.value })}
                placeholder="Your Full Name"
                className="w-full bg-zinc-900/60 border border-white/[0.08] rounded-xl px-4 py-3 text-base focus:outline-none focus:border-indigo-500/70 transition-all text-white placeholder:text-zinc-600"
              />
            </div>

            <div>
              <label htmlFor="signup-email" className="mb-2 block text-sm font-semibold">Email</label>
              <input
                id="signup-email" autoComplete="email" type="email" required
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="you@example.com"
                className="w-full bg-zinc-900/60 border border-white/[0.08] rounded-xl px-4 py-3 text-base focus:outline-none focus:border-indigo-500/70 transition-all text-white placeholder:text-zinc-600"
              />
            </div>

            <div>
              <label htmlFor="signup-password" className="mb-2 block text-sm font-semibold">Password</label>
              <div className="relative">
                <input
                  id="signup-password" autoComplete="new-password" type={showPassword ? "text" : "password"} required minLength={6}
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

            <p className="text-sm text-zinc-400">PodLive assigns your unique handle after email verification.</p>
            <button
              type="submit" disabled={loading}
              className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 mt-2"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Send verification code"}
            </button>
          </>
        ) : (
          <>
            <div>
              <label htmlFor="signup-code" className="mb-2 block text-sm font-semibold">
                Verification code
              </label>
              <input
                type="text"
                id="signup-code"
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
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Verify and create account"}
            </button>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-sm">
              <button
                type="button"
                disabled={loading}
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
    </AuthShell>
  );
}
