"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  LogOut,
  MapPin,
  Moon,
  Package,
  Search,
  ShieldCheck,
  ShoppingCart,
  Sun,
  User as UserIcon,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useTheme } from "@/hooks/useTheme";

export function Navbar() {
  const { user, cartCount, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState("");

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      router.push(`/search?q=${encodeURIComponent(trimmed)}`);
    } else {
      router.push("/products");
    }
  };

  return (
    <header className="sticky top-0 z-40 shadow-md">
      {/* Primary Top Bar */}
      <div className="bg-brand-navy text-white">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3 justify-between">
          <Link href="/" className="flex items-center gap-2 shrink-0 group">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-brand-amber text-brand-navy font-black text-lg">
              CM
            </span>
            <div className="leading-tight">
              <div className="font-bold text-lg tracking-tight group-hover:text-brand-amber transition">
                CloudMart
              </div>
              <div className="text-[11px] text-slate-300">AWS 3-Tier Store</div>
            </div>
          </Link>

          {/* Search Bar */}
          <form onSubmit={handleSearch} className="flex-1 min-w-[220px] max-w-2xl flex">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search laptops, ANC headphones, Wi-Fi 7 routers, keyboards..."
              aria-label="Search products"
              className="w-full rounded-l-md px-3.5 py-2 text-sm bg-white text-gray-900 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-amber"
            />
            <button
              type="submit"
              aria-label="Submit search"
              className="bg-brand-amber hover:bg-brand-amberDark text-brand-navy px-4 py-2 rounded-r-md font-semibold flex items-center gap-1 transition"
            >
              <Search className="w-4 h-4" />
              <span className="hidden sm:inline text-sm">Search</span>
            </button>
          </form>

          {/* Account, Theme Toggle & Cart Controls */}
          <nav className="flex items-center gap-2.5 sm:gap-3 text-sm">
            <button
              type="button"
              onClick={toggleTheme}
              title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              aria-label={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-amber-300 transition"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4 text-sky-300" />}
            </button>
            {user ? (
              <>
                <Link
                  href="/profile"
                  prefetch={false}
                  className="hidden md:flex flex-col leading-tight hover:text-brand-amber transition"
                >
                  <span className="text-[11px] text-slate-300">Hello, {user.email.split("@")[0]}</span>
                  <span className="font-semibold flex items-center gap-1">
                    <UserIcon className="w-3.5 h-3.5" /> Account
                  </span>
                </Link>
                <Link
                  href="/orders"
                  prefetch={false}
                  className="hidden sm:flex flex-col leading-tight hover:text-brand-amber transition"
                >
                  <span className="text-[11px] text-slate-300">Returns &amp;</span>
                  <span className="font-semibold flex items-center gap-1">
                    <Package className="w-3.5 h-3.5" /> Orders
                  </span>
                </Link>
                {user.role === "admin" && (
                  <Link
                    href="/admin"
                    prefetch={false}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition"
                  >
                    <ShieldCheck className="w-4 h-4" /> Admin
                  </Link>
                )}
                <button
                  onClick={logout}
                  title="Sign out"
                  className="p-2 rounded-md hover:bg-brand-slate text-slate-200 hover:text-white transition"
                  aria-label="Sign out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/login"
                  className="px-3 py-1.5 rounded-md hover:bg-brand-slate font-medium transition"
                >
                  Sign In
                </Link>
                <Link
                  href="/register"
                  className="px-3 py-1.5 rounded-md bg-brand-amber text-brand-navy font-semibold hover:bg-brand-amberDark transition"
                >
                  Register
                </Link>
              </div>
            )}

            <Link
              href="/cart"
              prefetch={false}
              className="relative flex items-center gap-1.5 px-3 py-1.5 rounded-md hover:bg-brand-slate transition"
              aria-label="Shopping cart"
            >
              <ShoppingCart className="w-5 h-5 text-brand-amber" />
              <span className="font-bold">{cartCount}</span>
            </Link>
          </nav>
        </div>
      </div>

      {/* Secondary Category & Navigation Strip */}
      <div className="bg-brand-slate text-slate-100 text-xs sm:text-sm">
        <div className="max-w-7xl mx-auto px-4 py-2 flex items-center gap-5 overflow-x-auto whitespace-nowrap">
          <Link href="/products" className="hover:text-brand-amber font-medium transition">
            All Products
          </Link>
          <Link href="/categories" className="hover:text-brand-amber transition">
            Categories
          </Link>
          <Link href="/categories/laptops-computing" className="hover:text-brand-amber transition">
            Laptops &amp; Computing
          </Link>
          <Link href="/categories/audio-headphones" className="hover:text-brand-amber transition">
            Audio
          </Link>
          <Link href="/categories/smartphones-tablets" className="hover:text-brand-amber transition">
            Mobile
          </Link>
          <Link href="/categories/smart-home-iot" className="hover:text-brand-amber transition">
            Smart Home
          </Link>
          <Link href="/categories/gaming-consoles" className="hover:text-brand-amber transition">
            Gaming
          </Link>
          <Link href="/categories/cameras-drones" className="hover:text-brand-amber transition">
            Cameras &amp; Drones
          </Link>
          <Link href="/categories/wearables-fitness" className="hover:text-brand-amber transition">
            Wearables
          </Link>
          <Link href="/categories/desk-accessories" className="hover:text-brand-amber transition">
            Accessories
          </Link>
          {user && (
            <Link href="/addresses" prefetch={false} className="ml-auto flex items-center gap-1 text-slate-300 hover:text-white">
              <MapPin className="w-3.5 h-3.5" /> Addresses
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
