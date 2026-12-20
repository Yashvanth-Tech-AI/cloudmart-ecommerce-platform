"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Check,
  Copy,
  Mail,
  Package,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Truck,
} from "lucide-react";
import { apiFetch } from "@/services/api";
import { formatMoney, type Order } from "@/types";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  rotation: number;
  vRot: number;
  shape: "star" | "sparkle" | "ribbon";
  alpha: number;
  decay: number;
  gravity: number;
  twinklePhase: number;
}

const CELEBRATION_COLORS = [
  "#FF9900", // Brand Amber
  "#FACC15", // Gold Star
  "#10B981", // Emerald
  "#38BDF8", // Sky
  "#F43F5E", // Rose
  "#A855F7", // Violet
  "#FFFFFF", // Sparkle White
];

function drawFivePointStar(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const outerAngle = (i * 2 * Math.PI) / 5 - Math.PI / 2;
    const innerAngle = outerAngle + Math.PI / 5;
    if (i === 0) ctx.moveTo(Math.cos(outerAngle) * r, Math.sin(outerAngle) * r);
    else ctx.lineTo(Math.cos(outerAngle) * r, Math.sin(outerAngle) * r);
    ctx.lineTo(Math.cos(innerAngle) * (r * 0.45), Math.sin(innerAngle) * (r * 0.45));
  }
  ctx.closePath();
  ctx.fill();
}

function drawFourPointSparkle(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const mid = a + Math.PI / 4;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.lineTo(Math.cos(mid) * (r * 0.25), Math.sin(mid) * (r * 0.25));
  }
  ctx.closePath();
  ctx.fill();
}

function CelebrationCanvas({ triggerKey }: { triggerKey: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const particles: Particle[] = [];
    const w = () => window.innerWidth;
    const h = () => window.innerHeight;

    const spawnBurst = (originX: number, originY: number, count: number, spread = Math.PI * 2, baseAngle = -Math.PI / 2) => {
      for (let i = 0; i < count; i++) {
        const angle = baseAngle + (Math.random() - 0.5) * spread;
        const speed = 4 + Math.random() * 10;
        const shapes: Particle["shape"][] = ["star", "star", "sparkle", "ribbon"];
        particles.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 2,
          size: 5 + Math.random() * 8,
          color: CELEBRATION_COLORS[Math.floor(Math.random() * CELEBRATION_COLORS.length)],
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.18,
          shape: shapes[Math.floor(Math.random() * shapes.length)],
          alpha: 1,
          decay: 0.0045 + Math.random() * 0.005,
          gravity: 0.14 + Math.random() * 0.08,
          twinklePhase: Math.random() * Math.PI * 2,
        });
      }
    };

    const spawnSprinkle = (count: number) => {
      for (let i = 0; i < count; i++) {
        const shapes: Particle["shape"][] = ["star", "sparkle", "star", "ribbon"];
        particles.push({
          x: Math.random() * w(),
          y: -10 - Math.random() * 120,
          vx: (Math.random() - 0.5) * 2.2,
          vy: 1.8 + Math.random() * 3.2,
          size: 5 + Math.random() * 7,
          color: CELEBRATION_COLORS[Math.floor(Math.random() * CELEBRATION_COLORS.length)],
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.12,
          shape: shapes[Math.floor(Math.random() * shapes.length)],
          alpha: 1,
          decay: 0.0032 + Math.random() * 0.003,
          gravity: 0.03,
          twinklePhase: Math.random() * Math.PI * 2,
        });
      }
    };

    // Wave 1: Side cannons + center star burst
    spawnBurst(w() * 0.15, h() * 0.55, 45, 1.1, -Math.PI / 3);
    spawnBurst(w() * 0.85, h() * 0.55, 45, 1.1, (-2 * Math.PI) / 3);
    spawnBurst(w() * 0.5, h() * 0.28, 55, Math.PI * 2, 0);
    spawnSprinkle(45);

    // Wave 2: Gentle star sprinkle shower
    const t1 = window.setTimeout(() => spawnSprinkle(40), 750);
    const t2 = window.setTimeout(() => {
      spawnBurst(w() * 0.25, h() * 0.35, 30, Math.PI * 2, 0);
      spawnBurst(w() * 0.75, h() * 0.35, 30, Math.PI * 2, 0);
    }, 1450);

    let frame = 0;
    const render = () => {
      frame++;
      ctx.clearRect(0, 0, w(), h());

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += p.gravity;
        p.vx *= 0.992;
        p.rotation += p.vRot;
        p.alpha -= p.decay;

        if (p.alpha <= 0 || p.y > h() + 40) {
          particles.splice(i, 1);
          continue;
        }

        const twinkle = 0.65 + 0.35 * Math.sin(frame * 0.18 + p.twinklePhase);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha * twinkle));
        ctx.fillStyle = p.color;

        if (p.shape === "star") {
          drawFivePointStar(ctx, p.size);
        } else if (p.shape === "sparkle") {
          drawFourPointSparkle(ctx, p.size * 1.15);
        } else {
          ctx.fillRect(-p.size * 0.7, -p.size * 0.3, p.size * 1.4, p.size * 0.55);
        }
        ctx.restore();
      }

      if (particles.length > 0 || frame < 140) {
        animId = window.requestAnimationFrame(render);
      }
    };

    animId = window.requestAnimationFrame(render);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
    };
  }, [triggerKey]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-50"
    />
  );
}

