"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { apiFetch } from "@/services/api";
import { ProductCard } from "@/components/ProductCard";
import type { ProductListResponse } from "@/types";

function SearchResultsInner() {
  const searchParams = useSearchParams();
  const q = searchParams.get("q") || "";
  const [data, setData] = useState<ProductListResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!q.trim()) {
      setData(null);
      return;
    }
    setLoading(true);
    apiFetch<ProductListResponse>(`/api/bff/products/search?q=${encodeURIComponent(q)}&page_size=24`)
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [q]);

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <h1 className="text-2xl font-bold text-gray-900">
        {q ? `Search results for "${q}"` : "Search CloudMart"}
      </h1>
      <p className="text-sm text-gray-500 mt-1 mb-6">
        {data ? `${data.total} matching product(s)` : "Enter a keyword in the top search bar."}
      </p>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-80 rounded-xl bg-gray-200 animate-pulse" />
          ))}
        </div>
      ) : data && data.items.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {data.items.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center space-y-3">
          <div className="text-gray-600 font-medium">No matching products found.</div>
          <Link href="/products" className="inline-block text-sm font-semibold text-brand-teal hover:underline">
            Browse all products →
          </Link>
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="max-w-7xl mx-auto px-4 py-8">Loading search...</div>}>
      <SearchResultsInner />
    </Suspense>
  );
}
