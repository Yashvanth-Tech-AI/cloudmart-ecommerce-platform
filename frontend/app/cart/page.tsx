"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Truck,
} from "lucide-react";
import { apiFetch } from "@/services/api";
import { useAuth } from "@/hooks/useAuth";
import { formatMoney, type Cart } from "@/types";

const FREE_SHIPPING_CENTS = 10000;

export default function CartPage() {
  const { refreshCartCount } = useAuth();
  const [cart, setCart] = useState<Cart | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCart = () => {
    setLoading(true);
    apiFetch<Cart>("/api/bff/cart")
      .then((c) => {
        setCart(c);
        refreshCartCount();
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(loadCart, []); // eslint-disable-line react-hooks/exhaustive-deps

  const updateQty = async (itemId: string, quantity: number) => {
    setError(null);
    try {
      const updated = await apiFetch<Cart>(`/api/bff/cart/items/${itemId}`, {
        method: "PUT",
        body: JSON.stringify({ quantity }),
      });
      setCart(updated);
      refreshCartCount();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update quantity.");
    }
  };

  const removeItem = async (itemId: string) => {
    const updated = await apiFetch<Cart>(`/api/bff/cart/items/${itemId}`, { method: "DELETE" });
    setCart(updated);
    refreshCartCount();
  };

  const subtotal = cart?.subtotal_cents || 0;
  const shippingPct = Math.min(100, Math.round((subtotal / FREE_SHIPPING_CENTS) * 100));
  const remainingForFree = Math.max(0, FREE_SHIPPING_CENTS - subtotal);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 via-gray-50 to-slate-100">
      {/* Modern Header */}
      <section className="relative overflow-hidden bg-gradient-to-r from-brand-navy via-slate-900 to-indigo-950 text-white">
        <div className="animate-float-orb pointer-events-none absolute -top-20 right-16 w-72 h-72 rounded-full bg-brand-amber/15 blur-3xl" />
        <div className="max-w-6xl mx-auto px-4 py-9 flex flex-wrap items-center justify-between gap-4 relative z-10">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Sparkles className="w-3.5 h-3.5" /> Live Inventory Validated
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight mt-1">
              Shopping Cart {cart && cart.item_count > 0 ? `(${cart.item_count})` : ""}
            </h1>
          </div>
          <Link
            href="/products"
            className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold transition"
          >
            ← Continue Shopping
          </Link>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 py-8">
        {error && <div className="mb-5 rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">{error}</div>}

        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-3">
              {Array.from({ length: 2 }).map((_, i) => (
                <div key={i} className="h-32 rounded-2xl bg-gray-200 animate-pulse" />
              ))}
            </div>
            <div className="lg:col-span-4 h-72 rounded-2xl bg-gray-200 animate-pulse" />
          </div>
        ) : !cart || cart.items.length === 0 ? (
          <div className="bg-white rounded-3xl border border-gray-200 p-14 text-center shadow-sm space-y-4">
            <div className="mx-auto w-20 h-20 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center">
              <ShoppingBag className="w-10 h-10 text-brand-amber" />
            </div>
            <h2 className="text-xl font-bold text-gray-900">Your cart is empty</h2>
            <p className="text-sm text-gray-500 max-w-md mx-auto">
              Explore 136 in-stock electronics across laptops, audio, OLED gaming, smart home, and drones.
            </p>
            <Link
              href="/products"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-amber hover:bg-brand-amberDark text-brand-navy font-bold text-sm shadow transition"
            >
              Explore Electronics <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
            <div className="lg:col-span-8 space-y-4">
              {/* Animated Free Shipping Progress Bar */}
              <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm space-y-2.5">
                <div className="flex items-center justify-between text-xs sm:text-sm">
                  {remainingForFree === 0 ? (
                    <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      Congratulations! You unlocked FREE Express Shipping!
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-gray-800">
                      <Truck className="w-4 h-4 text-brand-teal" />
                      Add <strong>{formatMoney(remainingForFree)}</strong> more for FREE Express Shipping
                    </span>
                  )}
                  <span className="font-mono text-xs font-bold text-gray-500">{shippingPct}%</span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-gray-100 overflow-hidden">
                  <div
                    style={{ width: `${shippingPct}%` }}
                    className={`h-full rounded-full transition-all duration-500 ${
                      remainingForFree === 0
                        ? "bg-gradient-to-r from-emerald-500 to-teal-400"
                        : "bg-gradient-to-r from-brand-amber to-amber-400"
                    }`}
                  />
                </div>
              </div>

              {/* Cart Items */}
              {cart.items.map((item) => (
                <div
                  key={item.id}
                  className="card-3d-lift bg-white rounded-2xl border border-gray-200/90 p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center gap-5 shadow-sm"
                >
                  <Link href={`/products/${item.product_id}`} className="shrink-0">
                    <img
                      src={
                        item.image_url ||
                        "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=240&q=80"
                      }
                      alt={item.product_name}
                      className="w-24 h-24 rounded-xl object-cover bg-gray-100 border border-gray-100"
                    />
                  </Link>

                  <div className="flex-1 min-w-0">
                    <Link
                      href={`/products/${item.product_id}`}
                      className="font-bold text-gray-900 hover:text-brand-teal text-base leading-snug"
                    >
                      {item.product_name}
                    </Link>
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                        {item.product_sku}
                      </span>
                      <span className="text-xs text-emerald-700 font-semibold">In Stock</span>
                    </div>
                    <div className="text-xs text-gray-500 mt-2">
                      Unit price: <strong className="text-gray-800">{formatMoney(item.unit_price_cents)}</strong>
                    </div>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between w-full sm:w-auto gap-3">
                    <div className="text-lg font-extrabold text-gray-900">
                      {formatMoney(item.line_total_cents)}
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center rounded-xl border border-gray-200 bg-gray-50 p-1">
                        <button
                          onClick={() => updateQty(item.id, item.quantity - 1)}
                          aria-label="Decrease quantity"
                          className="w-7 h-7 rounded-lg hover:bg-white flex items-center justify-center text-gray-700 transition"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center font-bold text-sm">{item.quantity}</span>
                        <button
                          onClick={() => updateQty(item.id, item.quantity + 1)}
                          aria-label="Increase quantity"
                          className="w-7 h-7 rounded-lg hover:bg-white flex items-center justify-center text-gray-700 transition"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        onClick={() => removeItem(item.id)}
                        aria-label="Remove item"
                        className="p-2 rounded-xl text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Sticky Glass Order Summary */}
            <div className="lg:col-span-4 sticky top-24">
              <div className="bg-white rounded-3xl border border-gray-200 p-6 shadow-lg space-y-5">
                <h2 className="font-extrabold text-lg text-gray-900">Order Summary</h2>
                <div className="space-y-2.5 text-sm">
                  <div className="flex justify-between text-gray-600">
                    <span>Subtotal ({cart.item_count} items)</span>
                    <span className="font-semibold text-gray-900">{formatMoney(cart.subtotal_cents)}</span>
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>Estimated Tax (8%)</span>
                    <span className="font-semibold text-gray-900">{formatMoney(cart.tax_cents)}</span>
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>Express Shipping</span>
                    <span className={cart.shipping_cents === 0 ? "text-emerald-600 font-bold" : "font-semibold"}>
                      {cart.shipping_cents === 0 ? "FREE" : formatMoney(cart.shipping_cents)}
                    </span>
                  </div>
                  <div className="pt-3 border-t border-gray-200 flex justify-between items-baseline">
                    <span className="font-bold text-gray-900">Estimated Total</span>
                    <span className="text-2xl font-extrabold text-gray-900">{formatMoney(cart.total_cents)}</span>
                  </div>
                </div>

                <Link
                  href="/checkout"
                  className="w-full inline-flex items-center justify-center gap-2 py-3.5 rounded-xl bg-gradient-to-r from-brand-amber to-amber-400 hover:from-brand-amberDark hover:to-brand-amber text-brand-navy font-extrabold text-sm shadow-md hover:shadow-lg transition"
                >
                  Proceed to Secure Checkout <ArrowRight className="w-4 h-4" />
                </Link>

                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center gap-2 font-semibold text-slate-800">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    CloudMart Checkout Protection
                  </div>
                  <p>Atomic stock reservation, idempotent checkout keys, and instant refunds on cancellation.</p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
