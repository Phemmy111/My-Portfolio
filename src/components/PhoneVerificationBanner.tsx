"use client";

import React, { useState } from "react";
import { Phone, ShieldCheck, Loader2, CheckCircle2 } from "lucide-react";

interface PhoneVerificationBannerProps {
  workspaceSlug: string;
  currentPhone?: string | null;
  onVerified?: (verifiedPhone: string) => void;
}

export default function PhoneVerificationBanner({
  workspaceSlug,
  currentPhone,
  onVerified,
}: PhoneVerificationBannerProps) {
  const cleanCurrent = (currentPhone || "").replace(/\D/g, "");
  const needsPhone = !cleanCurrent || cleanCurrent === "0000000000" || cleanCurrent.length < 7;

  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "otp" | "done">("phone");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  if (!needsPhone && step !== "done") return null;

  if (step === "done") {
    return (
      <div className="mx-4 mt-4 mb-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-emerald-700 dark:text-emerald-300 flex items-center gap-2.5 text-sm">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>WhatsApp phone number verified and linked to your workspace!</span>
      </div>
    );
  }

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 7) {
      setError("Please enter a valid WhatsApp phone number.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: digits, purpose: "verify_phone" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Could not send verification code.");
      } else {
        setStep("otp");
        setMessage(data?.message || "6-digit verification code sent via WhatsApp.");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const digits = phone.replace(/\D/g, "");
    if (code.trim().length < 4) {
      setError("Enter the 6-digit code sent to your WhatsApp.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: digits,
          code: code.trim(),
          workspaceSlug,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Invalid or expired verification code.");
      } else {
        setStep("done");
        onVerified?.(digits);
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-4 mt-4 mb-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
            {step === "phone" ? <Phone className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
          </div>
          <div>
            <p className="font-semibold text-foreground">
              Verify your WhatsApp phone number
            </p>
            <p className="text-xs text-muted-foreground">
              Your workspace was created using your Obey Store email. Add and verify your WhatsApp number with OTP to unlock full messaging.
            </p>
          </div>
        </div>

        {step === "phone" ? (
          <form onSubmit={handleSendOtp} className="flex items-center gap-2 shrink-0">
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 08012345678"
              className="px-3 py-2 rounded-lg border border-border bg-background text-xs w-44"
              required
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Send OTP
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="flex items-center gap-2 shrink-0">
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="6-digit OTP"
              maxLength={6}
              className="px-3 py-2 rounded-lg border border-border bg-background text-xs w-28 tracking-widest text-center"
              required
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Verify
            </button>
            <button
              type="button"
              onClick={() => {
                setStep("phone");
                setCode("");
                setError(null);
              }}
              className="text-xs underline text-muted-foreground hover:text-foreground"
            >
              Change
            </button>
          </form>
        )}
      </div>

      {message && <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-300">{message}</p>}
      {error && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
