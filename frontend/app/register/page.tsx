"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  PackageCheck,
  ShieldCheck,
  Sparkles,
  Truck,
  User,
} from "lucide-react";
import { apiFetch } from "@/services/api";
import { useAuth } from "@/hooks/useAuth";
import { TiltCard } from "@/components/TiltCard";

export default function RegisterPage() {
  const { refreshUser } = useAuth();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const checks = useMemo(
    () => ({
      length: password.length >= 8,
      upper: /[A-Z]/.test(password),
      lower: /[a-z]/.test(password),
      number: /\d/.test(password),
    }),
    [password]
  );

  const strengthScore = useMemo(() => {
    return Object.values(checks).filter(Boolean).length;
  }, [checks]);

  const strengthMeta = useMemo(() => {
    if (!password) return { label: "Enter a password", color: "text-gray-400", bar: "bg-gray-200 dark:bg-slate-700" };
    if (strengthScore <= 1) return { label: "Weak", color: "text-rose-500", bar: "bg-rose-500" };
    if (strengthScore === 2) return { label: "Fair", color: "text-amber-500", bar: "bg-amber-500" };
    if (strengthScore === 3) return { label: "Good", color: "text-sky-500", bar: "bg-sky-500" };
    return { label: "Strong", color: "text-emerald-500", bar: "bg-emerald-500" };
  }, [password, strengthScore]);

  const passwordsMatch = confirm.length > 0 && password === confirm;
  const passwordsMismatch = confirm.length > 0 && password !== confirm;

  const previewName = `${firstName.trim()} ${lastName.trim()}`.trim() || "New CloudMart Member";
  const previewInitials =
    `${firstName.trim()[0] || "C"}${lastName.trim()[0] || "M"}`.toUpperCase();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    if (!checks.length || !checks.upper || !checks.lower || !checks.number) {
      setError("Password must be at least 8 characters and include uppercase, lowercase, and a number.");
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          email: email.trim(),
          password,
        }),
      });
      await refreshUser();
      window.location.assign("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-[calc(100vh-8rem)] overflow-hidden bg-gradient-to-br from-slate-100 via-gray-50 to-slate-100 dark:from-[#0B1120] dark:via-[#0F172A] dark:to-[#0B1120] py-10 px-4 sm:px-6 lg:px-8 flex items-center">
      {/* Ambient Floating Orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 h-96 w-96 rounded-full bg-brand-amber/20 dark:bg-amber-500/15 blur-3xl animate-float-orb"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-24 h-[28rem] w-[28rem] rounded-full bg-emerald-500/15 dark:bg-emerald-500/10 blur-3xl animate-float-orb"
        style={{ animationDelay: "1.8s" }}
      />

      <div className="relative z-10 max-w-6xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Column: Live 3D Member Pass + Perks Showcase */}
        <div className="lg:col-span-5 space-y-6 animate-slide-up">
          {/* Interactive Live-Updating 3D Member Card */}
          <TiltCard
            maxTilt={10}
            className="rounded-3xl bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#0C1938] text-white p-7 shadow-2xl border border-white/15 overflow-hidden"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-amber-400/25 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-16 -left-12 h-48 w-48 rounded-full bg-sky-500/20 blur-3xl"
            />

            <div className="relative z-10">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-amber-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  CloudMart Member Pass
                </span>
                <span className="rounded-full bg-emerald-400/20 border border-emerald-400/30 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  RS256 Verified
                </span>
              </div>

              <div className="mt-7 flex items-center gap-4">
                <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-brand-amber to-orange-500 text-slate-950 font-black text-xl flex items-center justify-center shadow-lg shadow-amber-500/30 shrink-0">
                  {previewInitials}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Cardholder</p>
                  <p className="text-lg font-extrabold text-white truncate">{previewName}</p>
                  <p className="text-xs text-slate-300 truncate">{email.trim() || "your.email@example.com"}</p>
                </div>
              </div>

              <div className="mt-7 pt-5 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-300">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">Tier Status</p>
                  <p className="font-bold text-amber-300">Prime Electronics Access</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">Protection</p>
                  <p className="font-bold text-white">Argon2id + TLS</p>
                </div>
              </div>
            </div>
          </TiltCard>

          {/* Membership Perks */}
          <div className="rounded-3xl bg-white/90 dark:bg-slate-900/85 backdrop-blur-xl border border-gray-200/90 dark:border-slate-700/80 p-6 shadow-xl space-y-4">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-gray-900 dark:text-white">
              Included with Your Free Account
            </h2>

            <div className="space-y-3.5">
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-xl bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <Truck className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white">Free Express Shipping</p>
                  <p className="text-xs text-gray-500 dark:text-slate-400">Unlocked automatically on orders over $100 with live tracking.</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-xl bg-sky-100 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
                  <PackageCheck className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white">Saved Cart &amp; Multi-Address Book</p>
                  <p className="text-xs text-gray-500 dark:text-slate-400">Persist items across devices and breeze through 1-click Buy Now.</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <CreditCard className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white">Zero-Card-Storage Checkout</p>
                  <p className="text-xs text-gray-500 dark:text-slate-400">PCI-safe payment gateway with idempotency keys &amp; instant refund flows.</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Registration Form Card */}
        <div className="lg:col-span-7 w-full animate-slide-up" style={{ animationDelay: "90ms" }}>
          <div className="rounded-3xl bg-white/95 dark:bg-slate-900/90 backdrop-blur-xl border border-gray-200/90 dark:border-slate-700/80 shadow-2xl p-7 sm:p-10">
            {/* Top Segmented Switcher */}
            <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/90 border border-gray-200/80 dark:border-slate-700/80 mb-7">
              <Link
                href="/login"
                className="py-2.5 text-center rounded-xl text-xs sm:text-sm font-semibold text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white transition"
              >
                Sign In
              </Link>
              <div className="py-2.5 text-center rounded-xl bg-white dark:bg-slate-900 shadow-sm text-xs sm:text-sm font-bold text-gray-900 dark:text-white border border-gray-200/70 dark:border-slate-700">
                Create Account
              </div>
            </div>

            <div className="mb-6">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-white tracking-tight">
                Create your CloudMart account
              </h1>
              <p className="mt-1.5 text-xs sm:text-sm text-gray-500 dark:text-slate-400">
                Secured with Argon2id hashing &amp; HttpOnly RS256 sessions.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/40 p-3.5 text-xs sm:text-sm text-rose-700 dark:text-rose-200 animate-error-shake"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-500" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-first" className="block text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400 mb-1.5">
                    First Name
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                    <input
                      id="reg-first"
                      type="text"
                      required
                      autoComplete="given-name"
                      placeholder="Alex"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="w-full rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-950/80 pl-10 pr-4 py-3 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-amber/70 focus:border-brand-amber transition"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-last" className="block text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400 mb-1.5">
                    Last Name
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                    <input
                      id="reg-last"
                      type="text"
                      required
                      autoComplete="family-name"
                      placeholder="Morgan"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="w-full rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-950/80 pl-10 pr-4 py-3 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-amber/70 focus:border-brand-amber transition"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="reg-email" className="block text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400 mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <input
                    id="reg-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="alex.morgan@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-950/80 pl-10 pr-4 py-3 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-amber/70 focus:border-brand-amber transition"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="reg-password" className="text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400">
                    Password
                  </label>
                  <span className={`text-[11px] font-bold ${strengthMeta.color}`}>
                    {strengthMeta.label}
                  </span>
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <input
                    id="reg-password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="new-password"
                    placeholder="Create a strong password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-950/80 pl-10 pr-11 py-3 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-amber/70 focus:border-brand-amber transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-slate-200 transition"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                {/* Live Password Strength Bars */}
                <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                  {[1, 2, 3, 4].map((step) => (
                    <div
                      key={step}
                      className={`h-1.5 rounded-full transition-all duration-300 ${
                        strengthScore >= step ? strengthMeta.bar : "bg-gray-200 dark:bg-slate-700"
                      }`}
                    />
                  ))}
                </div>

                {/* Live Requirement Pills */}
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {[
                    { ok: checks.length, label: "8+ chars" },
                    { ok: checks.upper, label: "Uppercase" },
                    { ok: checks.lower, label: "Lowercase" },
                    { ok: checks.number, label: "Number" },
                  ].map((rule) => (
                    <span
                      key={rule.label}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border transition-colors ${
                        rule.ok
                          ? "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300"
                          : "bg-slate-50 dark:bg-slate-800/80 border-gray-200 dark:border-slate-700 text-gray-500 dark:text-slate-400"
                      }`}
                    >
                      <Check className={`h-3 w-3 ${rule.ok ? "opacity-100" : "opacity-30"}`} />
                      {rule.label}
                    </span>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="reg-confirm" className="text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400">
                    Confirm Password
                  </label>
                  {passwordsMatch && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Passwords match
                    </span>
                  )}
                  {passwordsMismatch && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400">
                      <AlertCircle className="h-3.5 w-3.5" />
                      Does not match
                    </span>
                  )}
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <input
                    id="reg-confirm"
                    type={showConfirm ? "text" : "password"}
                    required
                    autoComplete="new-password"
                    placeholder="Re-enter your password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    className={`w-full rounded-xl border bg-white dark:bg-slate-950/80 pl-10 pr-11 py-3 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 transition ${
                      passwordsMismatch
                        ? "border-rose-400 focus:ring-rose-400/50 focus:border-rose-500"
                        : passwordsMatch
                          ? "border-emerald-400 focus:ring-emerald-400/50 focus:border-emerald-500"
                          : "border-gray-300 dark:border-slate-700 focus:ring-brand-amber/70 focus:border-brand-amber"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((prev) => !prev)}
                    aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-slate-200 transition"
                  >
                    {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="group mt-2 w-full rounded-xl bg-gradient-to-r from-brand-amber via-amber-400 to-orange-500 hover:from-amber-400 hover:to-orange-500 text-slate-950 font-extrabold text-sm py-3.5 px-5 shadow-lg shadow-amber-500/25 hover:shadow-amber-500/40 transition-all duration-200 active:scale-[0.99] disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Creating Your Account...
                  </>
                ) : (
                  <>
                    <span>Create Account</span>
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </>
                )}
              </button>
            </form>

            <div className="mt-6 pt-5 border-t border-gray-200/80 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-gray-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                Zero-trust cookie sessions enabled
              </span>
              <p>
                Already have an account?{" "}
                <Link href="/login" className="text-brand-teal font-bold hover:underline">
                  Sign in
                </Link>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