function FailureEmberCanvas({ triggerKey }: { triggerKey: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const colors = ["#F43F5E", "#FB7185", "#F59E0B", "#EF4444", "#FDA4AF"];
    const w = () => window.innerWidth;
    const h = () => window.innerHeight;

    interface Ember {
      x: number;
      y: number;
      vx: number;
      vy: number;
      size: number;
      rot: number;
      vRot: number;
      color: string;
      alpha: number;
      decay: number;
      kind: "cross" | "shard";
    }

    const embers: Ember[] = [];
    const spawnShockwave = (ox: number, oy: number, count: number) => {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 2.5 + Math.random() * 6.5;
        embers.push({
          x: ox,
          y: oy,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 1.5,
          size: 4 + Math.random() * 5,
          rot: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 0.14,
          color: colors[Math.floor(Math.random() * colors.length)],
          alpha: 0.9,
          decay: 0.008 + Math.random() * 0.007,
          kind: Math.random() > 0.45 ? "cross" : "shard",
        });
      }
    };

    spawnShockwave(w() * 0.5, h() * 0.28, 48);
    const t1 = window.setTimeout(() => spawnShockwave(w() * 0.5, h() * 0.28, 24), 520);

    const render = () => {
      ctx.clearRect(0, 0, w(), h());
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i];
        e.x += e.vx;
        e.y += e.vy;
        e.vy += 0.12;
        e.vx *= 0.985;
        e.rot += e.vRot;
        e.alpha -= e.decay;
        if (e.alpha <= 0 || e.y > h() + 30) {
          embers.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.rotate(e.rot);
        ctx.globalAlpha = Math.max(0, e.alpha);
        if (e.kind === "cross") {
          ctx.strokeStyle = e.color;
          ctx.lineWidth = 2;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(-e.size * 0.6, -e.size * 0.6);
          ctx.lineTo(e.size * 0.6, e.size * 0.6);
          ctx.moveTo(e.size * 0.6, -e.size * 0.6);
          ctx.lineTo(-e.size * 0.6, e.size * 0.6);
          ctx.stroke();
        } else {
          ctx.fillStyle = e.color;
          ctx.beginPath();
          ctx.moveTo(0, -e.size);
          ctx.lineTo(e.size * 0.7, 0);
          ctx.lineTo(0, e.size);
          ctx.lineTo(-e.size * 0.7, 0);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
      if (embers.length > 0) {
        animId = window.requestAnimationFrame(render);
      }
    };
    animId = window.requestAnimationFrame(render);

    return () => {
      window.clearTimeout(t1);
      window.cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
    };
  }, [triggerKey]);

  return <canvas ref={canvasRef} aria-hidden="true" className="fixed inset-0 pointer-events-none z-50" />;
}

