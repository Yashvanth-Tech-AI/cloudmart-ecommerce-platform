"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Layers, Sparkles } from "lucide-react";
import { apiFetch } from "@/services/api";
import { TiltCard } from "@/components/TiltCard";
import type { Category } from "@/types";

export default function CategoriesIndexPage() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<Category[]>("/api/bff/products/categories")
      .then(setCategories)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const totalProducts = categories.reduce((sum, c) => sum + (c.product_count || 0), 0);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 via-gray-50 to-slate-100">
      {/* Modern Glassmorphic Hero Header */}
      <section className="relative overflow-hidden bg-gradient-to-br from-brand-navy via-slate-900 to-indigo-950 text-white">
        <div className="animate-float-orb pointer-events-none absolute -top-24 -right-24 w-96 h-96 rounded-full bg-brand-amber/15 blur-3xl" />
        <div className="animate-float-orb pointer-events-none absolute -bottom-24 -left-24 w-80 h-80 rounded-full bg-sky-500/15 blur-3xl" />

        <div className="max-w-7xl mx-auto px-4 py-12 relative z-10 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-amber-300">
              <Sparkles className="w-3.5 h-3.5" /> Interactive 3D Department Showcase
            </span>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
              Explore Electronics Departments
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl">
              Discover flagship hardware across {categories.length || 10} curated tech departments backed by
              real-time stock levels and Express Buy Now checkout.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 px-5 py-3 text-center">
              <div className="text-2xl font-extrabold text-brand-amber">{categories.length || 10}</div>
              <div className="text-[11px] text-slate-300 uppercase tracking-wider">Departments</div>
            </div>
            <div className="rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 px-5 py-3 text-center">
              <div className="text-2xl font-extrabold text-emerald-300">{totalProducts || 136}</div>
              <div className="text-[11px] text-slate-300 uppercase tracking-wider">In-Stock Tech</div>
            </div>
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 py-10">
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-64 rounded-2xl bg-gray-200 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {categories.map((cat) => (
              <TiltCard key={cat.id} maxTilt={7} className="rounded-2xl">
                <Link
                  href={`/categories/${cat.slug}`}
                  className="group relative block h-64 rounded-2xl overflow-hidden bg-brand-navy border border-gray-200/80 shadow-md hover:shadow-2xl transition-shadow"
                >
                  {cat.image_url && (
                    <img
                      src={cat.image_url}
                      alt={cat.name}
                      className="absolute inset-0 w-full h-full object-cover opacity-80 group-hover:scale-110 transition duration-500"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/55 to-transparent" />

                  <div className="absolute top-4 left-4 right-4 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/45 backdrop-blur-md border border-white/15 text-xs font-bold text-white">
                      <Layers className="w-3.5 h-3.5 text-brand-amber" />
                      {cat.product_count} products
                    </span>
                    <span className="w-9 h-9 rounded-full bg-white/15 group-hover:bg-brand-amber text-white group-hover:text-brand-navy backdrop-blur-md border border-white/20 flex items-center justify-center transition">
                      <ArrowUpRight className="w-4 h-4" />
                    </span>
                  </div>

                  <div className="absolute bottom-0 inset-x-0 p-5 text-white">
                    <h2 className="text-xl font-extrabold tracking-tight group-hover:text-brand-amber transition">
                      {cat.name}
                    </h2>
                    {cat.description && (
                      <p className="text-xs text-slate-200/90 mt-1.5 line-clamp-2 leading-relaxed">
                        {cat.description}
                      </p>
                    )}
                  </div>
                </Link>
              </TiltCard>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
