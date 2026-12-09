"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Copy, CreditCard, Loader2, LockKeyhole, QrCode, Repeat, Sparkles } from "lucide-react";
import { buildApiUrl } from "@/lib/api";
import QRCode from "qrcode";
import BrandLogo from "@/components/BrandLogo";

type TierKey = "plus" | "max" | "pro";
type BillingCycle = "monthly" | "annual";

interface TierInfo {
  key: TierKey;
  name: string;
  tagline: string;
  monthlyPrice: number;
  annualPrice: number;
  liveHours: number;
  dailyUploads: number;
  maxFileGb: number;
  features: string[];
  popular?: boolean;
}

const TIERS: Record<TierKey, TierInfo> = {
  plus: {
    key: "plus",
    name: "PodLive Plus",
    tagline: "For growing creators",
    monthlyPrice: 299,
    annualPrice: 2990,
    liveHours: 3,
    dailyUploads: 5,
    maxFileGb: 2,
    features: [
      "3 hours/day live streaming",
      "5 video uploads/day (up to 2 GB each)",
      "Ad-free videos & 1080p playback",
      "Personalised video feed",
    ],
  },
  max: {
    key: "max",
    name: "PodLive Max",
    tagline: "Most popular for daily streamers",
    monthlyPrice: 599,
    annualPrice: 5990,
    liveHours: 7,
    dailyUploads: 10,
    maxFileGb: 4,
    popular: true,
    features: [
      "7 hours/day live streaming",
      "10 video uploads/day (up to 4 GB each)",
      "Unlimited ad-free viewing & highest quality",
      "Unlimited podcast creation",
    ],
  },
  pro: {
    key: "pro",
    name: "PodLive Pro",
    tagline: "For studios & marathon streams",
    monthlyPrice: 999,
    annualPrice: 9990,
    liveHours: 15,
    dailyUploads: 15,
    maxFileGb: 5,
    features: [
      "15 hours/day live streaming",
      "15 video uploads/day (up to 5 GB each)",
      "Highest available quality & ad-free viewing",
      "Priority creator limits & full studio access",
    ],
  },
};

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

const loadRazorpayScript = (): Promise<boolean> =>
  new Promise((resolve) => {
    if (typeof window === "undefined") return resolve(false);
    if (window.Razorpay) return resolve(true);
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });

