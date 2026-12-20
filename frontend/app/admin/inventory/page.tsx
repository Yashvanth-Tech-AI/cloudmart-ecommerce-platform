"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Save } from "lucide-react";
import { apiFetch } from "@/services/api";
import { useAuth } from "@/hooks/useAuth";
import type { InventoryRecord } from "@/types";

export default function AdminInventoryPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<InventoryRecord[]>([]);
  const [edits, setEdits] = useState<Record<string, { onHand: number; threshold: number }>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    apiFetch<InventoryRecord[]>("/api/bff/inventory")
      .then((rows) => {
        setItems(rows);
        const init: Record<string, { onHand: number; threshold: number }> = {};
        rows.forEach((r) => {
          init[r.product_id] = { onHand: r.quantity_on_hand, threshold: r.reorder_threshold };
        });
        setEdits(init);
      })
      .catch((e) => setErr(e.message));
  };

  useEffect(load, []);

  if (user?.role !== "admin") {
    return <div className="max-w-3xl mx-auto px-4 py-12">Administrator privileges required.</div>;
  }

  const saveRow = async (row: InventoryRecord) => {
    const val = edits[row.product_id];
    if (!val) return;
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/bff/inventory/${row.product_id}`, {
        method: "PUT",
        body: JSON.stringify({
          sku: row.sku,
          quantity_on_hand: Number(val.onHand),
          reorder_threshold: Number(val.threshold),
          reason: "admin_console_adjustment",
        }),
      });
      setMsg(`Updated stock for ${row.sku}.`);
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to update inventory.");
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">
      <div>
        <Link href="/admin" className="text-xs text-brand-teal hover:underline">← Admin Dashboard</Link>
        <h1 className="text-2xl font-bold text-gray-900 mt-1">Inventory Management</h1>
        <p className="text-sm text-gray-500">Directly reads &amp; updates Primary PostgreSQL 16 (`inventory_db`).</p>
      </div>

      {err && <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-700">{err}</div>}
      {msg && <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">{msg}</div>}

      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-gray-500 uppercase border-b border-gray-200">
            <tr>
              <th className="py-2">SKU</th>
              <th className="py-2">On Hand</th>
              <th className="py-2">Reserved</th>
              <th className="py-2">Available</th>
              <th className="py-2">Threshold</th>
              <th className="py-2">Status</th>
              <th className="py-2 text-right">Save</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {items.map((item) => (
              <tr key={item.product_id} className={item.is_low_stock ? "bg-amber-50/50" : ""}>
                <td className="py-2.5 font-mono font-semibold">{item.sku}</td>
                <td className="py-2.5">
                  <input
                    type="number"
                    min={item.quantity_reserved}
                    value={edits[item.product_id]?.onHand ?? item.quantity_on_hand}
                    onChange={(e) =>
                      setEdits({
                        ...edits,
                        [item.product_id]: {
                          onHand: Number(e.target.value),
                          threshold: edits[item.product_id]?.threshold ?? item.reorder_threshold,
                        },
                      })
                    }
                    className="w-24 rounded border border-gray-300 px-2 py-1 text-sm"
                  />
                </td>
                <td className="py-2.5">{item.quantity_reserved}</td>
                <td className="py-2.5 font-bold">{item.quantity_available}</td>
                <td className="py-2.5">
                  <input
                    type="number"
                    min={0}
                    value={edits[item.product_id]?.threshold ?? item.reorder_threshold}
                    onChange={(e) =>
                      setEdits({
                        ...edits,
                        [item.product_id]: {
                          onHand: edits[item.product_id]?.onHand ?? item.quantity_on_hand,
                          threshold: Number(e.target.value),
                        },
                      })
                    }
                    className="w-20 rounded border border-gray-300 px-2 py-1 text-sm"
                  />
                </td>
                <td className="py-2.5">
                  <span
                    className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                      item.is_low_stock ? "bg-amber-200 text-amber-900" : "bg-emerald-100 text-emerald-800"
                    }`}
                  >
                    {item.is_low_stock ? "Low Stock" : "Healthy"}
                  </span>
                </td>
                <td className="py-2.5 text-right">
                  <button
                    onClick={() => saveRow(item)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-brand-navy hover:bg-brand-slate text-white text-xs font-semibold"
                  >
                    <Save className="w-3.5 h-3.5" /> Save
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
