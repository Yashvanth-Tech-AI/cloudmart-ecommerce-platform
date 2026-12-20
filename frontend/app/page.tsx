"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Package,
  ShieldCheck,
  Sparkles,
  Truck,
  Zap,
} from "lucide-react";
import { apiFetch } from "@/services/api";
import { useAuth } from "@/hooks/useAuth";
import { ProductShelfSlider } from "@/components/ProductShelfSlider";
import { formatMoney, type Category, type Product, type ProductListResponse } from "@/types";

const HERO_SLIDES = [
  {
    eyebrow: "CloudMart Tech Event · Save up to 20%",
    title: "Workstations, 5K Displays & Pro Developer Gear",
    subtitle: "Upgrade your setup with AeroBook Studio laptops, 240Hz QD-OLED monitors, and 10GbE homelab hardware.",
    ctaLabel: "Shop Computing",
    ctaHref: "/categories/laptops-computing",
    secondaryLabel: "Explore All 136 Deals",
    secondaryHref: "/products",
    gradient: "from-slate-950 via-brand-navy to-sky-950",
    accent: "text-brand-amber",
    image: "https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=1000&q=80",
  },
  {
    eyebrow: "Cinema & Hi-Fi Spotlight",
    title: "OLED Evo 4K TVs & Dolby Atmos Audio",
    subtitle: "Experience reference-grade planar headphones, Atmos soundbars, and 144Hz OLED home theater displays.",
    ctaLabel: "Shop Audio & Hi-Fi",
    ctaHref: "/categories/audio-headphones",
    secondaryLabel: "Shop TVs & Theater",
    secondaryHref: "/categories/tvs-home-theater",
    gradient: "from-zinc-950 via-indigo-950 to-brand-navy",
    accent: "text-amber-300",
    image: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=1000&q=80",
  },
  {
    eyebrow: "Next-Gen Play & Aerial Cinema",
    title: "Handheld OLED Gaming, VR & 4K Camera Drones",
    subtitle: "Zero-drift Hall-effect controllers, 240Hz OLED monitors, and 5.1K foldable drones ready to ship.",
    ctaLabel: "Shop Gaming",
    ctaHref: "/categories/gaming-consoles",
    secondaryLabel: "Shop Cameras & Drones",
    secondaryHref: "/categories/cameras-drones",
    gradient: "from-brand-navy via-emerald-950 to-slate-950",
    accent: "text-emerald-300",
    image: "https://images.unsplash.com/photo-1593305841991-05c297ba4575?auto=format&fit=crop&w=1000&q=80",
  },
];

function BentoQuadCard({
  title,
  items,
  footerLabel,
  footerHref,
}: {
  title: string;
  items: Product[];
  footerLabel: string;
  footerHref: string;
}) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 sm:p-5 shadow-md flex flex-col justify-between">
      <h2 className="text-base sm:text-lg font-bold text-gray-900 mb-3 leading-snug">{title}</h2>
      <div className="grid grid-cols-2 gap-3 mb-4">
        {items.slice(0, 4).map((p) => {
          const img =
            p.images?.find((i) => i.is_primary)?.url ||
            p.images?.[0]?.url ||
            "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=400&q=80";
          return (
            <Link key={p.id} href={`/products/${p.id}`} className="group block">
              <div className="aspect-[4/3] rounded-lg overflow-hidden bg-gray-100 border border-gray-100">
                <img
                  src={img}
                  alt={p.name}
                  className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                />
              </div>
              <div className="text-xs font-medium text-gray-800 group-hover:text-brand-teal line-clamp-1 mt-1.5">
                {p.name}
              </div>
              <div className="text-[11px] font-bold text-gray-900">{formatMoney(p.price_cents, p.currency)}</div>
            </Link>
          );
        })}
      </div>
      <Link href={footerHref} className="text-xs font-semibold text-brand-teal hover:underline">
        {footerLabel}
      </Link>
    </div>
  );
}

