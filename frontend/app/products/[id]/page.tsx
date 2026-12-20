"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, ShoppingCart, Star, Truck, Zap } from "lucide-react";
import { apiFetch } from "@/services/api";
import { useAuth } from "@/hooks/useAuth";
import { RelatedProductsSlider } from "@/components/RelatedProductsSlider";
import { formatMoney, type InventoryRecord, type Product } from "@/types";

export default function ProductDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, refreshCartCount } = useAuth();

  const [product, setProduct] = useState<Product | null>(null);
  const [inventory, setInventory] = useState<InventoryRecord | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  useEffect(() => {
    if (!params?.id) return;
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    setQuantity(1);
    setFeedback(null);
    setLoading(true);
    Promise.all([
      apiFetch<Product>(`/api/bff/products/${params.id}`),
      apiFetch<InventoryRecord>(`/api/bff/inventory/${params.id}`).catch(() => null),
    ])
      .then(([prod, inv]) => {
        setProduct(prod);
        setInventory(inv);
      })
      .catch((err) => setFeedback({ type: "err", msg: err.message }))
      .finally(() => setLoading(false));
  }, [params?.id]);

  useEffect(() => {
    if (!loading && product?.id) {
      window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    }
  }, [loading, product?.id]);

  const handleAddToCart = async () => {
    if (!product) return;
    if (!user) {
      router.push(`/login?next=/products/${product.id}`);
      return;
    }
    setAdding(true);
    setFeedback(null);
    try {
      await apiFetch("/api/bff/cart/items", {
        method: "POST",
        body: JSON.stringify({ product_id: product.id, quantity }),
      });
      await refreshCartCount();
      setFeedback({ type: "ok", msg: `Added ${quantity} × ${product.name} to your cart.` });
    } catch (err) {
      setFeedback({ type: "err", msg: err instanceof Error ? err.message : "Failed to add to cart." });
    } finally {
      setAdding(false);
    }
  };

  const handleBuyNow = () => {
    if (!product) return;
    const checkoutUrl = `/checkout?buy_now=${encodeURIComponent(product.id)}&qty=${quantity}`;
    if (!user) {
      router.push(`/login?next=${encodeURIComponent(checkoutUrl)}`);
      return;
    }
    router.push(checkoutUrl);
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-10 grid grid-cols-1 lg:grid-cols-2 gap-10">
        <div className="h-96 bg-gray-200 rounded-xl animate-pulse" />
        <div className="space-y-4">
          <div className="h-8 w-3/4 bg-gray-200 rounded animate-pulse" />
          <div className="h-24 bg-gray-200 rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-bold text-gray-900">Product Not Found</h1>
        <Link href="/products" className="mt-4 inline-block text-brand-teal font-semibold hover:underline">
          ← Back to Catalog
        </Link>
      </div>
    );
  }

  const image =
    product.images?.find((i) => i.is_primary)?.url ||
    product.images?.[0]?.url ||
    "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=800&q=80";

  const available = inventory?.quantity_available ?? 10;
  const inStock = inventory ? inventory.in_stock : true;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <nav className="text-xs text-gray-500 mb-6 flex items-center gap-2">
        <Link href="/" className="hover:underline">Home</Link>
        <span>/</span>
        <Link href="/products" className="hover:underline">Products</Link>
        {product.category_slug && (
          <>
            <span>/</span>
            <Link href={`/categories/${product.category_slug}`} className="hover:underline">
              {product.category_name}
            </Link>
          </>
        )}
      </nav>

      <div className="bg-white rounded-2xl border border-gray-200 p-6 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-10 shadow-sm">
        <div className="lg:col-span-6">
          <div className="aspect-[4/3] rounded-xl overflow-hidden bg-gray-100 border border-gray-100">
            <img src={image} alt={product.name} className="w-full h-full object-cover" />
          </div>
        </div>

        <div className="lg:col-span-6 flex flex-col">
          <div className="text-xs font-semibold uppercase tracking-wide text-brand-teal">
            {product.brand || "CloudMart"} · SKU {product.sku}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mt-1">{product.name}</h1>

          <div className="flex items-center gap-2 mt-2 text-sm">
            <div className="flex items-center text-amber-500">
              <Star className="w-4 h-4 fill-current" />
              <span className="ml-1 font-semibold text-gray-900">{product.rating_avg.toFixed(1)}</span>
            </div>
            <span className="text-gray-400">({product.rating_count} ratings)</span>
          </div>

          <div className="mt-5 pb-5 border-b border-gray-200 flex items-baseline gap-3">
            <span className="text-3xl font-extrabold text-gray-900">
              {formatMoney(product.price_cents, product.currency)}
            </span>
            {product.compare_at_price_cents && product.compare_at_price_cents > product.price_cents && (
              <span className="text-base text-gray-400 line-through">
                {formatMoney(product.compare_at_price_cents, product.currency)}
              </span>
            )}
          </div>

          <p className="mt-5 text-sm text-gray-700 leading-relaxed">{product.description}</p>

          {product.attributes && Object.keys(product.attributes).length > 0 && (
            <div className="mt-5 grid grid-cols-2 gap-2">
              {Object.entries(product.attributes).map(([k, v]) => (
                <div key={k} className="rounded-lg bg-gray-50 border border-gray-200 px-3 py-2 text-xs">
                  <div className="text-gray-500 uppercase">{k.replace(/_/g, " ")}</div>
                  <div className="font-semibold text-gray-900 mt-0.5">{String(v)}</div>
                </div>
              ))}
            </div>
          )}

          {/* Stock Status */}
          <div className="mt-6 flex items-center gap-2 text-sm">
            {inStock ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span className="font-semibold text-emerald-700">
                  In Stock {inventory ? `(${available} available)` : ""}
                </span>
                {inventory?.is_low_stock && (
                  <span className="text-xs px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                    Low Stock — Order Soon
                  </span>
                )}
              </>
            ) : (
              <>
                <AlertCircle className="w-4 h-4 text-red-600" />
                <span className="font-semibold text-red-700">Out of Stock</span>
              </>
            )}
          </div>

          {/* Quantity & CTA */}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
              Qty
              <input
                type="number"
                min={1}
                max={Math.max(1, Math.min(20, available))}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                className="w-20 rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </label>

            <button
              onClick={handleAddToCart}
              disabled={!inStock || adding}
              className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-brand-amber hover:bg-brand-amberDark text-brand-navy font-bold text-sm transition disabled:opacity-50"
            >
              <ShoppingCart className="w-4 h-4" />
              {adding ? "Adding..." : "Add to Cart"}
            </button>

            <button
              onClick={handleBuyNow}
              disabled={!inStock}
              className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-brand-navy hover:bg-brand-slate text-white font-bold text-sm transition disabled:opacity-50"
            >
              <Zap className="w-4 h-4 text-brand-amber" />
              Buy Now
            </button>

            <Link
              href="/cart"
              className="px-4 py-3 rounded-xl border border-gray-300 hover:bg-gray-50 text-sm font-semibold text-gray-800"
            >
              View Cart
            </Link>
          </div>

          {feedback && (
            <div
              className={`mt-4 rounded-lg px-4 py-3 text-sm ${
                feedback.type === "ok"
                  ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                  : "bg-red-50 border border-red-200 text-red-700"
              }`}
            >
              {feedback.msg}
            </div>
          )}

          <div className="mt-6 pt-4 border-t border-gray-100 flex items-center gap-2 text-xs text-gray-500">
            <Truck className="w-4 h-4 text-brand-teal" />
            Free shipping on orders over $100 · Protected by CloudMart Saga Checkout Guarantee
          </div>
        </div>
      </div>

      {/* Same-Category Related & Recommended Products Slider */}
      <RelatedProductsSlider
        currentProductId={product.id}
        categorySlug={product.category_slug}
        categoryName={product.category_name}
      />
    </div>
  );
}