function SubscribeContent() {
  const params = useSearchParams();
  const router = useRouter();
  const initialPlan = params.get("plan");
  const initialTier: TierKey =
    initialPlan?.startsWith("pro") ? "pro" : initialPlan?.startsWith("max") ? "max" : "plus";
  const initialCycle: BillingCycle = initialPlan?.endsWith("_annual") ? "annual" : "monthly";

  const [selectedTier, setSelectedTier] = useState<TierKey>(initialTier);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(initialCycle);
  const [autopay, setAutopay] = useState<boolean>(true);
  const [razorpayEnabled, setRazorpayEnabled] = useState<boolean>(false);

  const [checkout, setCheckout] = useState<{ orderId: string; upiUri: string; payee: string } | null>(null);
  const [reference, setReference] = useState("");
  const [qrCode, setQrCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const tier = TIERS[selectedTier];
  const planCode = billingCycle === "annual" ? `${selectedTier}_annual` : selectedTier;
  const displayPrice = billingCycle === "annual" ? tier.annualPrice : tier.monthlyPrice;

  useEffect(() => {
    if (!localStorage.getItem("accessToken")) {
      router.replace(`/login?next=/subscribe?plan=${planCode}`);
      return;
    }
    fetch(buildApiUrl("/api/plans"))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.razorpayEnabled === "boolean") {
          setRazorpayEnabled(data.razorpayEnabled);
        }
      })
      .catch(() => {});
  }, [planCode, router]);

  useEffect(() => {
    setCheckout(null);
    setQrCode("");
    setReference("");
    setMessage("");
    setError("");
  }, [selectedTier, billingCycle]);

  const payWithRazorpay = async () => {
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error("Could not load Razorpay Checkout. Please check your connection or use UPI QR below.");
      }

      const endpoint = autopay ? "/api/plans/razorpay/subscription" : "/api/plans/razorpay/order";
      const res = await fetch(buildApiUrl(endpoint), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("accessToken")}`,
        },
        body: JSON.stringify({ planCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not start Razorpay payment");
      }

      const rzp = new window.Razorpay({
        key: data.keyId,
        name: "PodLive",
        description: `${tier.name} (${billingCycle === "annual" ? "Annual" : "Monthly"}${autopay ? " · Autopay" : ""})`,
        ...(data.mode === "subscription"
          ? { subscription_id: data.subscriptionId }
          : { order_id: data.razorpayOrderId, amount: data.amountPaise, currency: data.currency || "INR" }),
        theme: { color: "#6366f1" },
        handler: async (response: Record<string, string>) => {
          try {
            const verifyRes = await fetch(buildApiUrl("/api/plans/razorpay/verify"), {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${localStorage.getItem("accessToken")}`,
              },
              body: JSON.stringify({ orderId: data.orderId, ...response }),
            });
            const verifyData = await verifyRes.json();
            if (!verifyRes.ok) {
              throw new Error(verifyData.error || "Payment verification failed");
            }
            setMessage(`${tier.name} is now active! Redirecting to dashboard...`);
            setTimeout(() => router.push("/dashboard"), 1200);
          } catch (err: unknown) {
            setError(err instanceof Error ? err.message : "Verification failed");
          }
        },
      });
      rzp.open();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Razorpay error");
    } finally {
      setLoading(false);
    }
  };

  const createUpiCheckout = async () => {
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(buildApiUrl("/api/plans/checkout"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("accessToken")}`,
        },
        body: JSON.stringify({ planCode }),
      });
      const data = await response.json();
      if (response.ok) {
        setCheckout(data);
        setQrCode(
          await QRCode.toDataURL(data.upiUri, {
            width: 320,
            margin: 2,
            errorCorrectionLevel: "M",
            color: { dark: "#09090b", light: "#ffffff" },
          })
        );
      } else {
        setError(data.error || "Checkout शुरू नहीं हो सका");
      }
    } catch {
      setError("Could not start UPI checkout");
    } finally {
      setLoading(false);
    }
  };

  const submitReference = async () => {
    if (!checkout) return;
    setLoading(true);
    setError("");
    setMessage("");
    const response = await fetch(buildApiUrl(`/api/plans/orders/${checkout.orderId}/reference`), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${localStorage.getItem("accessToken")}`,
      },
      body: JSON.stringify({ upiReference: reference }),
    });
    const data = await response.json();
    if (response.ok) {
      setMessage("Payment reference मिल गया। Verification के बाद plan active होगा।");
    } else {
      setError(data.error || "Reference submit failed");
    }
    setLoading(false);
  };

  return (
    <main className="min-h-screen bg-[#070707] px-4 py-8 text-white">
      <div className="mx-auto max-w-6xl">
        <header className="flex items-center justify-between">
          <Link href="/" className="flex items-center">
            <BrandLogo iconClassName="size-9" textClassName="text-lg" />
          </Link>
          <span className="flex items-center gap-2 text-xs text-zinc-500">
            <LockKeyhole className="size-4" />
            Secure Razorpay &amp; UPI verification
          </span>
        </header>

        <div className="mt-10 text-center">
          <h1 className="text-3xl font-black sm:text-4xl">Choose your PodLive Creator Plan</h1>
          <p className="mt-2 text-sm text-zinc-400">
            Stream live every day and upload large HD videos. Switch monthly or annual anytime.
          </p>

          <div className="mt-6 inline-flex items-center rounded-2xl border border-white/10 bg-white/[0.04] p-1">
            <button
              type="button"
              onClick={() => setBillingCycle("monthly")}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                billingCycle === "monthly" ? "bg-indigo-600 text-white" : "text-zinc-400 hover:text-white"
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle("annual")}
              className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                billingCycle === "annual" ? "bg-indigo-600 text-white" : "text-zinc-400 hover:text-white"
              }`}
            >
              Annual
              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-300">
                2 Months Free
              </span>
            </button>
          </div>
        </div>

        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {(Object.values(TIERS) as TierInfo[]).map((item) => {
            const isSelected = selectedTier === item.key;
            const price = billingCycle === "annual" ? item.annualPrice : item.monthlyPrice;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setSelectedTier(item.key)}
                className={`relative rounded-3xl border p-6 text-left transition ${
                  isSelected
                    ? "border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/50"
                    : "border-white/10 bg-white/[0.03] hover:border-white/25"
                }`}
              >
                {item.popular && (
                  <span className="absolute right-5 top-5 inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
                    <Sparkles className="size-3" /> Popular
                  </span>
                )}
                <p className="text-lg font-black">{item.name}</p>
                <p className="text-xs text-zinc-400">{item.tagline}</p>
                <p className="mt-4 text-4xl font-black">
                  ₹{price}
                  <span className="text-xs font-medium text-zinc-400">
                    {" "}
                    / {billingCycle === "annual" ? "year" : "month"}
                  </span>
                </p>
                <ul className="mt-5 space-y-2.5">
                  {item.features.map((f) => (
                    <li key={f} className="flex items-start gap-2.5 text-xs text-zinc-300">
                      <Check className="mt-0.5 size-4 shrink-0 text-emerald-400" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>

        <div className="mt-8 grid gap-7 lg:grid-cols-[.85fr_1.15fr]">
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-7">
            <p className="text-xs font-black uppercase tracking-[.2em] text-indigo-400">Order Summary</p>
            <h2 className="mt-3 text-2xl font-black">
              {tier.name} ({billingCycle === "annual" ? "Annual" : "Monthly"})
            </h2>
            <p className="mt-2 text-4xl font-black">
              ₹{displayPrice}
              <span className="text-sm font-medium text-zinc-500">
                {" "}
                / {billingCycle === "annual" ? "year" : "month"}
              </span>
            </p>
            <div className="mt-5 space-y-2 rounded-2xl border border-white/10 bg-black/40 p-4 text-xs text-zinc-300">
              <div className="flex justify-between">
                <span>Daily Live Limit</span>
                <strong className="text-white">{tier.liveHours} hours / day</strong>
              </div>
              <div className="flex justify-between">
                <span>Daily Video Uploads</span>
                <strong className="text-white">{tier.dailyUploads} videos / day</strong>
              </div>
              <div className="flex justify-between">
                <span>Max Video File Size</span>
                <strong className="text-white">Up to {tier.maxFileGb} GB</strong>
              </div>
            </div>

            <label className="mt-5 flex cursor-pointer items-center justify-between rounded-2xl border border-white/10 bg-black/40 p-4">
              <div className="flex items-center gap-3">
                <Repeat className="size-5 text-indigo-400" />
                <div>
                  <p className="text-sm font-bold">Enable Autopay</p>
                  <p className="text-xs text-zinc-400">Auto-renew via UPI Autopay or Card (Razorpay)</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={autopay}
                onChange={(e) => setAutopay(e.target.checked)}
                className="size-5 accent-indigo-600"
              />
            </label>
          </section>

          <section className="rounded-3xl border border-white/10 bg-zinc-950 p-7">
            <h2 className="text-xl font-black">Pay with Razorpay or Direct UPI</h2>
            <p className="mt-1.5 text-sm text-zinc-400">
              Instant activation with Razorpay (UPI, UPI Autopay, Cards) or pay via direct UPI QR.
            </p>

            <div className="mt-6 space-y-3">
              <button
                type="button"
                onClick={payWithRazorpay}
                disabled={loading || !razorpayEnabled}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 font-bold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? <Loader2 className="size-4 animate-spin" /> : <CreditCard className="size-4" />}
                {razorpayEnabled
                  ? `Pay ₹${displayPrice} with Razorpay${autopay ? " (Autopay)" : ""}`
                  : "Razorpay (Add RAZORPAY_KEY_ID on server to enable)"}
              </button>

              {!checkout && (
                <button
                  type="button"
                  onClick={createUpiCheckout}
                  disabled={loading}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-white font-black text-black disabled:opacity-50"
                >
                  <QrCode className="size-4" />
                  {`Show ₹${displayPrice} Direct UPI QR`}
                </button>
              )}
            </div>

            {checkout && (
              <div className="mt-6 space-y-5">
                {qrCode && (
                  <div className="rounded-3xl border border-white/10 bg-white p-4 text-center text-black">
                    <div className="mx-auto flex items-center justify-center gap-2 text-xs font-black uppercase tracking-wider text-zinc-600">
                      <QrCode className="size-4" />
                      Scan with any UPI app
                    </div>
                    <Image
                      unoptimized
                      width={320}
                      height={320}
                      src={qrCode}
                      alt={`Pay ₹${displayPrice} UPI QR code`}
                      className="mx-auto mt-2 w-full max-w-[260px]"
                    />
                    <p className="text-2xl font-black">₹{displayPrice}</p>
                    <p className="mt-1 text-xs text-zinc-500">PodLive · Order-specific QR</p>
                  </div>
                )}

                <div className="rounded-2xl border border-white/10 bg-black p-4">
                  <p className="text-xs text-zinc-500">Pay to UPI ID</p>
                  <div className="mt-2 flex items-center gap-2">
                    <code className="min-w-0 flex-1 truncate text-sm text-zinc-200">{checkout.payee}</code>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard.writeText(checkout.payee)}
                      aria-label="Copy UPI ID"
                      className="grid size-9 place-items-center rounded-lg bg-white/10"
                    >
                      <Copy className="size-4" />
                    </button>
                  </div>
                </div>

                <a
                  href={checkout.upiUri}
                  className="flex min-h-12 items-center justify-center rounded-xl bg-emerald-500 font-black text-black"
                >
                  Pay ₹{displayPrice} with UPI app
                </a>

                <div>
                  <label className="text-xs font-bold text-zinc-400">UPI transaction reference / UTR</label>
                  <input
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="Enter payment reference"
                    className="mt-2 w-full rounded-xl border border-white/10 bg-black px-4 py-3 outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={submitReference}
                    disabled={loading || reference.length < 6}
                    className="mt-3 flex min-h-11 w-full items-center justify-center rounded-xl bg-indigo-600 font-bold disabled:opacity-40"
                  >
                    {loading ? <Loader2 className="animate-spin" /> : "Submit for verification"}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <p className="mt-5 rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-300">
                {error}
              </p>
            )}
            {message && (
              <p className="mt-5 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm text-emerald-200">
                {message}
              </p>
            )}

            <p className="mt-6 text-[11px] leading-5 text-zinc-600">
              Never share your UPI PIN or OTP. Razorpay activates instantly; direct UPI activates after verification.
            </p>
            <a
              href="mailto:yadavamiteshkumar11@gmail.com?subject=PodLive%20Payment%20Support"
              className="mt-3 block text-xs font-semibold text-sky-400 hover:text-sky-300"
            >
              Payment issue? Email yadavamiteshkumar11@gmail.com
            </a>
          </section>
        </div>
      </div>
    </main>
  );
}

export default function SubscribePage() {
  return (
    <Suspense
      fallback={
        <main className="grid min-h-screen place-items-center bg-[#070707] text-white">
          <Loader2 className="size-8 animate-spin text-red-500" />
        </main>
      }
    >
      <SubscribeContent />
    </Suspense>
  );
}