export default function HomePage() {
  const { user } = useAuth();
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  const [categories, setCategories] = useState<Category[]>([]);
  const [deals, setDeals] = useState<Product[]>([]);
  const [laptops, setLaptops] = useState<Product[]>([]);
  const [audio, setAudio] = useState<Product[]>([]);
  const [mobile, setMobile] = useState<Product[]>([]);
  const [smartHome, setSmartHome] = useState<Product[]>([]);
  const [gaming, setGaming] = useState<Product[]>([]);
  const [cameras, setCameras] = useState<Product[]>([]);
  const [tvs, setTvs] = useState<Product[]>([]);
  const [desk, setDesk] = useState<Product[]>([]);
  const [network, setNetwork] = useState<Product[]>([]);
  const [wearables, setWearables] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (heroPaused) return;
    const t = window.setInterval(() => setHeroIdx((i) => (i + 1) % HERO_SLIDES.length), 5500);
    return () => window.clearInterval(t);
  }, [heroPaused]);

  useEffect(() => {
    Promise.all([
      apiFetch<Category[]>("/api/bff/products/categories"),
      apiFetch<Product[]>("/api/bff/products/featured?limit=16"),
      apiFetch<ProductListResponse>("/api/bff/products?category=laptops-computing&sort_by=rating&page_size=12"),
      apiFetch<ProductListResponse>("/api/bff/products?category=audio-headphones&sort_by=rating&page_size=10"),
      apiFetch<ProductListResponse>("/api/bff/products?category=smartphones-tablets&sort_by=rating&page_size=10"),
      apiFetch<ProductListResponse>("/api/bff/products?category=smart-home-iot&sort_by=rating&page_size=10"),
      apiFetch<ProductListResponse>("/api/bff/products?category=gaming-consoles&sort_by=rating&page_size=10"),
      apiFetch<ProductListResponse>("/api/bff/products?category=cameras-drones&sort_by=rating&page_size=10"),
      apiFetch<ProductListResponse>("/api/bff/products?category=tvs-home-theater&sort_by=rating&page_size=8"),
      apiFetch<ProductListResponse>("/api/bff/products?category=desk-accessories&sort_by=price_asc&page_size=10"),
      apiFetch<ProductListResponse>("/api/bff/products?category=networking-power&sort_by=rating&page_size=8"),
      apiFetch<ProductListResponse>("/api/bff/products?category=wearables-fitness&sort_by=rating&page_size=10"),
    ])
      .then(([cats, feat, lap, aud, mob, iot, gam, cam, tv, dsk, net, wrb]) => {
        setCategories(cats || []);
        setDeals(feat || []);
        setLaptops(lap.items || []);
        setAudio(aud.items || []);
        setMobile(mob.items || []);
        setSmartHome(iot.items || []);
        setGaming(gam.items || []);
        setCameras(cam.items || []);
        setTvs(tv.items || []);
        setDesk(dsk.items || []);
        setNetwork(net.items || []);
        setWearables(wrb.items || []);
      })
      .catch((err) => setError(err.message || "Unable to load catalog."))
      .finally(() => setLoading(false));
  }, []);

  const mobileAndWearables = useMemo(() => [...mobile.slice(0, 6), ...wearables.slice(0, 6)], [mobile, wearables]);
  const gamingAndTv = useMemo(() => [...gaming.slice(0, 6), ...tvs.slice(0, 6)], [gaming, tvs]);
  const camerasAndSmartHome = useMemo(() => [...cameras.slice(0, 6), ...smartHome.slice(0, 6)], [cameras, smartHome]);

  const slide = HERO_SLIDES[heroIdx];

  return (
    <div className="bg-[#EAEDED] dark:bg-[#0B1120] min-h-screen transition-colors duration-200">
      {/* 1. Full-Width Amazon-Style Rotating Hero Carousel */}
      <section
        onMouseEnter={() => setHeroPaused(true)}
        onMouseLeave={() => setHeroPaused(false)}
        className={`relative bg-gradient-to-r ${slide.gradient} text-white overflow-hidden`}
      >
        <div className="max-w-7xl mx-auto px-4 pt-10 pb-28 sm:pt-14 sm:pb-36 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center relative z-10">
          <div className="lg:col-span-7 space-y-4">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-xs font-semibold">
              <Sparkles className={`w-3.5 h-3.5 ${slide.accent}`} />
              {slide.eyebrow}
            </span>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight">
              {slide.title}
            </h1>
            <p className="text-slate-300 text-sm sm:text-base max-w-xl">{slide.subtitle}</p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href={slide.ctaHref}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-brand-amber hover:bg-brand-amberDark text-brand-navy font-bold text-sm shadow-lg transition"
              >
                {slide.ctaLabel} <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href={slide.secondaryHref}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white font-semibold text-sm transition"
              >
                {slide.secondaryLabel}
              </Link>
            </div>
          </div>

          <div className="hidden lg:block lg:col-span-5">
            <div className="relative rounded-2xl overflow-hidden border border-white/15 shadow-2xl aspect-[16/10] bg-black/30">
              <img src={slide.image} alt={slide.title} className="w-full h-full object-cover opacity-90" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
            </div>
          </div>
        </div>

        {/* Left / Right Hero Arrows */}
        <button
          type="button"
          onClick={() => setHeroIdx((i) => (i - 1 + HERO_SLIDES.length) % HERO_SLIDES.length)}
          aria-label="Previous hero slide"
          className="hidden sm:flex absolute left-3 top-1/3 -translate-y-1/2 z-20 w-10 h-16 rounded-lg bg-black/25 hover:bg-black/45 text-white items-center justify-center transition"
        >
          <ChevronLeft className="w-7 h-7" />
        </button>
        <button
          type="button"
          onClick={() => setHeroIdx((i) => (i + 1) % HERO_SLIDES.length)}
          aria-label="Next hero slide"
          className="hidden sm:flex absolute right-3 top-1/3 -translate-y-1/2 z-20 w-10 h-16 rounded-lg bg-black/25 hover:bg-black/45 text-white items-center justify-center transition"
        >
          <ChevronRight className="w-7 h-7" />
        </button>

        {/* Bottom fade into Amazon-style surface (light & dark) */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#EAEDED] dark:from-[#0B1120] to-transparent" />
      </section>

      {/* Main Content Container */}
      <div className="max-w-7xl mx-auto px-4 pb-10 space-y-6 relative z-20 -mt-20 sm:-mt-28">
        {error && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 shadow">
            Could not load storefront catalog ({error}).
          </div>
        )}

        {/* 2. Signature Amazon 4-Column Overlapping 2x2 Bento Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-96 rounded-xl bg-white/90 border border-gray-200 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            <BentoQuadCard
              title="Upgrade your workstation"
              items={laptops}
              footerLabel="Shop all laptops & monitors"
              footerHref="/categories/laptops-computing"
            />
            <BentoQuadCard
              title="Top picks in Audio & Hi-Fi"
              items={audio}
              footerLabel="Explore audio & headphones"
              footerHref="/categories/audio-headphones"
            />
            <BentoQuadCard
              title="Smart Home & Wi-Fi 7"
              items={[...smartHome.slice(0, 2), ...network.slice(0, 2)]}
              footerLabel="See smart home deals"
              footerHref="/categories/smart-home-iot"
            />
            <BentoQuadCard
              title="Gaming & Creator Studio"
              items={[...gaming.slice(0, 2), ...cameras.slice(0, 2)]}
              footerLabel="Explore gaming & cameras"
              footerHref="/categories/gaming-consoles"
            />
          </div>
        )}

        {/* 3. Today's Lightning Deals — Sliding Row */}
        {!loading && (
          <ProductShelfSlider
            title="Today's Top Deals"
            badge="Limited Time"
            seeAllHref="/products?sort_by=rating"
            seeAllLabel="See all deals"
            products={deals}
          />
        )}

        {/* 4. Shop by Department (All 10 Electronics Categories Strip) */}
        <section className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg sm:text-xl font-bold text-gray-900">Shop by Electronics Department</h2>
            <Link href="/categories" className="text-xs sm:text-sm font-semibold text-brand-teal hover:underline">
              All 10 departments →
            </Link>
          </div>
          <div className="no-scrollbar flex gap-4 overflow-x-auto pb-1">
            {categories.map((cat) => (
              <Link
                key={cat.id}
                href={`/categories/${cat.slug}`}
                className="group shrink-0 w-36 text-center space-y-2"
              >
                <div className="w-28 h-28 mx-auto rounded-full overflow-hidden bg-gray-100 border-2 border-gray-200 group-hover:border-brand-amber transition shadow-sm">
                  {cat.image_url && (
                    <img
                      src={cat.image_url}
                      alt={cat.name}
                      className="w-full h-full object-cover group-hover:scale-110 transition duration-300"
                    />
                  )}
                </div>
                <div>
                  <div className="text-xs font-semibold text-gray-900 group-hover:text-brand-teal line-clamp-2 leading-tight">
                    {cat.name}
                  </div>
                  <div className="text-[11px] text-gray-500">{cat.product_count} items</div>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* 5. Curated Amazon-Style Horizontal Shelves */}
        {!loading && (
          <>
            <ProductShelfSlider
              title="Best Sellers in Laptops, Monitors & Storage"
              seeAllHref="/categories/laptops-computing"
              products={laptops}
            />

            <ProductShelfSlider
              title="Trending in Smartphones, Tablets & Wearables"
              seeAllHref="/categories/smartphones-tablets"
              products={mobileAndWearables}
            />

            {/* Mid-Page Prime-Style Value Banner */}
            <section className="rounded-xl bg-gradient-to-r from-brand-navy via-brand-slate to-slate-900 text-white p-6 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-5 items-center">
              <div className="flex items-center gap-3">
                <Truck className="w-8 h-8 text-brand-amber shrink-0" />
                <div>
                  <div className="font-bold text-sm">Free Express Delivery</div>
                  <div className="text-xs text-slate-300">Automatic on every order $100+</div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <ShieldCheck className="w-8 h-8 text-emerald-400 shrink-0" />
                <div>
                  <div className="font-bold text-sm">Buy Now &amp; Saga Protection</div>
                  <div className="text-xs text-slate-300">Idempotent checkout with instant rollback</div>
                </div>
              </div>
              <div className="flex items-center justify-between md:justify-end gap-3">
                <div className="flex items-center gap-2">
                  <Zap className="w-6 h-6 text-sky-400 shrink-0" />
                  <span className="text-xs text-slate-200 font-medium">136 In-Stock Electronics</span>
                </div>
                <Link
                  href="/products"
                  className="px-4 py-2 rounded-lg bg-brand-amber hover:bg-brand-amberDark text-brand-navy font-bold text-xs shrink-0 transition"
                >
                  Browse All
                </Link>
              </div>
            </section>

            {/* Second 4-Column Amazon Bento Discovery Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <BentoQuadCard
                title="Desk Accessories under $200"
                items={desk}
                footerLabel="Shop desk essentials"
                footerHref="/categories/desk-accessories"
              />
              <BentoQuadCard
                title="Homelab & 10GbE Networking"
                items={network}
                footerLabel="Explore networking & UPS"
                footerHref="/categories/networking-power"
              />
              <BentoQuadCard
                title="Fitness & Health Wearables"
                items={wearables}
                footerLabel="Shop smartwatches & rings"
                footerHref="/categories/wearables-fitness"
              />

              {/* Personalized Account / Quick Actions Card */}
              <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-md flex flex-col justify-between space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-gray-900">
                    {user ? `Welcome back, ${user.email.split("@")[0]}` : "Sign in for the best experience"}
                  </h2>
                  <p className="text-xs text-gray-500 mt-1">
                    {user
                      ? "Track shipments, manage saved addresses, or re-order your favorites in one click."
                      : "Access Express Buy Now, saved shipping addresses, and real-time order tracking."}
                  </p>
                </div>

                {user ? (
                  <div className="space-y-2.5 text-sm">
                    <Link
                      href="/orders"
                      prefetch={false}
                      className="flex items-center justify-between p-3 rounded-lg bg-gray-50 hover:bg-amber-50 border border-gray-200 font-semibold text-gray-800 transition"
                    >
                      <span className="flex items-center gap-2">
                        <Package className="w-4 h-4 text-brand-teal" /> Your Orders
                      </span>
                      <ArrowRight className="w-4 h-4 text-gray-400" />
                    </Link>
                    <Link
                      href="/cart"
                      prefetch={false}
                      className="flex items-center justify-between p-3 rounded-lg bg-gray-50 hover:bg-amber-50 border border-gray-200 font-semibold text-gray-800 transition"
                    >
                      <span>View Shopping Cart</span>
                      <ArrowRight className="w-4 h-4 text-gray-400" />
                    </Link>
                    <Link
                      href="/addresses"
                      prefetch={false}
                      className="flex items-center justify-between p-3 rounded-lg bg-gray-50 hover:bg-amber-50 border border-gray-200 font-semibold text-gray-800 transition"
                    >
                      <span>Shipping Addresses</span>
                      <ArrowRight className="w-4 h-4 text-gray-400" />
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <Link
                      href="/login"
                      className="block w-full text-center py-2.5 rounded-lg bg-brand-amber hover:bg-brand-amberDark text-brand-navy font-bold text-sm transition"
                    >
                      Sign in securely
                    </Link>
                    <Link
                      href="/register"
                      className="block w-full text-center py-2.5 rounded-lg border border-gray-300 hover:bg-gray-50 text-gray-800 font-semibold text-sm transition"
                    >
                      Create new account
                    </Link>
                  </div>
                )}

                <Link href="/products" className="text-xs font-semibold text-brand-teal hover:underline">
                  View complete 136-item catalog →
                </Link>
              </div>
            </div>

            <ProductShelfSlider
              title="Level Up: Gaming Consoles & OLED Home Theater"
              seeAllHref="/categories/gaming-consoles"
              products={gamingAndTv}
            />

            <ProductShelfSlider
              title="Cameras, 4K Drones & Smart Home Security"
              seeAllHref="/categories/cameras-drones"
              products={camerasAndSmartHome}
            />
          </>
        )}
      </div>

      {/* 6. Classic Amazon "Back to Top" Bar */}
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        className="w-full bg-brand-slate hover:bg-slate-700 text-white text-xs font-semibold py-3.5 flex items-center justify-center gap-1.5 transition"
      >
        <ChevronUp className="w-4 h-4" /> Back to top
      </button>
    </div>
  );
}
