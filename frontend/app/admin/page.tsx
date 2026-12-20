"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Boxes, DollarSign, Package, ShoppingBag } from "lucide-react";
import { apiFetch } from "@/services/api";
import { useAuth } from "@/hooks/useAuth";
import { formatMoney, type InventoryRecord, type Order, type ProductListResponse } from "@/types";

export default function AdminDashboardPage() {
  const { user, loading: authLoading } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [lowStock, setLowStock] = useState<InventoryRecord[]>([]);
  const [productTotal, setProductTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading || user?.role !== "admin") return;
    Promise.all([
      apiFetch<Order[]>("/api/bff/orders?all=true&limit=100").catch(() => []),
      apiFetch<InventoryRecord[]>("/api/bff/inventory/low-stock").catch(() => []),
      apiFetch<ProductListResponse>("/api/bff/products?page_size=1&include_inactive=true").catch(() => null),
    ])
      .then(([ords, low, prods]) => {
        setOrders(ords);
        setLowStock(low);
        setProductTotal(prods?.total || 0);
      })
      .finally(() => setLoading(false));
  }, [authLoading, user]);

  if (authLoading) return <div className="max-w-7xl mx-auto px-4 py-10">Checking permissions...</div>;
  if (!user || user.role !== "admin") {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-bold text-gray-900">Administrator Access Required</h1>
        <p className="text-sm text-gray-500 mt-2">Your account does not have the `admin` role.</p>
      </div>
    );
  }

  const revenueCents = orders
    .filter((o) => ["CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED"].includes(o.status))
    .reduce((sum, o) => sum + o.total_cents, 0);

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Admin Operations Dashboard</h1>
          <p className="text-sm text-gray-500">Manage products, inventory thresholds, and order fulfillment across microservices.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href="/admin/products" className="px-4 py-2 rounded-lg bg-brand-navy text-white font-semibold hover:bg-brand-slate">
            Product Management
          </Link>
          <Link href="/admin/inventory" className="px-4 py-2 rounded-lg bg-brand-navy text-white font-semibold hover:bg-brand-slate">
            Inventory Control
          </Link>
          <Link href="/admin/orders" className="px-4 py-2 rounded-lg bg-brand-amber text-brand-navy font-bold hover:bg-brand-amberDark">
            Order Fulfillment
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="card-3d-lift bg-white rounded-2xl border border-gray-200 p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500 uppercase">
            <span>Gross Revenue</span>
            <DollarSign className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-extrabold text-gray-900 mt-2">
            {loading ? "..." : formatMoney(revenueCents)}
          </div>
        </div>
        <div className="card-3d-lift bg-white rounded-2xl border border-gray-200 p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500 uppercase">
            <span>Total Orders</span>
            <Package className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-2xl font-extrabold text-gray-900 mt-2">{loading ? "..." : orders.length}</div>
        </div>
        <div className="card-3d-lift bg-white rounded-2xl border border-gray-200 p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500 uppercase">
            <span>Catalog Products</span>
            <ShoppingBag className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-extrabold text-gray-900 mt-2">{loading ? "..." : productTotal}</div>
        </div>
        <div className="card-3d-lift bg-white rounded-2xl border border-amber-300 p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-amber-800 uppercase">
            <span>Low-Stock Alerts</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-extrabold text-amber-700 mt-2">{loading ? "..." : lowStock.length}</div>
        </div>
      </div>

      {/* Low Stock Preview */}
      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-gray-900 flex items-center gap-2">
            <Boxes className="w-5 h-5 text-amber-600" /> Items Below Reorder Threshold
          </h2>
          <Link href="/admin/inventory" className="text-xs font-semibold text-brand-teal hover:underline">
            Manage All Inventory →
          </Link>
        </div>
        {lowStock.length === 0 ? (
          <p className="text-sm text-gray-500">All SKUs are above reorder thresholds.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-gray-500 uppercase border-b border-gray-200">
                <tr>
                  <th className="py-2">SKU</th>
                  <th className="py-2">On Hand</th>
                  <th className="py-2">Reserved</th>
                  <th className="py-2">Available</th>
                  <th className="py-2">Threshold</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {lowStock.map((item) => (
                  <tr key={item.product_id}>
                    <td className="py-2.5 font-mono font-semibold">{item.sku}</td>
                    <td className="py-2.5">{item.quantity_on_hand}</td>
                    <td className="py-2.5">{item.quantity_reserved}</td>
                    <td className="py-2.5 font-bold text-rose-600">{item.quantity_available}</td>
                    <td className="py-2.5 text-gray-500">{item.reorder_threshold}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