function PaymentResultInner() {
  const sp = useSearchParams();
  const status = sp.get("status") || "success";
  const orderId = sp.get("order_id");
  const orderNumber = sp.get("order_number");
  const reason = sp.get("reason");
  const code = sp.get("code");

  const ok = status === "success";
  const [order, setOrder] = useState<Order | null>(null);
  const [copied, setCopied] = useState(false);
  const [burstCount, setBurstCount] = useState(1);

  useEffect(() => {
    if (ok && orderId) {
      apiFetch<Order>(`/api/bff/orders/${orderId}`)
        .then(setOrder)
        .catch(() => null);
    }
  }, [ok, orderId]);

  const copyOrderNumber = useCallback(() => {
    const val = order?.order_number || orderNumber;
    if (!val || typeof navigator === "undefined") return;
    navigator.clipboard?.writeText(val).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  }, [order?.order_number, orderNumber]);

  const estDelivery = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  if (!ok) {
    return (
      <div className="relative overflow-hidden">
        <FailureEmberCanvas triggerKey={burstCount} />

        <div className="max-w-2xl mx-auto px-4 py-10 space-y-6">
          {/* Animated Failure Hero Banner */}
          <div
            key={burstCount}
            className="animate-error-shake relative overflow-hidden rounded-3xl bg-gradient-to-br from-rose-700 via-red-700 to-brand-navy text-white shadow-xl border border-rose-400/30 p-8 sm:p-10 text-center"
          >
            {/* Subtle shimmer sweep */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <div className="animate-shimmer absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/10 to-transparent" />
            </div>

            {/* Floating Warning Accents */}
            <AlertTriangle className="animate-twinkle absolute top-6 left-8 w-5 h-5 text-amber-300 opacity-75" />
            <AlertTriangle
              className="animate-twinkle absolute bottom-8 right-10 w-5 h-5 text-rose-200 opacity-75"
              style={{ animationDelay: "0.7s" }}
            />

            {/* Top Warning Ribbon Pill */}
            <div className="relative inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/15 backdrop-blur-sm border border-white/25 text-xs font-bold tracking-wider uppercase text-rose-100 mb-6">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-300" />
              Order Not Completed · Payment Declined
            </div>

            {/* Animated Self-Drawing Red Cross Badge */}
            <div className="relative mx-auto w-24 h-24 flex items-center justify-center mb-5">
              <div className="animate-pulse-ring absolute inset-0 rounded-full bg-rose-400/40" />
              <div className="animate-pop-spring relative w-24 h-24 rounded-full !bg-white shadow-lg flex items-center justify-center">
                <svg viewBox="0 0 88 88" className="w-20 h-20" fill="none">
                  <circle
                    cx="44"
                    cy="44"
                    r="38"
                    stroke="#E11D48"
                    strokeWidth="5"
                    strokeLinecap="round"
                    className="animate-check-circle"
                  />
                  <path
                    d="M30 30L58 58"
                    stroke="#E11D48"
                    strokeWidth="6"
                    strokeLinecap="round"
                    className="animate-cross-line-1"
                  />
                  <path
                    d="M58 30L30 58"
                    stroke="#E11D48"
                    strokeWidth="6"
                    strokeLinecap="round"
                    className="animate-cross-line-2"
                  />
                </svg>
              </div>
            </div>

            <h1 className="relative text-3xl sm:text-4xl font-extrabold tracking-tight">
              Order Payment Failed
            </h1>
            <p className="relative text-sm sm:text-base text-rose-100/90 mt-2 max-w-lg mx-auto">
              {reason || "The payment provider declined this transaction. No money was charged."}
            </p>

            {/* Error Code + Replay */}
            <div className="relative mt-6 flex flex-wrap items-center justify-center gap-3">
              {code && (
                <span className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-navy/60 border border-white/20 font-mono text-xs text-rose-100">
                  <span className="text-rose-300 uppercase">Code:</span>
                  <strong className="text-white">{code}</strong>
                </span>
              )}
              <button
                type="button"
                onClick={() => setBurstCount((c) => c + 1)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-rose-100 text-xs font-semibold transition"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Replay Animation
              </button>
            </div>
          </div>

          {/* Animated Saga Compensation Timeline Card */}
          <div className="animate-slide-up bg-white rounded-2xl border border-amber-200 shadow-sm p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 font-bold text-gray-900">
                <RotateCcw className="w-5 h-5 text-amber-600" />
                Automatic Saga Rollback Completed
              </div>
              <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold">
                Stock Restored
              </span>
            </div>

            <ol className="space-y-3 text-xs sm:text-sm">
              <li className="flex items-start gap-3">
                <span className="mt-0.5 w-5 h-5 rounded-full bg-gray-100 text-gray-600 font-bold text-xs flex items-center justify-center shrink-0">
                  1
                </span>
                <div>
                  <div className="font-semibold text-gray-800">Inventory Temporarily Reserved</div>
                  <div className="text-xs text-gray-500">Order Service locked stock atomically via Inventory Service.</div>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <span className="mt-0.5 w-5 h-5 rounded-full bg-rose-100 text-rose-700 font-bold text-xs flex items-center justify-center shrink-0">
                  ✕
                </span>
                <div>
                  <div className="font-semibold text-rose-700">Payment Declined by Provider</div>
                  <div className="text-xs text-gray-500">
                    {reason || "Payment authorization returned FAILED; transaction aborted safely."}
                  </div>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <span className="mt-0.5 w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 font-bold text-xs flex items-center justify-center shrink-0">
                  ✓
                </span>
                <div>
                  <div className="font-semibold text-emerald-800">Compensating Inventory Release Executed</div>
                  <div className="text-xs text-gray-500">
                    Reserved units were released back into PostgreSQL <code className="font-mono">inventory_db</code>{" "}
                    and your cart items remain safe.
                  </div>
                </div>
              </li>
            </ol>
          </div>

          {/* Recovery Actions */}
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            <Link
              href="/checkout"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-amber hover:bg-brand-amberDark text-brand-navy font-bold text-sm shadow-sm transition"
            >
              <RefreshCw className="w-4 h-4" /> Try Another Payment Method
            </Link>
            <Link
              href="/cart"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-navy hover:bg-brand-slate text-white font-semibold text-sm shadow-sm transition"
            >
              Return to Cart
            </Link>
            <Link
              href="/products"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-white border border-gray-300 hover:bg-gray-50 text-gray-800 font-semibold text-sm transition"
            >
              Continue Shopping
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const displayOrderNumber = order?.order_number || orderNumber || "CONFIRMED";

  return (
    <div className="relative overflow-hidden">
      {/* Live Star & Confetti Celebration Canvas */}
      <CelebrationCanvas triggerKey={burstCount} />

      <div className="max-w-3xl mx-auto px-4 py-10 space-y-6">
        {/* Hero Celebration Banner */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-600 via-teal-600 to-brand-navy text-white shadow-xl border border-emerald-400/30 p-8 sm:p-10 text-center">
          {/* Shimmer sweep */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="animate-shimmer absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/15 to-transparent" />
          </div>

          {/* Floating Twinkling Stars inside Banner */}
          <Sparkles className="animate-twinkle absolute top-6 left-8 w-6 h-6 text-amber-300 opacity-80" />
          <Sparkles
            className="animate-twinkle absolute top-10 right-10 w-5 h-5 text-yellow-200 opacity-80"
            style={{ animationDelay: "0.6s" }}
          />
          <Sparkles
            className="animate-twinkle absolute bottom-8 left-14 w-4 h-4 text-emerald-200 opacity-75"
            style={{ animationDelay: "1.1s" }}
          />
          <Sparkles
            className="animate-twinkle absolute bottom-10 right-16 w-6 h-6 text-amber-300 opacity-75"
            style={{ animationDelay: "0.3s" }}
          />

          {/* Top Ribbon Pill */}
          <div className="relative inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/15 backdrop-blur-sm border border-white/25 text-xs font-bold tracking-wider uppercase text-amber-200 mb-6">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            Order Successfully Placed
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
          </div>

          {/* Animated Self-Drawing Checkmark Badge */}
          <div className="relative mx-auto w-24 h-24 flex items-center justify-center mb-5">
            <div className="animate-pulse-ring absolute inset-0 rounded-full bg-emerald-300/40" />
            <div className="animate-pop-spring relative w-24 h-24 rounded-full !bg-white shadow-lg flex items-center justify-center">
              <svg viewBox="0 0 88 88" className="w-20 h-20" fill="none">
                <circle
                  cx="44"
                  cy="44"
                  r="38"
                  stroke="#059669"
                  strokeWidth="5"
                  strokeLinecap="round"
                  className="animate-check-circle"
                />
                <path
                  d="M27 45.5L38.5 57L62 33"
                  stroke="#059669"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="animate-check-mark"
                />
              </svg>
            </div>
          </div>

          <h1 className="relative text-3xl sm:text-4xl font-extrabold tracking-tight">
            Thank You! Your Order is Confirmed
          </h1>
          <p className="relative text-sm sm:text-base text-emerald-50/90 mt-2 max-w-xl mx-auto">
            Payment has been verified, inventory is locked for your shipment, and a confirmation notification
            has been queued asynchronously.
          </p>

          {/* Order Number Pill + Copy + Replay Stars */}
          <div className="relative mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={copyOrderNumber}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-navy/60 hover:bg-brand-navy/80 border border-white/20 font-mono text-sm transition"
            >
              <span className="text-emerald-200 text-xs uppercase">Order #</span>
              <strong className="text-white">{displayOrderNumber}</strong>
              {copied ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-3.5 h-3.5 text-slate-300" />}
            </button>

            <button
              type="button"
              onClick={() => setBurstCount((c) => c + 1)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/40 text-amber-200 text-xs font-semibold transition"
            >
              <Sparkles className="w-3.5 h-3.5" /> Replay Stars
            </button>
          </div>

          {/* Status Milestones Strip */}
          <div className="relative mt-7 pt-5 border-t border-white/15 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="flex items-center justify-center gap-2 text-emerald-100">
              <ShieldCheck className="w-4 h-4 text-amber-300 shrink-0" />
              <span>Payment Confirmed</span>
            </div>
            <div className="flex items-center justify-center gap-2 text-emerald-100">
              <Truck className="w-4 h-4 text-amber-300 shrink-0" />
              <span>Est. Delivery: {estDelivery}</span>
            </div>
            <div className="flex items-center justify-center gap-2 text-emerald-100">
              <Mail className="w-4 h-4 text-amber-300 shrink-0" />
              <span>Confirmation Sent</span>
            </div>
          </div>
        </div>

        {/* Live Order Summary Receipt Card */}
        {order && (
          <div className="animate-slide-up bg-white rounded-2xl border border-gray-200 shadow-sm p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 font-bold text-gray-900">
                <Package className="w-5 h-5 text-brand-teal" />
                Order Receipt Summary
              </div>
              <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold">
                {order.status}
              </span>
            </div>

            <div className="divide-y divide-gray-100 text-sm">
              {order.items.map((item) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-gray-900">{item.product_name}</div>
                    <div className="text-xs text-gray-500">
                      Qty {item.quantity} × {formatMoney(item.unit_price_cents, order.currency)}
                    </div>
                  </div>
                  <div className="font-bold text-gray-900">
                    {formatMoney(item.line_total_cents, order.currency)}
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-gray-200 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="text-xs text-gray-600 bg-gray-50 rounded-xl p-3 border border-gray-100">
                <div className="font-semibold text-gray-800 mb-1">Shipping To</div>
                <div>{order.shipping_address?.full_name}</div>
                <div>{order.shipping_address?.line1}</div>
                <div>
                  {order.shipping_address?.city}, {order.shipping_address?.state} {order.shipping_address?.postal_code}
                </div>
              </div>

              <div className="space-y-1 text-sm">
                <div className="flex justify-between text-gray-600">
                  <span>Subtotal</span>
                  <span>{formatMoney(order.subtotal_cents, order.currency)}</span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span>Tax</span>
                  <span>{formatMoney(order.tax_cents, order.currency)}</span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span>Shipping</span>
                  <span className="text-emerald-600 font-semibold">
                    {order.shipping_cents === 0 ? "FREE" : formatMoney(order.shipping_cents, order.currency)}
                  </span>
                </div>
                <div className="flex justify-between font-extrabold text-base text-gray-900 pt-1.5 border-t border-gray-200">
                  <span>Total Paid</span>
                  <span>{formatMoney(order.total_cents, order.currency)}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap justify-center gap-3 pt-1">
          {orderId && (
            <Link
              href={`/orders/${orderId}`}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-amber hover:bg-brand-amberDark text-brand-navy font-bold text-sm shadow-sm transition"
            >
              <Truck className="w-4 h-4" /> Track Your Order
            </Link>
          )}
          <Link
            href="/orders"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-navy hover:bg-brand-slate text-white font-semibold text-sm shadow-sm transition"
          >
            View All Orders
          </Link>
          <Link
            href="/products"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-white border border-gray-300 hover:bg-gray-50 text-gray-800 font-semibold text-sm transition"
          >
            Continue Shopping
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function PaymentResultPage() {
  return (
    <Suspense fallback={<div className="max-w-xl mx-auto px-4 py-16 text-center">Celebrating your order...</div>}>
      <PaymentResultInner />
    </Suspense>
  );
}
