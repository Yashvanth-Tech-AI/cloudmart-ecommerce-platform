"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  CreditCard,
  Landmark,
  Loader2,
  Lock,
  MapPin,
  ShieldCheck,
  Wallet,
  Wifi,
  Zap,
} from "lucide-react";
import { ApiError, apiFetch } from "@/services/api";
import { useAuth } from "@/hooks/useAuth";
import { TiltCard } from "@/components/TiltCard";
import { formatMoney, type Address, type Cart, type Order, type Product } from "@/types";

interface CheckoutLineItem {
  id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  line_total_cents: number;
}

function CheckoutInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const buyNowProductId = searchParams.get("buy_now");
  const buyNowQty = Math.max(1, Math.min(100, Number(searchParams.get("qty") || "1") || 1));

  const { user, refreshCartCount } = useAuth();
  const idempotencyKeyRef = useRef<string>(
    typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `idem-${Date.now()}`
  );

  const [items, setItems] = useState<CheckoutLineItem[]>([]);
  const [subtotalCents, setSubtotalCents] = useState(0);
  const [taxCents, setTaxCents] = useState(0);
  const [shippingCents, setShippingCents] = useState(0);
  const [totalCents, setTotalCents] = useState(0);
  const [itemCount, setItemCount] = useState(0);
  const [loaded, setLoaded] = useState(false);

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [manualAddr, setManualAddr] = useState({
    full_name: "",
    line1: "",
    city: "",
    state: "",
    postal_code: "",
    country: "US",
  });
  const [paymentMethod, setPaymentMethod] = useState<"mock_card" | "mock_wallet" | "mock_bank">("mock_card");
  const [mockOutcome, setMockOutcome] = useState<"succeed" | "decline" | "insufficient_funds">("succeed");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loadAddresses = apiFetch<Address[]>("/api/bff/users/addresses").catch(() => []);

    if (buyNowProductId) {
      Promise.all([apiFetch<Product>(`/api/bff/products/${buyNowProductId}`), loadAddresses])
        .then(([prod, addrs]) => {
          const sub = prod.price_cents * buyNowQty;
          const tax = Math.round(sub * 0.08);
          const ship = sub >= 10000 ? 0 : 999;
          setItems([
            {
              id: prod.id,
              product_id: prod.id,
              product_name: prod.name,
              quantity: buyNowQty,
              line_total_cents: sub,
            },
          ]);
          setItemCount(buyNowQty);
          setSubtotalCents(sub);
          setTaxCents(tax);
          setShippingCents(ship);
          setTotalCents(sub + tax + ship);
          setAddresses(addrs);
          const def = addrs.find((a) => a.is_default) || addrs[0];
          if (def) setSelectedAddressId(def.id);
        })
        .catch((err) => setError(err.message))
        .finally(() => setLoaded(true));
    } else {
      Promise.all([apiFetch<Cart>("/api/bff/cart"), loadAddresses])
        .then(([c, addrs]) => {
          setItems(c.items);
          setItemCount(c.item_count);
          setSubtotalCents(c.subtotal_cents);
          setTaxCents(c.tax_cents);
          setShippingCents(c.shipping_cents);
          setTotalCents(c.total_cents);
          setAddresses(addrs);
          const def = addrs.find((a) => a.is_default) || addrs[0];
          if (def) setSelectedAddressId(def.id);
        })
        .catch((err) => setError(err.message))
        .finally(() => setLoaded(true));
    }
  }, [buyNowProductId, buyNowQty]);

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const payload: Record<string, unknown> = {
      payment_method: paymentMethod,
      card_brand: "Visa",
      card_last4: "4242",
      mock_payment_outcome: mockOutcome,
    };

    if (buyNowProductId) {
      payload.items = [{ product_id: buyNowProductId, quantity: buyNowQty }];
    }

    if (selectedAddressId && selectedAddressId !== "manual") {
      payload.address_id = selectedAddressId;
    } else {
      payload.shipping_address = manualAddr;
    }

    try {
      const order = await apiFetch<Order>("/api/bff/orders", {
        method: "POST",
        idempotencyKey: idempotencyKeyRef.current,
        body: JSON.stringify(payload),
      });
      await refreshCartCount();
      router.push(
        `/payment/result?status=success&order_id=${encodeURIComponent(order.id)}&order_number=${encodeURIComponent(order.order_number)}`
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        idempotencyKeyRef.current = crypto.randomUUID ? crypto.randomUUID() : `idem-${Date.now()}`;
        router.push(
          `/payment/result?status=failed&reason=${encodeURIComponent(err.message)}&code=${encodeURIComponent(err.code)}`
        );
        return;
      }
      setError(err instanceof Error ? err.message : "Checkout failed.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!loaded) return <div className="max-w-5xl mx-auto px-4 py-12">Preparing secure checkout...</div>;

  const cardTheme =
    paymentMethod === "mock_card"
      ? "from-slate-900 via-brand-navy to-slate-800 border-amber-400/35"
      : paymentMethod === "mock_wallet"
      ? "from-emerald-900 via-teal-900 to-slate-900 border-emerald-400/35"
      : "from-indigo-950 via-blue-900 to-slate-900 border-sky-400/35";

  const holderName =
    addresses.find((a) => a.id === selectedAddressId)?.full_name ||
    manualAddr.full_name ||
    user?.email?.split("@")[0]?.toUpperCase() ||
    "CLOUDMART MEMBER";

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 via-gray-50 to-slate-100 relative">
      {/* Live Checkout Saga Processing Overlay */}
      {submitting && (
        <div className="fixed inset-0 z-50 bg-brand-navy/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl border border-gray-200 max-w-sm w-full p-8 text-center space-y-4 animate-pop-spring">
            <div className="mx-auto w-16 h-16 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center">
              <Loader2 className="w-8 h-8 text-brand-amber animate-spin" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-gray-900">Executing Checkout Saga...</h2>
              <p className="text-xs text-gray-500 mt-1">
                Locking inventory atomically &amp; verifying payment authorization.
              </p>
            </div>
            <div className="w-full h-2 rounded-full bg-gray-100 overflow-hidden">
              <div className="h-full w-2/3 bg-gradient-to-r from-brand-amber to-emerald-500 animate-pulse rounded-full" />
            </div>
          </div>
        </div>
      )}

      {/* Dark Glass Checkout Stepper Header */}
      <section className="relative overflow-hidden bg-gradient-to-r from-brand-navy via-slate-900 to-indigo-950 text-white">
        <div className="max-w-6xl mx-auto px-4 py-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                {buyNowProductId ? "Express Buy Now Checkout" : "Secure Checkout"}
              </h1>
              {buyNowProductId && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-brand-amber text-brand-navy text-xs font-extrabold">
                  <Zap className="w-3.5 h-3.5" /> Express
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-300 mt-2">
              <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" /> 1. Shipping
              </span>
              <span>→</span>
              <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                <CreditCard className="w-3.5 h-3.5" /> 2. Payment
              </span>
              <span>→</span>
              <span className="text-slate-400">3. Confirmation</span>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 backdrop-blur-md border border-white/15 text-xs font-semibold text-emerald-300 w-fit">
            <Lock className="w-3.5 h-3.5" /> Idempotent Saga Protected
          </span>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 py-8">
        {error && <div className="mb-5 rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">{error}</div>}

        <form onSubmit={handleCheckout} className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
          <div className="lg:col-span-7 space-y-6">
            {/* Step 1: Shipping Address */}
            <div className="bg-white rounded-3xl border border-gray-200 p-6 shadow-sm space-y-4">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-full bg-brand-navy text-brand-amber font-bold text-xs flex items-center justify-center">
                  1
                </span>
                <h2 className="font-extrabold text-gray-900 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-brand-teal" /> Delivery Address
                </h2>
              </div>

              {addresses.length > 0 && (
                <div className="space-y-2.5">
                  {addresses.map((addr) => (
                    <label
                      key={addr.id}
                      className={`card-3d-lift flex items-start gap-3 p-4 rounded-2xl border-2 cursor-pointer transition ${
                        selectedAddressId === addr.id
                          ? "border-brand-amber bg-amber-50/40 shadow-sm"
                          : "border-gray-200 hover:border-gray-300"
                      }`}
                    >
                      <input
                        type="radio"
                        name="addr"
                        checked={selectedAddressId === addr.id}
                        onChange={() => setSelectedAddressId(addr.id)}
                        className="mt-1 accent-amber-500"
                      />
                      <div className="text-sm flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-gray-900">{addr.full_name}</span>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                            {addr.label}
                          </span>
                        </div>
                        <div className="text-gray-600 text-xs mt-0.5">
                          {addr.line1}, {addr.city}, {addr.state} {addr.postal_code}, {addr.country}
                        </div>
                      </div>
                    </label>
                  ))}
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-brand-teal cursor-pointer pt-1">
                    <input
                      type="radio"
                      name="addr"
                      checked={selectedAddressId === "manual"}
                      onChange={() => setSelectedAddressId("manual")}
                    />
                    + Enter a new shipping address
                  </label>
                </div>
              )}

              {(addresses.length === 0 || selectedAddressId === "manual") && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm pt-2">
                  <input
                    required
                    placeholder="Full Name"
                    value={manualAddr.full_name}
                    onChange={(e) => setManualAddr({ ...manualAddr, full_name: e.target.value })}
                    className="sm:col-span-2 rounded-xl border border-gray-300 px-3.5 py-2.5"
                  />
                  <input
                    required
                    placeholder="Street Address"
                    value={manualAddr.line1}
                    onChange={(e) => setManualAddr({ ...manualAddr, line1: e.target.value })}
                    className="sm:col-span-2 rounded-xl border border-gray-300 px-3.5 py-2.5"
                  />
                  <input
                    required
                    placeholder="City"
                    value={manualAddr.city}
                    onChange={(e) => setManualAddr({ ...manualAddr, city: e.target.value })}
                    className="rounded-xl border border-gray-300 px-3.5 py-2.5"
                  />
                  <input
                    required
                    placeholder="State"
                    value={manualAddr.state}
                    onChange={(e) => setManualAddr({ ...manualAddr, state: e.target.value })}
                    className="rounded-xl border border-gray-300 px-3.5 py-2.5"
                  />
                  <input
                    required
                    placeholder="Postal Code"
                    value={manualAddr.postal_code}
                    onChange={(e) => setManualAddr({ ...manualAddr, postal_code: e.target.value })}
                    className="rounded-xl border border-gray-300 px-3.5 py-2.5"
                  />
                  <input
                    required
                    maxLength={2}
                    placeholder="Country (US)"
                    value={manualAddr.country}
                    onChange={(e) => setManualAddr({ ...manualAddr, country: e.target.value.toUpperCase() })}
                    className="rounded-xl border border-gray-300 px-3.5 py-2.5"
                  />
                </div>
              )}
            </div>

            {/* Step 2: Interactive 3D Payment Card & Method Selector */}
            <div className="bg-white rounded-3xl border border-gray-200 p-6 shadow-sm space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-brand-navy text-brand-amber font-bold text-xs flex items-center justify-center">
                    2
                  </span>
                  <h2 className="font-extrabold text-gray-900">Payment Method (PCI-Safe Mock)</h2>
                </div>
                <span className="text-[11px] font-semibold text-gray-500">Move mouse over card for 3D tilt</span>
              </div>

              {/* Interactive 3D Metallic Card Preview */}
              <div className="max-w-sm mx-auto">
                <TiltCard maxTilt={11} className="rounded-2xl">
                  <div
                    className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${cardTheme} border p-6 text-white shadow-xl aspect-[1.6/1] flex flex-col justify-between`}
                  >
                    <div className="pointer-events-none absolute -top-10 -right-10 w-36 h-36 rounded-full bg-white/10 blur-2xl" />
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold tracking-tight text-sm flex items-center gap-1.5">
                        <span className="w-6 h-6 rounded bg-brand-amber text-brand-navy font-black text-xs flex items-center justify-center">
                          CM
                        </span>
                        CloudMart Pay
                      </span>
                      <Wifi className="w-4 h-4 rotate-90 text-white/70" />
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="w-10 h-7 rounded-md bg-gradient-to-br from-amber-200 via-yellow-400 to-amber-600 opacity-90 border border-amber-200/60" />
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                          mockOutcome === "succeed"
                            ? "bg-emerald-400/20 text-emerald-200 border border-emerald-300/30"
                            : "bg-rose-500/30 text-rose-100 border border-rose-300/40"
                        }`}
                      >
                        {mockOutcome === "succeed" ? "Authorized Mock" : "Decline Sim Active"}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div className="font-mono text-base sm:text-lg tracking-widest text-white/95">
                        {paymentMethod === "mock_card"
                          ? "••••  ••••  ••••  4242"
                          : paymentMethod === "mock_wallet"
                          ? "CLOUD-WALLET •• 8890"
                          : "ACH-DIRECT •••• 3104"}
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-white/70 pt-1">
                        <span className="uppercase tracking-wider truncate max-w-[180px]">{holderName}</span>
                        <span className="font-bold text-white uppercase">
                          {paymentMethod === "mock_card" ? "VISA" : paymentMethod === "mock_wallet" ? "WALLET" : "BANK"}
                        </span>
                      </div>
                    </div>
                  </div>
                </TiltCard>
              </div>

              {/* Payment Method Tabs */}
              <div className="grid grid-cols-3 gap-3 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setPaymentMethod("mock_card")}
                  className={`py-3 px-2 rounded-xl border-2 flex items-center justify-center gap-1.5 transition ${
                    paymentMethod === "mock_card"
                      ? "border-brand-amber bg-amber-50 text-brand-navy"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <CreditCard className="w-4 h-4" /> Card ••4242
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod("mock_wallet")}
                  className={`py-3 px-2 rounded-xl border-2 flex items-center justify-center gap-1.5 transition ${
                    paymentMethod === "mock_wallet"
                      ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <Wallet className="w-4 h-4" /> Wallet
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod("mock_bank")}
                  className={`py-3 px-2 rounded-xl border-2 flex items-center justify-center gap-1.5 transition ${
                    paymentMethod === "mock_bank"
                      ? "border-indigo-500 bg-indigo-50 text-indigo-900"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <Landmark className="w-4 h-4" /> Bank
                </button>
              </div>

              {/* Saga Outcome Simulator */}
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-xs space-y-2">
                <div className="font-bold text-slate-800">Demo Saga Outcome Simulator</div>
                <select
                  value={mockOutcome}
                  onChange={(e) => setMockOutcome(e.target.value as "succeed" | "decline" | "insufficient_funds")}
                  className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-xs font-semibold"
                >
                  <option value="succeed">✓ Approve Payment (Celebration Stars → Order Confirmed)</option>
                  <option value="decline">✕ Simulate Card Declined (Failure Animation + Stock Rollback)</option>
                  <option value="insufficient_funds">✕ Simulate Insufficient Funds (Failure Animation + Rollback)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Sticky Order Review Card */}
          <div className="lg:col-span-5 sticky top-24 bg-white rounded-3xl border border-gray-200 p-6 shadow-lg space-y-5">
            <h2 className="font-extrabold text-lg text-gray-900">Order Review ({itemCount} items)</h2>
            <div className="divide-y divide-gray-100 max-h-60 overflow-y-auto text-sm">
              {items.map((item) => (
                <div key={item.id} className="py-2.5 flex justify-between gap-3">
                  <span className="text-gray-700 truncate">
                    <strong>{item.quantity}×</strong> {item.product_name}
                  </span>
                  <span className="font-bold text-gray-900 shrink-0">{formatMoney(item.line_total_cents)}</span>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-gray-200 space-y-2 text-sm">
              <div className="flex justify-between text-gray-600">
                <span>Subtotal</span>
                <span className="font-semibold text-gray-900">{formatMoney(subtotalCents)}</span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>Tax (8%)</span>
                <span className="font-semibold text-gray-900">{formatMoney(taxCents)}</span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>Express Shipping</span>
                <span className={shippingCents === 0 ? "text-emerald-600 font-bold" : "font-semibold"}>
                  {shippingCents === 0 ? "FREE" : formatMoney(shippingCents)}
                </span>
              </div>
              <div className="pt-3 border-t border-gray-200 flex justify-between items-baseline">
                <span className="font-bold text-gray-900">Order Total</span>
                <span className="text-2xl font-extrabold text-gray-900">{formatMoney(totalCents)}</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || items.length === 0}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-brand-amber to-amber-400 hover:from-brand-amberDark hover:to-brand-amber text-brand-navy font-extrabold text-sm shadow-md hover:shadow-lg transition disabled:opacity-50"
            >
              {submitting ? "Processing Checkout Saga..." : `Place Order · ${formatMoney(totalCents)}`}
            </button>

            <div className="flex items-start gap-2 text-[11px] text-gray-500">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                {buyNowProductId
                  ? "Express Buy Now keeps existing items in your shopping cart untouched."
                  : "Protected by Idempotency-Key so retries never double-charge or oversell."}
              </span>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<div className="max-w-5xl mx-auto px-4 py-12">Preparing checkout...</div>}>
      <CheckoutInner />
    </Suspense>
  );
}
