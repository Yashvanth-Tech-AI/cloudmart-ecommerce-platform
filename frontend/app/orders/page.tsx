"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Package, Sparkles, Truck, XCircle } from "lucide-react";
import { apiFetch } from "@/services/api";
import { formatMoney, type Order } from "@/types";

const STATUS_BADGE: Record<string, string> = {
  CONFIRMED: "bg-emerald-100 text-emerald-800 border-emerald-200",
  PROCESSING: "bg-sky-100 text-sky-800 border-sky-200",
  SHIPPED: "bg-indigo-100 text-indigo-800 border-indigo-200",
  DELIVERED: "bg-emerald-200 text-emerald-900 border-emerald-300",
  CANCELLED: "bg-slate-200 text-slate-700 border-slate-300",
  PAYMENT_FAILED: "bg-rose-100 text-rose-800 border-rose-200",
  FAILED: "bg-rose-100 text-rose-800 border-rose-200",
};

const PROGRESS_PCT: Record<string, number> = {
  CONFIRMED: 25,
  PROCESSING: 55,
  SHIPPED: 80,
  DELIVERED: 100,
};

const FILTER_TABS = ["ALL", "CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED"];

export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [activeTab, setActiveTab] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<Order[]>("/api/bff/orders")
      .then(setOrders)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const filtered = useMemo(
    () => (activeTab === "ALL" ? orders : orders.filter((o) => o.status === activeTab)),
    [orders, activeTab]
  );

  const totalSpent = useMemo(
    () =>
      orders
        .filter((o) => ["CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED"].includes(o.status))
        .reduce((sum, o) => sum + o.total_cents, 0),
    [orders]
  );

  const handleCancel = async (orderId: string) => {
    if (!confirm("Cancel this order and trigger an automatic refund + inventory release?")) return;
    try {
      await apiFetch(`/api/bff/orders/${orderId}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: "Customer cancelled from Order History" }),
      });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel order.");
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 via-gray-50 to-slate-100">
      {/* Modern Glass Orders Header */}
      <section className="relative overflow-hidden bg-gradient-to-br from-brand-navy via-slate-900 to-indigo-950 text-white">
        <div className="animate-float-orb pointer-events-none absolute -top-24 right-12 w-80 h-80 rounded-full bg-sky-500/15 blur-3xl" />
        <div className="max-w-5xl mx-auto px-4 py-9 space-y-5 relative z-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <Sparkles className="w-3.5 h-3.5" /> Real-Time Fulfillment &amp; Refunds
              </span>
              <h1 className="text-3xl font-extrabold tracking-tight mt-1">Your Orders</h1>
              <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                Track shipments, view itemized receipts, or cancel eligible orders with instant Saga refund.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 px-4 py-2.5 text-center">
                <div className="text-xl font-extrabold text-white">{orders.length}</div>
                <div className="text-[10px] text-slate-300 uppercase">Orders</div>
              </div>
              <div className="rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 px-4 py-2.5 text-center">
                <div className="text-xl font-extrabold text-emerald-300">{formatMoney(totalSpent)}</div>
                <div className="text-[10px] text-slate-300 uppercase">Active Spend</div>
              </div>
            </div>
          </div>

          {/* Filter Tabs */}
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold transition ${
                  activeTab === tab
                    ? "bg-brand-amber text-brand-navy shadow"
                    : "bg-white/10 text-slate-200 hover:bg-white/20"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 py-8 space-y-5">
        {error && <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-xs text-red-700">{error}</div>}

        {loading ? (
          <div className="space-y-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-40 rounded-2xl bg-gray-200 animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-3xl border border-gray-200 p-14 text-center shadow-sm space-y-4">
            <div className="mx-auto w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center">
              <Package className="w-8 h-8 text-gray-400" />
            </div>
            <div className="text-lg font-bold text-gray-900">
              {activeTab === "ALL" ? "No orders placed yet" : `No ${activeTab.toLowerCase()} orders`}
            </div>
            <Link
              href="/products"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-amber hover:bg-brand-amberDark text-brand-navy font-bold text-sm"
            >
              Browse 136 Electronics <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {filtered.map((order) => {
              const pct = PROGRESS_PCT[order.status];
              return (
                <div
                  key={order.id}
                  className="card-3d-lift bg-white rounded-2xl border border-gray-200/90 shadow-sm overflow-hidden"
                >
                  <div className="bg-slate-50/90 border-b border-gray-200/80 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap gap-6">
                      <div>
                        <div className="text-[10px] text-gray-500 uppercase font-semibold">Order #</div>
                        <div className="font-mono font-extrabold text-gray-900">{order.order_number}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-gray-500 uppercase font-semibold">Placed On</div>
                        <div className="font-semibold text-gray-800">
                          {new Date(order.created_at).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-gray-500 uppercase font-semibold">Total</div>
                        <div className="font-extrabold text-gray-900">
                          {formatMoney(order.total_cents, order.currency)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-gray-500 uppercase font-semibold">Payment</div>
                        <div className="font-semibold text-gray-700">{order.payment_status || "—"}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`px-3 py-1 rounded-full border font-bold text-[11px] ${
                          STATUS_BADGE[order.status] || "bg-gray-100 text-gray-800 border-gray-200"
                        }`}
                      >
                        {order.status}
                      </span>
                      <Link
                        href={`/orders/${order.id}`}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-brand-navy hover:bg-brand-slate text-white font-semibold transition"
                      >
                        <Truck className="w-3.5 h-3.5 text-brand-amber" /> Track
                      </Link>
                      {["CONFIRMED", "PROCESSING"].includes(order.status) && (
                        <button
                          onClick={() => handleCancel(order.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold transition"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Cancel
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Mini Animated Progress Bar for active orders */}
                  {pct !== undefined && (
                    <div className="px-5 pt-3">
                      <div className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
                        <div
                          style={{ width: `${pct}%` }}
                          className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-teal-500 to-sky-500 transition-all duration-500"
                        />
                      </div>
                    </div>
                  )}

                  <div className="p-5 space-y-2.5 text-sm">
                    {order.items.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {item.image_url && (
                            <img
                              src={item.image_url}
                              alt={item.product_name}
                              className="w-11 h-11 rounded-lg object-cover bg-gray-100 border border-gray-100 shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-gray-900 truncate">{item.product_name}</div>
                            <div className="text-xs text-gray-500">
                              Qty {item.quantity} × {formatMoney(item.unit_price_cents)}
                            </div>
                          </div>
                        </div>
                        <span className="font-bold text-gray-900 shrink-0">
                          {formatMoney(item.line_total_cents)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
