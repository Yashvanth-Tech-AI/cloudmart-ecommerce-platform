"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ShoppingCart, Star, Zap } from "lucide-react";
import { apiFetch } from "@/services/api";
import { useAuth } from "@/hooks/useAuth";
import { formatMoney, type Product } from "@/types";

export function ProductCard({ product }: { product: Product }) {
  const { user, refreshCartCount } = useAuth();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);

  const primaryImage =
    product.images?.find((i) => i.is_primary)?.url ||
    product.images?.[0]?.url ||
    "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=600&q=80";

  const handleAddToCart = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (!user) {
      router.push(`/login?next=/products/${product.id}`);
      return;
    }
    setAdding(true);
    try {
      await apiFetch("/api/bff/cart/items", {
        method: "POST",
        body: JSON.stringify({ product_id: product.id, quantity: 1 }),
      });
      await refreshCartCount();
      setAdded(true);
      setTimeout(() => setAdded(false), 1800);
    } catch {
      router.push(`/products/${product.id}`);
    } finally {
      setAdding(false);
    }
  };

  const handleBuyNow = (e: React.MouseEvent) => {
    e.preventDefault();
    const checkoutUrl = `/checkout?buy_now=${encodeURIComponent(product.id)}&qty=1`;
    if (!user) {
      router.push(`/login?next=${encodeURIComponent(checkoutUrl)}`);
      return;
    }
    router.push(checkoutUrl);
  };

  const discountPct =
    product.compare_at_price_cents && product.compare_at_price_cents > product.price_cents
      ? Math.round(((product.compare_at_price_cents - product.price_cents) / product.compare_at_price_cents) * 100)
      : 0;

  return (
    <div className="card-3d-lift bg-white rounded-2xl border border-gray-200/90 hover:border-brand-amber/60 overflow-hidden shadow-sm flex flex-col">
      <Link
        href={`/products/${product.id}`}
        scroll={true}
        onClick={() => window.scrollTo({ top: 0, left: 0, behavior: "smooth" })}
        className="block relative aspect-[4/3] bg-gray-100 overflow-hidden"
      >
        <img
          src={primaryImage}
          alt={product.name}
          className="w-full h-full object-cover hover:scale-105 transition duration-300"
        />
        {discountPct > 0 && (
          <span className="absolute top-2.5 left-2.5 bg-rose-600 text-white text-xs font-bold px-2 py-0.5 rounded">
            -{discountPct}%
          </span>
        )}
        {product.is_featured && (
          <span className="absolute top-2.5 right-2.5 bg-brand-navy/90 text-brand-amber text-[11px] font-semibold px-2 py-0.5 rounded">
            Featured
          </span>
        )}
      </Link>

      <div className="p-4 flex flex-col flex-1">
        <div className="text-xs text-brand-teal font-medium mb-1">
          {product.brand || product.category_name || "CloudMart"}
        </div>
        <Link
          href={`/products/${product.id}`}
          scroll={true}
          onClick={() => window.scrollTo({ top: 0, left: 0, behavior: "smooth" })}
          className="font-semibold text-gray-900 hover:text-brand-teal line-clamp-2 leading-snug"
        >
          {product.name}
        </Link>
        {product.short_description && (
          <p className="text-xs text-gray-500 mt-1 line-clamp-2">{product.short_description}</p>
        )}

        <div className="flex items-center gap-1 mt-2 text-xs text-amber-500">
          <Star className="w-3.5 h-3.5 fill-current" />
          <span className="font-semibold text-gray-800">{product.rating_avg.toFixed(1)}</span>
          <span className="text-gray-400">({product.rating_count})</span>
        </div>

        <div className="mt-auto pt-3 space-y-2.5">
          <div className="flex items-baseline gap-2">
            <span className="text-lg font-bold text-gray-900">
              {formatMoney(product.price_cents, product.currency)}
            </span>
            {product.compare_at_price_cents && product.compare_at_price_cents > product.price_cents && (
              <span className="text-xs text-gray-400 line-through">
                {formatMoney(product.compare_at_price_cents, product.currency)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={handleAddToCart}
              disabled={adding}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg text-xs font-semibold bg-brand-amber hover:bg-brand-amberDark text-brand-navy transition disabled:opacity-50"
            >
              {added ? <Check className="w-3.5 h-3.5" /> : <ShoppingCart className="w-3.5 h-3.5" />}
              {added ? "Added" : adding ? "..." : "Add to Cart"}
            </button>

            <button
              onClick={handleBuyNow}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg text-xs font-semibold bg-brand-navy hover:bg-brand-slate text-white transition"
            >
              <Zap className="w-3.5 h-3.5 text-brand-amber" />
              Buy Now
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
