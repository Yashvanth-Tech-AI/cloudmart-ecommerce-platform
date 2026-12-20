"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import { apiFetch } from "@/services/api";
import { ProductCard } from "@/components/ProductCard";
import type { Product, ProductListResponse } from "@/types";

interface RelatedProductsSliderProps {
  currentProductId: string;
  categorySlug?: string | null;
  categoryName?: string | null;
}

export function RelatedProductsSlider({
  currentProductId,
  categorySlug,
  categoryName,
}: RelatedProductsSliderProps) {
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [isHovering, setIsHovering] = useState(false);
  const trackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    if (trackRef.current) {
      trackRef.current.scrollLeft = 0;
    }
    const url = categorySlug
      ? `/api/bff/products?category=${encodeURIComponent(categorySlug)}&sort_by=rating&page_size=20`
      : `/api/bff/products?sort_by=rating&page_size=16`;

    apiFetch<ProductListResponse>(url)
      .then((res) => {
        if (!active) return;
        const filtered = (res.items || []).filter((p) => p.id !== currentProductId);
        setItems(filtered.slice(0, 16));
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [currentProductId, categorySlug]);

  const updateScrollButtons = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);

  useEffect(() => {
    updateScrollButtons();
    window.addEventListener("resize", updateScrollButtons);
    return () => window.removeEventListener("resize", updateScrollButtons);
  }, [items, updateScrollButtons]);

  const slideBy = useCallback((direction: "left" | "right") => {
    const el = trackRef.current;
    if (!el) return;
    const distance = Math.max(290, Math.round(el.clientWidth * 0.8));
    if (direction === "right" && el.scrollLeft + el.clientWidth >= el.scrollWidth - 12) {
      el.scrollTo({ left: 0, behavior: "smooth" });
      return;
    }
    el.scrollBy({
      left: direction === "right" ? distance : -distance,
      behavior: "smooth",
    });
  }, []);

  // Gentle auto-slide every 4.5s (pauses automatically while user hovers)
  useEffect(() => {
    if (loading || items.length <= 3 || isHovering) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const timer = window.setInterval(() => slideBy("right"), 4500);
    return () => window.clearInterval(timer);
  }, [loading, items.length, isHovering, slideBy]);

  if (!loading && items.length === 0) return null;

  return (
    <section
      className="mt-12"
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-brand-teal">
            <Sparkles className="w-3.5 h-3.5 text-brand-amber" />
            Recommended For You
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mt-0.5">
            {categoryName ? `More in ${categoryName}` : "Related Electronics"}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          {categorySlug && (
            <Link
              href={`/categories/${categorySlug}`}
              className="text-xs sm:text-sm font-semibold text-brand-teal hover:underline mr-2"
            >
              View all in {categoryName || "category"} →
            </Link>
          )}
          <button
            type="button"
            onClick={() => slideBy("left")}
            disabled={!canScrollLeft}
            aria-label="Scroll related products left"
            className="w-9 h-9 rounded-full border border-gray-300 bg-white hover:bg-gray-50 flex items-center justify-center text-gray-700 shadow-sm transition disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => slideBy("right")}
            aria-label="Scroll related products right"
            className="w-9 h-9 rounded-full border border-gray-300 bg-white hover:bg-gray-50 flex items-center justify-center text-gray-700 shadow-sm transition disabled:opacity-35"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex gap-4 overflow-hidden">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="shrink-0 w-[265px] sm:w-[280px] h-80 rounded-xl bg-gray-200 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="relative group">
          {/* Left Floating Arrow */}
          {canScrollLeft && (
            <button
              type="button"
              onClick={() => slideBy("left")}
              aria-label="Previous related products"
              className="hidden md:flex absolute -left-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/95 hover:bg-white border border-gray-200 shadow-lg items-center justify-center text-gray-800 transition"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}

          {/* Scroll-Snap Sliding Track */}
          <div
            ref={trackRef}
            onScroll={updateScrollButtons}
            className="no-scrollbar flex gap-4 overflow-x-auto scroll-smooth snap-x snap-mandatory pb-2"
          >
            {items.map((item) => (
              <div key={item.id} className="snap-start shrink-0 w-[260px] sm:w-[280px]">
                <ProductCard product={item} />
              </div>
            ))}
          </div>

          {/* Right Floating Arrow */}
          {canScrollRight && (
            <button
              type="button"
              onClick={() => slideBy("right")}
              aria-label="Next related products"
              className="hidden md:flex absolute -right-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/95 hover:bg-white border border-gray-200 shadow-lg items-center justify-center text-gray-800 transition"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}
        </div>
      )}
    </section>
  );
}
