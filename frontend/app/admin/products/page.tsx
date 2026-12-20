"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";
import { apiFetch } from "@/services/api";
import { useAuth } from "@/hooks/useAuth";
import { formatMoney, type Category, type Product, type ProductListResponse } from "@/types";

export default function AdminProductsPage() {
  const { user } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [form, setForm] = useState({
    sku: "",
    name: "",
    category_id: "",
    price_dollars: "",
    brand: "",
    short_description: "",
    image_url: "",
    is_featured: false,
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    Promise.all([
      apiFetch<ProductListResponse>("/api/bff/products?page_size=50&include_inactive=true"),
      apiFetch<Category[]>("/api/bff/products/categories"),
    ])
      .then(([p, c]) => {
        setProducts(p.items);
        setCategories(c);
        if (c.length > 0 && !form.category_id) {
          setForm((prev) => ({ ...prev, category_id: c[0].id }));
        }
      })
      .catch((e) => setErr(e.message));
  };

  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (user?.role !== "admin") {
    return <div className="max-w-3xl mx-auto px-4 py-12">Administrator privileges required.</div>;
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      const created = await apiFetch<Product>("/api/bff/products", {
        method: "POST",
        body: JSON.stringify({
          sku: form.sku,
          name: form.name,
          category_id: form.category_id,
          price_cents: Math.round(Number(form.price_dollars) * 100),
          brand: form.brand || null,
          short_description: form.short_description || null,
          is_featured: form.is_featured,
          images: form.image_url ? [{ url: form.image_url, is_primary: true }] : [],
        }),
      });
      setMsg(`Created product ${created.sku} (Redis catalog cache invalidated automatically).`);
      setForm({ ...form, sku: "", name: "", price_dollars: "", short_description: "", image_url: "" });
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to create product.");
    }
  };

  const handleArchive = async (id: string) => {
    if (!confirm("Archive this product?")) return;
    await apiFetch(`/api/bff/products/${id}`, { method: "DELETE" });
    load();
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Link href="/admin" className="text-xs text-brand-teal hover:underline">← Admin Dashboard</Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-1">Product Catalog Management</h1>
        </div>
      </div>

      {err && <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-700">{err}</div>}
      {msg && <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">{msg}</div>}

      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
        <h2 className="font-bold text-gray-900 flex items-center gap-2 mb-4">
          <Plus className="w-4 h-4 text-brand-amber" /> Create New Product
        </h2>
        <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
          <input required placeholder="SKU (e.g. CM-NEW-001)" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} className="rounded-lg border border-gray-300 px-3 py-2" />
          <input required placeholder="Product Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded-lg border border-gray-300 px-3 py-2" />
          <select required value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} className="rounded-lg border border-gray-300 px-3 py-2">
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input required type="number" step="0.01" min="0" placeholder="Price ($)" value={form.price_dollars} onChange={(e) => setForm({ ...form, price_dollars: e.target.value })} className="rounded-lg border border-gray-300 px-3 py-2" />
          <input placeholder="Brand" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} className="rounded-lg border border-gray-300 px-3 py-2" />
          <input placeholder="Primary Image URL" value={form.image_url} onChange={(e) => setForm({ ...form, image_url: e.target.value })} className="rounded-lg border border-gray-300 px-3 py-2 sm:col-span-2" />
          <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 px-2">
            <input type="checkbox" checked={form.is_featured} onChange={(e) => setForm({ ...form, is_featured: e.target.checked })} />
            Featured
          </label>
          <input placeholder="Short Description" value={form.short_description} onChange={(e) => setForm({ ...form, short_description: e.target.value })} className="rounded-lg border border-gray-300 px-3 py-2 sm:col-span-3" />
          <button type="submit" className="rounded-lg bg-brand-amber hover:bg-brand-amberDark text-brand-navy font-bold py-2">
            Create Product
          </button>
        </form>
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-gray-500 uppercase border-b border-gray-200">
            <tr>
              <th className="py-2">SKU</th>
              <th className="py-2">Name</th>
              <th className="py-2">Category</th>
              <th className="py-2">Price</th>
              <th className="py-2">Status</th>
              <th className="py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {products.map((p) => (
              <tr key={p.id}>
                <td className="py-2.5 font-mono text-xs">{p.sku}</td>
                <td className="py-2.5 font-medium">{p.name}</td>
                <td className="py-2.5 text-gray-500">{p.category_name}</td>
                <td className="py-2.5 font-semibold">{formatMoney(p.price_cents)}</td>
                <td className="py-2.5">
                  <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${p.is_active ? "bg-emerald-100 text-emerald-800" : "bg-gray-200 text-gray-600"}`}>
                    {p.is_active ? "Active" : "Archived"}
                  </span>
                </td>
                <td className="py-2.5 text-right">
                  {p.is_active && (
                    <button onClick={() => handleArchive(p.id)} className="text-rose-600 hover:text-rose-800 p-1" aria-label="Archive product">
                      <Trash2 className="w-4 h-4 inline" />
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
