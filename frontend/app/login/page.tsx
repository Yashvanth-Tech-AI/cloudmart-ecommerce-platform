"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  Zap,
  Cpu,
  AlertCircle,
  ArrowLeft,
} from "lucide-react";
import { apiFetch } from "@/services/api";
import { useAuth } from "@/hooks/useAuth";
import { TiltCard } from "@/components/TiltCard";

function LoginFormInner() {
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/";
  const { refreshUser } = useAuth();

  const [mode, setMode] = useState<"login" | "forgot" | "reset">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), password }),
      });
      await refreshUser();
      const target = nextPath.startsWith("/") ? nextPath : "/";
      window.location.assign(target);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string }>("/api/bff/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: email.trim() }),
      });
      setMessage(res.message);
      setMode("reset");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      await apiFetch("/api/bff/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token: resetToken.trim(), new_password: newPassword }),
      });
      setMessage("Password updated. You may now sign in.");
      setMode("login");
      setPassword("");
      setNewPassword("");
      setResetToken("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (nextMode: "login" | "forgot" | "reset") => {
    setError(null);
    setMessage(null);
    setMode(nextMode);
  };

  return (
    <div className="relative min-h-[calc(100vh-8rem)] overflow-hidden bg-gradient-to-br from-slate-100 via-gray-50 to-slate-100 dark:from-[#0B1120] dark:via-[#0F172A] dark:to-[#0B1120] py-10 px-4 sm:px-6 lg:px-8 flex items-center">
      {/* Ambient Floating Orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 h-96 w-96 rounded-full bg-amber-400/20 dark:bg-amber-500/15 blur-3xl animate-float-orb"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -right-24 h-[28rem] w-[28rem] rounded-full bg-sky-500/20 dark:bg-sky-500/15 blur-3xl animate-float-orb"
        style={{ animationDelay: "2.2s" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-72 w-72 rounded-full bg-indigo-500/10 dark:bg-indigo-500/10 blur-3xl"
      />

      <div className="relative z-10 max-w-6xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Column: 3D Interactive Showcase */}
        <div className="lg:col-span-6 space-y-6 animate-slide-up">
          <TiltCard
            maxTilt={7}
            className="rounded-3xl bg-gradient-to-br from-[#0F172A] via-[#172554] to-[#0B132B] text-white p-8 sm:p-10 shadow-2xl border border-white/10 overflow-hidden"
          >
            {/* Subtle glowing radial highlights */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-20 -right-20 h-64 w-64 rounded-full bg-brand-amber/25 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-sky-400/20 blur-3xl"
            />

            <div className="relative z-10">
              {/* Top Pill */}
              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 backdrop-blur-md border border-white/15 px-3.5 py-1.5 text-xs font-semibold text-amber-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                Zero-Trust Auth Gateway
              </div>

              <h2 className="mt-6 text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight text-white">
                Welcome back to{" "}
                <span className="bg-gradient-to-r from-amber-300 via-brand-amber to-orange-400 bg-clip-text text-transparent">
                  CloudMart
                </span>
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed max-w-md">
                Sign in to access your synced shopping cart, instant 1-click Buy Now checkout, real-time order tracking, and saved delivery addresses.
              </p>

              {/* Feature Highlights */}
              <div className="mt-8 space-y-4">
                <div className="flex items-start gap-3.5 rounded-2xl bg-white/[0.06] border border-white/10 p-4 backdrop-blur-sm">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-lg">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">RS256 HttpOnly Session Security</h3>
                    <p className="mt-0.5 text-xs text-slate-300">
                      Passwords hashed with Argon2id; JWT access &amp; rotating refresh tokens stay locked in HttpOnly cookies.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3.5 rounded-2xl bg-white/[0.06] border border-white/10 p-4 backdrop-blur-sm">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 text-white shadow-lg">
                    <Zap className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">Express Checkout &amp; Saga Rollback</h3>
                    <p className="mt-0.5 text-xs text-slate-300">
                      Atomic inventory locks, idempotent payments, and automatic stock release on failed transactions.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3.5 rounded-2xl bg-white/[0.06] border border-white/10 p-4 backdrop-blur-sm">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-500 text-slate-950 shadow-lg">
                    <Cpu className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">136+ Curated Flagship Electronics</h3>
                    <p className="mt-0.5 text-xs text-slate-300">
                      Spanning 10 departments from laptops &amp; gaming rigs to OLED TVs, drones, and smart home gear.
                    </p>
                  </div>
                </div>
              </div>

              {/* Bottom Telemetry Strip */}
              <div className="mt-8 pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-[11px] font-medium text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                  8 Independent Microservices
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  PostgreSQL 16 HA Ready
                </span>
              </div>
            </div>
          </TiltCard>
        </div>

        {/* Right Column: Elevated Glassmorphic Auth Card */}
        <div className="lg:col-span-6 w-full max-w-lg mx-auto animate-slide-up" style={{ animationDelay: "90ms" }}>
          <div className="relative rounded-3xl bg-white/95 dark:bg-slate-900/90 backdrop-blur-xl border border-gray-200/90 dark:border-slate-700/80 shadow-2xl p-7 sm:p-10">
            {/* Top Segmented Switcher */}
            <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/90 border border-gray-200/80 dark:border-slate-700/80 mb-7">
              <div className="py-2.5 text-center rounded-xl bg-white dark:bg-slate-900 shadow-sm text-xs sm:text-sm font-bold text-gray-900 dark:text-white border border-gray-200/70 dark:border-slate-700">
                Sign In
              </div>
              <Link
                href="/register"
                className="py-2.5 text-center rounded-xl text-xs sm:text-sm font-semibold text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white transition"
              >
                Create Account
              </Link>
            </div>

            {/* Header */}
            <div className="mb-6">
              {mode !== "login" && (
                <button
                  type="button"
                  onClick={() => switchMode("login")}
                  className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-teal hover:underline"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Sign In
                </button>
              )}
              <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-white tracking-tight">
                {mode === "login"
                  ? "Sign in to your account"
                  : mode === "forgot"
                    ? "Recover your password"
                    : "Set a new password"}
              </h1>
              <p className="mt-1.5 text-xs sm:text-sm text-gray-500 dark:text-slate-400">
                {mode === "login"
                  ? "Enter your credentials below to continue shopping."
                  : mode === "forgot"
                    ? "We will generate a one-time recovery token for your account."
                    : "Enter your recovery token and choose a strong new password."}
              </p>
            </div>

            {/* Alerts */}
            {error && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/40 p-3.5 text-xs sm:text-sm text-rose-700 dark:text-rose-200 animate-error-shake"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-500" />
                <span>{error}</span>
              </div>
            )}
            {message && (
              <div
                role="status"
                className="mb-5 flex items-start gap-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-500/40 p-3.5 text-xs sm:text-sm text-emerald-800 dark:text-emerald-200"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-500" />
                <span>{message}</span>
              </div>
            )}

            {/* Sign In Form */}
            {mode === "login" && (
              <form onSubmit={handleLogin} className="space-y-5">
                <div>
                  <label htmlFor="login-email" className="block text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400 mb-2">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                    <input
                      id="login-email"
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-950/80 pl-10 pr-4 py-3 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-amber/70 focus:border-brand-amber transition"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-center mb-2">
                    <label htmlFor="login-password" className="text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => switchMode("forgot")}
                      className="text-xs font-semibold text-brand-teal hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                    <input
                      id="login-password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      placeholder="Enter your password"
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
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="group relative w-full overflow-hidden rounded-xl bg-gradient-to-r from-brand-amber via-amber-400 to-orange-500 hover:from-amber-400 hover:to-orange-500 text-slate-950 font-extrabold text-sm py-3.5 px-5 shadow-lg shadow-amber-500/25 hover:shadow-amber-500/40 transition-all duration-200 active:scale-[0.99] disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Signing In...
                    </>
                  ) : (
                    <>
                      <span>Sign In</span>
                      <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                    </>
                  )}
                </button>
              </form>
            )}

            {/* Forgot Password Form */}
            {mode === "forgot" && (
              <form onSubmit={handleForgot} className="space-y-5">
                <div>
                  <label htmlFor="forgot-email" className="block text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400 mb-2">
                    Account Email
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                    <input
                      id="forgot-email"
                      type="email"
                      required
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-950/80 pl-10 pr-4 py-3 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-amber/70 focus:border-brand-amber transition"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-gradient-to-r from-brand-amber via-amber-400 to-orange-500 text-slate-950 font-extrabold text-sm py-3.5 shadow-lg shadow-amber-500/25 transition disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Sending Instructions...
                    </>
                  ) : (
                    "Send Reset Instructions"
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => switchMode("reset")}
                  className="w-full text-center text-xs font-semibold text-brand-teal hover:underline"
                >
                  Already have a reset token? Enter it here
                </button>
              </form>
            )}

            {/* Reset Password Form */}
            {mode === "reset" && (
              <form onSubmit={handleReset} className="space-y-5">
                <div>
                  <label htmlFor="reset-token" className="block text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400 mb-2">
                    Reset Token
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                    <input
                      id="reset-token"
                      type="text"
                      required
                      placeholder="Paste your one-time token"
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      className="w-full rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-950/80 pl-10 pr-4 py-3 text-sm font-mono text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-amber/70 focus:border-brand-amber transition"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="reset-new-password" className="block text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-slate-400 mb-2">
                    New Password
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                    <input
                      id="reset-new-password"
                      type={showNewPassword ? "text" : "password"}
                      required
                      placeholder="Min 8 chars, upper, lower & number"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-950/80 pl-10 pr-11 py-3 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-amber/70 focus:border-brand-amber transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-slate-200 transition"
                    >
                      {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-gradient-to-r from-brand-amber via-amber-400 to-orange-500 text-slate-950 font-extrabold text-sm py-3.5 shadow-lg shadow-amber-500/25 transition disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Updating Password...
                    </>
                  ) : (
                    "Update Password"
                  )}
                </button>
              </form>
            )}

            {/* Security Trust Footer */}
            <div className="mt-7 pt-6 border-t border-gray-200/80 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-medium text-gray-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 border border-gray-200/70 dark:border-slate-700">
                  <ShieldCheck className="h-3 w-3 text-emerald-500" />
                  HttpOnly Cookies
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 border border-gray-200/70 dark:border-slate-700">
                  <Lock className="h-3 w-3 text-sky-500" />
                  Argon2id Hashing
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 border border-gray-200/70 dark:border-slate-700">
                  <Zap className="h-3 w-3 text-amber-500" />
                  Brute-Force Protected
                </span>
              </div>

              <p className="mt-5 text-center text-xs text-gray-600 dark:text-slate-400">
                New to CloudMart?{" "}
                <Link href="/register" className="text-brand-teal font-bold hover:underline">
                  Create your free account
                </Link>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[60vh] flex items-center justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-brand-amber" />
        </div>
      }
    >
      <LoginFormInner />
    </Suspense>
  );
}
