"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ProductCard } from "@/components/ProductCard";
import type { Product } from "@/types";

interface ProductShelfSliderProps {
  title: string;
  badge?: string;
  seeAllHref: string;
  seeAllLabel?: string;
  products: Product[];
}

export function ProductShelfSlider({
  title,
  badge,
  seeAllHref,
  seeAllLabel = "See more",
  products,
}: ProductShelfSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(true);

  const syncButtons = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 8);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);

  useEffect(() => {
    syncButtons();
    window.addEventListener("resize", syncButtons);
    return () => window.removeEventListener("resize", syncButtons);
  }, [products, syncButtons]);

  const scroll = (dir: "left" | "right") => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(300, Math.round(el.clientWidth * 0.85));
    el.scrollBy({ left: dir === "right" ? step : -step, behavior: "smooth" });
  };

  if (!products.length) return null;

  return (
    <section className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-lg sm:text-xl font-bold text-gray-900">{title}</h2>
          {badge && (
            <span className="px-2.5 py-0.5 rounded bg-rose-600 text-white text-[11px] font-bold uppercase tracking-wide">
              {badge}
            </span>
          )}
          <Link href={seeAllHref} className="text-xs sm:text-sm font-semibold text-brand-teal hover:underline">
            {seeAllLabel} →
          </Link>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => scroll("left")}
            disabled={!canLeft}
            aria-label={`Scroll ${title} left`}
            className="w-8 h-8 rounded-full border border-gray-300 bg-white hover:bg-gray-50 flex items-center justify-center text-gray-700 transition disabled:opacity-30"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => scroll("right")}
            disabled={!canRight}
            aria-label={`Scroll ${title} right`}
            className="w-8 h-8 rounded-full border border-gray-300 bg-white hover:bg-gray-50 flex items-center justify-center text-gray-700 transition disabled:opacity-30"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="relative">
        {canLeft && (
          <button
            type="button"
            onClick={() => scroll("left")}
            aria-label="Scroll left"
            className="hidden md:flex absolute -left-2 top-1/2 -translate-y-1/2 z-10 w-10 h-16 rounded-md bg-white/95 hover:bg-white border border-gray-200 shadow-md items-center justify-center text-gray-800 transition"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}

        <div
          ref={trackRef}
          onScroll={syncButtons}
          className="no-scrollbar flex gap-4 overflow-x-auto scroll-smooth snap-x snap-mandatory pb-1"
        >
          {products.map((product) => (
            <div key={product.id} className="snap-start shrink-0 w-[250px] sm:w-[270px]">
              <ProductCard product={product} />
            </div>
          ))}
        </div>

        {canRight && (
          <button
            type="button"
            onClick={() => scroll("right")}
            aria-label="Scroll right"
            className="hidden md:flex absolute -right-2 top-1/2 -translate-y-1/2 z-10 w-10 h-16 rounded-md bg-white/95 hover:bg-white border border-gray-200 shadow-md items-center justify-center text-gray-800 transition"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}
      </div>
    </section>
  );
}
