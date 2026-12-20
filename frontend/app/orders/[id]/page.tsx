"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  MapPin,
  Package,
  PackageCheck,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { apiFetch } from "@/services/api";
import { formatMoney, type Order } from "@/types";

const STEPS = [
  { key: "CONFIRMED", label: "Order Confirmed", icon: CheckCircle2 },
  { key: "PROCESSING", label: "Packing & QA", icon: Clock },
  { key: "SHIPPED", label: "In Transit", icon: Truck },
  { key: "DELIVERED", label: "Delivered", icon: PackageCheck },
];

export default function OrderTrackingPage() {
  const params = useParams<{ id: string }>();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!params?.id) return;
    apiFetch<Order>(`/api/bff/orders/${params.id}`)
      .then(setOrder)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [params?.id]);

  if (loading) return <div className="max-w-5xl mx-auto px-4 py-12">Loading live order tracking...</div>;
  if (error || !order) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12">
        <div className="rounded-2xl bg-red-50 border border-red-200 p-5 text-sm text-red-700">
          {error || "Order not found."}
        </div>
        <Link href="/orders" className="mt-4 inline-block text-sm font-semibold text-brand-teal hover:underline">
          ← Back to Orders
        </Link>
      </div>
    );
  }

  const currentIdx = STEPS.findIndex((s) => s.key === order.status);
  const fillPct = currentIdx < 0 ? 0 : Math.round((currentIdx / (STEPS.length - 1)) * 100);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 via-gray-50 to-slate-100">
      {/* Dark Glass Tracking Header */}
      <section className="relative overflow-hidden bg-gradient-to-r from-brand-navy via-slate-900 to-indigo-950 text-white">
        <div className="max-w-5xl mx-auto px-4 py-9 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link
              href="/orders"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:underline mb-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to All Orders
            </Link>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight font-mono">{order.order_number}</h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              Placed {new Date(order.created_at).toLocaleString()} · Payment:{" "}
              <strong className="text-emerald-300">{order.payment_status || "N/A"}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {order.tracking_number && (
              <div className="rounded-xl bg-white/10 backdrop-blur-md border border-white/15 px-4 py-2 text-xs font-mono">
                Tracking #: <strong className="text-amber-300">{order.tracking_number}</strong>
              </div>
            )}
            <span className="px-3.5 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-xs font-extrabold uppercase">
              {order.status}
            </span>
          </div>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
        {/* Animated Connected Fulfillment Progress Track */}
        {currentIdx >= 0 && (
          <div className="bg-white rounded-3xl border border-gray-200 p-6 sm:p-8 shadow-sm">
            <div className="relative">
              {/* Background Track */}
              <div className="hidden sm:block absolute top-6 left-[12%] right-[12%] h-1.5 bg-gray-100 rounded-full overflow-hidden">
                <div
                  style={{ width: `${fillPct}%` }}
                  className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all duration-700"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 relative z-10">
                {STEPS.map((step, idx) => {
                  const reached = idx <= currentIdx;
                  const isCurrent = idx === currentIdx;
                  const Icon = step.icon;
                  return (
                    <div key={step.key} className="flex flex-col items-center text-center gap-2.5">
                      <div className="relative">
                        {isCurrent && (
                          <div className="animate-pulse-ring absolute inset-0 rounded-full bg-emerald-400/40" />
                        )}
                        <div
                          className={`relative w-12 h-12 rounded-full flex items-center justify-center shadow-sm transition ${
                            reached
                              ? "bg-gradient-to-br from-emerald-500 to-teal-600 text-white"
                              : "bg-gray-100 text-gray-400 border border-gray-200"
                          }`}
                        >
                          <Icon className="w-5 h-5" />
                        </div>
                      </div>
                      <span className={`text-xs font-bold ${reached ? "text-gray-900" : "text-gray-400"}`}>
                        {step.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Receipt & Timeline Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white rounded-3xl border border-gray-200 p-6 shadow-sm space-y-4">
            <div className="flex items-center gap-2 font-extrabold text-gray-900 pb-3 border-b border-gray-100">
              <Package className="w-5 h-5 text-brand-teal" /> Items in This Shipment
            </div>

            <div className="divide-y divide-gray-100">
              {order.items.map((item) => (
                <div key={item.id} className="py-3.5 flex items-center justify-between gap-3 text-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    {item.image_url && (
                      <img
                        src={item.image_url}
                        alt={item.product_name}
                        className="w-14 h-14 rounded-xl object-cover bg-gray-100 border border-gray-100 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <Link
                        href={`/products/${item.product_id}`}
                        className="font-bold text-gray-900 hover:text-brand-teal line-clamp-1"
                      >
                        {item.product_name}
                      </Link>
                      <div className="text-xs text-gray-500 mt-0.5">
                        SKU {item.product_sku} · Qty {item.quantity} × {formatMoney(item.unit_price_cents)}
                      </div>
                    </div>
                  </div>
                  <div className="font-extrabold text-gray-900 shrink-0">{formatMoney(item.line_total_cents)}</div>
                </div>
              ))}
            </div>

            <div className="pt-4 border-t border-gray-200 space-y-1.5 text-sm">
              <div className="flex justify-between text-gray-600">
                <span>Subtotal</span>
                <span>{formatMoney(order.subtotal_cents)}</span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>Tax (8%)</span>
                <span>{formatMoney(order.tax_cents)}</span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>Express Shipping</span>
                <span className={order.shipping_cents === 0 ? "text-emerald-600 font-bold" : ""}>
                  {order.shipping_cents === 0 ? "FREE" : formatMoney(order.shipping_cents)}
                </span>
              </div>
              <div className="flex justify-between font-extrabold text-lg text-gray-900 pt-2 border-t border-gray-200">
                <span>Total Paid</span>
                <span>{formatMoney(order.total_cents)}</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <div className="card-3d-lift bg-white rounded-3xl border border-gray-200 p-6 shadow-sm text-sm">
              <div className="flex items-center gap-2 font-extrabold text-gray-900 mb-3">
                <MapPin className="w-4 h-4 text-brand-teal" /> Shipping Destination
              </div>
              <p className="font-bold text-gray-900">{order.shipping_address?.full_name}</p>
              <p className="text-gray-600 text-xs mt-1">{order.shipping_address?.line1}</p>
              <p className="text-gray-600 text-xs">
                {order.shipping_address?.city}, {order.shipping_address?.state} {order.shipping_address?.postal_code}
              </p>
              <p className="text-gray-500 text-xs mt-0.5">{order.shipping_address?.country}</p>
            </div>

            <div className="bg-white rounded-3xl border border-gray-200 p-6 shadow-sm">
              <div className="flex items-center gap-2 font-extrabold text-gray-900 mb-4 text-sm">
                <ShieldCheck className="w-4 h-4 text-emerald-600" /> Order Audit Timeline
              </div>
              <ol className="space-y-4 border-l-2 border-emerald-200 pl-4 text-xs">
                {order.history.map((h) => (
                  <li key={h.id} className="relative">
                    <span className="absolute -left-[21px] top-1 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-4 ring-white" />
                    <div className="font-extrabold text-gray-900">{h.to_status}</div>
                    {h.reason && <div className="text-gray-600 mt-0.5">{h.reason}</div>}
                    <div className="text-gray-400 mt-0.5">{new Date(h.created_at).toLocaleString()}</div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
