"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/services/api";
import { useAuth } from "@/hooks/useAuth";
import { formatMoney, type Order } from "@/types";

export default function AdminOrdersPage() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    const qs = new URLSearchParams({ all: "true", limit: "100" });
    if (statusFilter) qs.set("status", statusFilter);
    apiFetch<Order[]>(`/api/bff/orders?${qs.toString()}`)
      .then(setOrders)
      .catch((e) => setErr(e.message));
  };

  useEffect(load, [statusFilter]);

  if (user?.role !== "admin") {
    return <div className="max-w-3xl mx-auto px-4 py-12">Administrator privileges required.</div>;
  }

  const advanceStatus = async (order: Order, nextStatus: "PROCESSING" | "SHIPPED" | "DELIVERED") => {
    setErr(null);
    setMsg(null);
    const tracking =
      nextStatus === "SHIPPED" ? prompt("Enter carrier tracking number:", `TRK-${order.order_number}`) : null;
    if (nextStatus === "SHIPPED" && !tracking) return;

    try {
      await apiFetch(`/api/bff/orders/${order.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus, tracking_number: tracking || undefined }),
      });
      setMsg(`Order ${order.order_number} transitioned to ${nextStatus}.`);
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to update order status.");
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/admin" className="text-xs text-brand-teal hover:underline">← Admin Dashboard</Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-1">Order Management</h1>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="CONFIRMED">CONFIRMED</option>
          <option value="PROCESSING">PROCESSING</option>
          <option value="SHIPPED">SHIPPED</option>
          <option value="DELIVERED">DELIVERED</option>
          <option value="CANCELLED">CANCELLED</option>
        </select>
      </div>

      {err && <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-700">{err}</div>}
      {msg && <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">{msg}</div>}

      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-gray-500 uppercase border-b border-gray-200">
            <tr>
              <th className="py-2">Order #</th>
              <th className="py-2">Customer</th>
              <th className="py-2">Total</th>
              <th className="py-2">Status</th>
              <th className="py-2">Payment</th>
              <th className="py-2 text-right">Fulfillment Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {orders.map((order) => (
              <tr key={order.id}>
                <td className="py-3 font-mono font-semibold">
                  <Link href={`/orders/${order.id}`} className="text-brand-teal hover:underline">
                    {order.order_number}
                  </Link>
                </td>
                <td className="py-3 text-gray-600">{order.user_email}</td>
                <td className="py-3 font-bold">{formatMoney(order.total_cents)}</td>
                <td className="py-3 font-semibold">{order.status}</td>
                <td className="py-3 text-xs text-gray-500">{order.payment_status || "—"}</td>
                <td className="py-3 text-right space-x-2">
                  {order.status === "CONFIRMED" && (
                    <button
                      onClick={() => advanceStatus(order, "PROCESSING")}
                      className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                    >
                      Mark Processing
                    </button>
                  )}
                  {["CONFIRMED", "PROCESSING"].includes(order.status) && (
                    <button
                      onClick={() => advanceStatus(order, "SHIPPED")}
                      className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                    >
                      Ship Order
                    </button>
                  )}
                  {order.status === "SHIPPED" && (
                    <button
                      onClick={() => advanceStatus(order, "DELIVERED")}
                      className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      Mark Delivered
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
