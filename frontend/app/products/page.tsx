"use client";

import React, { useEffect, useState } from "react";
import { SlidersHorizontal, Sparkles } from "lucide-react";
import { apiFetch } from "@/services/api";
import { ProductCard } from "@/components/ProductCard";
import type { Category, ProductListResponse } from "@/types";

export default function ProductsPage() {
  const [data, setData] = useState<ProductListResponse | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [category, setCategory] = useState("");
  const [sortBy, setSortBy] = useState("rating");
  const [maxPrice, setMaxPrice] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<Category[]>("/api/bff/products/categories")
      .then(setCategories)
      .catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ page: String(page), page_size: "12", sort_by: sortBy });
    if (category) params.set("category", category);
    if (maxPrice && !Number.isNaN(Number(maxPrice))) {
      params.set("max_price_cents", String(Math.round(Number(maxPrice) * 100)));
    }
    apiFetch<ProductListResponse>(`/api/bff/products?${params.toString()}`)
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [category, sortBy, maxPrice, page]);

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Dark Glass Catalog Header */}
      <section className="relative overflow-hidden bg-gradient-to-r from-brand-navy via-slate-900 to-indigo-950 text-white">
        <div className="animate-float-orb pointer-events-none absolute -top-20 right-10 w-72 h-72 rounded-full bg-brand-amber/15 blur-3xl" />
        <div className="max-w-7xl mx-auto px-4 py-9 space-y-5 relative z-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <Sparkles className="w-3.5 h-3.5" /> Complete CloudMart Electronics Catalog
              </span>
              <h1 className="text-3xl font-extrabold tracking-tight mt-1">All Products</h1>
              <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                {data ? `Showing ${data.items.length} of ${data.total} electronics` : "Loading catalog..."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-2 text-xs">
              <SlidersHorizontal className="w-4 h-4 text-brand-amber ml-2 hidden sm:block" />
              <input
                type="number"
                min="0"
                placeholder="Max price ($)"
                value={maxPrice}
                onChange={(e) => {
                  setMaxPrice(e.target.value);
                  setPage(1);
                }}
                className="w-32 rounded-xl bg-white/95 text-gray-900 px-3 py-2 text-xs font-medium focus:outline-none"
              />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                aria-label="Sort products"
                className="rounded-xl bg-white/95 text-gray-900 px-3 py-2 text-xs font-semibold focus:outline-none"
              >
                <option value="rating">Top Rated</option>
                <option value="newest">Newest Arrivals</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>
            </div>
          </div>

          {/* Interactive Department Filter Pills */}
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => {
                setCategory("");
                setPage(1);
              }}
              className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                category === ""
                  ? "bg-brand-amber text-brand-navy shadow"
                  : "bg-white/10 text-slate-200 hover:bg-white/20"
              }`}
            >
              All Departments
            </button>
            {categories.map((c) => (
              <button
                type="button"
                key={c.id}
                onClick={() => {
                  setCategory(c.slug);
                  setPage(1);
                }}
                className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                  category === c.slug
                    ? "bg-brand-amber text-brand-navy shadow"
                    : "bg-white/10 text-slate-200 hover:bg-white/20"
                }`}
              >
                {c.name} ({c.product_count})
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 py-8">
        {error && <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700 mb-6">{error}</div>}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-80 rounded-2xl bg-gray-200 animate-pulse" />
            ))}
          </div>
        ) : data && data.items.length > 0 ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {data.items.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>

            {data.pages > 1 && (
              <div className="mt-10 flex justify-center items-center gap-3">
                <button
                  disabled={page <= 1}
                  onClick={() => {
                    setPage((p) => p - 1);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className="px-4 py-2 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-sm font-semibold shadow-sm disabled:opacity-40 transition"
                >
                  ← Previous
                </button>
                <span className="px-4 py-2 rounded-xl bg-brand-navy text-white text-xs font-bold">
                  Page {data.page} of {data.pages}
                </span>
                <button
                  disabled={page >= data.pages}
                  onClick={() => {
                    setPage((p) => p + 1);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className="px-4 py-2 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-sm font-semibold shadow-sm disabled:opacity-40 transition"
                >
                  Next →
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-gray-500">
            No products match the selected filters.
          </div>
        )}
      </div>
    </div>
  );
}
