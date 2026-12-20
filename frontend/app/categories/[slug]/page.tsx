"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, SlidersHorizontal } from "lucide-react";
import { apiFetch } from "@/services/api";
import { ProductCard } from "@/components/ProductCard";
import type { ProductListResponse } from "@/types";

export default function CategoryBrowsePage() {
  const params = useParams<{ slug: string }>();
  const [data, setData] = useState<ProductListResponse | null>(null);
  const [sortBy, setSortBy] = useState("rating");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!params?.slug) return;
    setLoading(true);
    apiFetch<ProductListResponse>(
      `/api/bff/products?category=${encodeURIComponent(params.slug)}&sort_by=${sortBy}&page_size=36`
    )
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [params?.slug, sortBy]);

  const title = (params?.slug || "").replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  return (
    <div className="min-h-screen bg-slate-50">
      <section className="relative overflow-hidden bg-gradient-to-r from-brand-navy via-slate-900 to-slate-800 text-white">
        <div className="max-w-7xl mx-auto px-4 py-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <Link
              href="/categories"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:underline mb-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> All Departments
            </Link>
            <h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              {data ? `${data.total} curated electronics ready for fast delivery` : "Loading department..."}
            </p>
          </div>

          <div className="flex items-center gap-2 bg-white/10 backdrop-blur-md border border-white/15 rounded-xl px-3 py-2 text-xs">
            <SlidersHorizontal className="w-4 h-4 text-brand-amber" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort category products"
              className="bg-transparent text-white font-semibold focus:outline-none cursor-pointer"
            >
              <option value="rating" className="text-gray-900">Top Rated</option>
              <option value="price_asc" className="text-gray-900">Price: Low to High</option>
              <option value="price_desc" className="text-gray-900">Price: High to Low</option>
              <option value="newest" className="text-gray-900">Newest</option>
            </select>
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 py-8">
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-80 rounded-2xl bg-gray-200 animate-pulse" />
            ))}
          </div>
        ) : data && data.items.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {data.items.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-gray-500">
            No active products in this category yet.
          </div>
        )}
      </div>
    </div>
  );
}
