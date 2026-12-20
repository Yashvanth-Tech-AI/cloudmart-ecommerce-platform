"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Mail,
  MapPin,
  Package,
  Phone,
  Save,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  User as UserIcon,
} from "lucide-react";
import { apiFetch } from "@/services/api";
import { useAuth } from "@/hooks/useAuth";
import { TiltCard } from "@/components/TiltCard";
import type { Address, Order, UserProfile } from "@/types";

export default function ProfilePage() {
  const { user, cartCount } = useAuth();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [orderCount, setOrderCount] = useState(0);
  const [addressCount, setAddressCount] = useState(0);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<UserProfile>("/api/bff/users/me"),
      apiFetch<Order[]>("/api/bff/orders").catch(() => []),
      apiFetch<Address[]>("/api/bff/users/addresses").catch(() => []),
    ])
      .then(([p, ords, addrs]) => {
        setProfile(p);
        setFirstName(p.first_name || "");
        setLastName(p.last_name || "");
        setPhone(p.phone || "");
        setOrderCount(ords.length);
        setAddressCount(addrs.length);
      })
      .catch((err) => setStatus({ type: "err", msg: err.message }))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setStatus(null);
    try {
      const updated = await apiFetch<UserProfile>(`/api/bff/users/${profile.user_id}`, {
        method: "PUT",
        body: JSON.stringify({ first_name: firstName, last_name: lastName, phone: phone || null }),
      });
      setProfile(updated);
      setStatus({ type: "ok", msg: "Your profile changes have been saved." });
    } catch (err) {
      setStatus({ type: "err", msg: err instanceof Error ? err.message : "Failed to save profile." });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="max-w-5xl mx-auto px-4 py-12">Loading your account...</div>;

  const fullName = `${firstName} ${lastName}`.trim() || profile?.email?.split("@")[0] || "CloudMart Member";
  const initials = fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join("");

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 via-gray-50 to-slate-100">
      {/* Dark Glass Profile Banner */}
      <section className="relative overflow-hidden bg-gradient-to-br from-brand-navy via-slate-900 to-indigo-950 text-white">
        <div className="animate-float-orb pointer-events-none absolute -top-24 -right-24 w-96 h-96 rounded-full bg-brand-amber/15 blur-3xl" />
        <div className="max-w-5xl mx-auto px-4 py-10 relative z-10 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          <div className="md:col-span-7 space-y-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-amber-300">
              <Sparkles className="w-3.5 h-3.5" /> CloudMart Member Hub
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight">{fullName}</h1>
            <p className="text-xs sm:text-sm text-slate-300 flex items-center gap-2">
              <Mail className="w-4 h-4 text-brand-amber" /> {profile?.email}
            </p>
          </div>

          {/* 3D Interactive Member Pass */}
          <div className="md:col-span-5">
            <TiltCard maxTilt={10} className="rounded-2xl">
              <div className="rounded-2xl bg-gradient-to-br from-slate-800 via-brand-navy to-slate-950 border border-amber-400/35 p-5 shadow-2xl space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-brand-amber to-amber-500 text-brand-navy font-black text-lg flex items-center justify-center shadow-md">
                      {initials}
                    </div>
                    <div>
                      <div className="font-bold text-sm text-white">{fullName}</div>
                      <div className="text-[11px] text-amber-300 uppercase font-bold tracking-wider">
                        {user?.role === "admin" ? "Platform Admin" : "CloudMart Prime"}
                      </div>
                    </div>
                  </div>
                  <ShieldCheck className="w-5 h-5 text-emerald-400" />
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-white/10 text-[11px] text-slate-300">
                  <span>RS256 Verified Session</span>
                  <span className="font-mono text-white">
                    Since {profile?.created_at ? new Date(profile.created_at).getFullYear() : "2026"}
                  </span>
                </div>
              </div>
            </TiltCard>
          </div>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 py-8 space-y-8">
        {/* 3D Quick-Navigation Stat Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Link
            href="/orders"
            prefetch={false}
            className="card-3d-lift bg-white rounded-2xl border border-gray-200 p-5 shadow-sm flex items-center justify-between"
          >
            <div>
              <div className="text-xs font-semibold text-gray-500 uppercase">Your Orders</div>
              <div className="text-2xl font-extrabold text-gray-900 mt-1">{orderCount}</div>
              <div className="text-xs text-brand-teal font-semibold mt-1 inline-flex items-center gap-1">
                Track &amp; Manage <ArrowRight className="w-3 h-3" />
              </div>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center">
              <Package className="w-6 h-6" />
            </div>
          </Link>

          <Link
            href="/addresses"
            prefetch={false}
            className="card-3d-lift bg-white rounded-2xl border border-gray-200 p-5 shadow-sm flex items-center justify-between"
          >
            <div>
              <div className="text-xs font-semibold text-gray-500 uppercase">Saved Addresses</div>
              <div className="text-2xl font-extrabold text-gray-900 mt-1">{addressCount}</div>
              <div className="text-xs text-brand-teal font-semibold mt-1 inline-flex items-center gap-1">
                Manage Delivery <ArrowRight className="w-3 h-3" />
              </div>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <MapPin className="w-6 h-6" />
            </div>
          </Link>

          <Link
            href="/cart"
            prefetch={false}
            className="card-3d-lift bg-white rounded-2xl border border-gray-200 p-5 shadow-sm flex items-center justify-between"
          >
            <div>
              <div className="text-xs font-semibold text-gray-500 uppercase">Items in Cart</div>
              <div className="text-2xl font-extrabold text-gray-900 mt-1">{cartCount}</div>
              <div className="text-xs text-brand-teal font-semibold mt-1 inline-flex items-center gap-1">
                Open Cart <ArrowRight className="w-3 h-3" />
              </div>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-amber-50 text-brand-amberDark flex items-center justify-center">
              <ShoppingCart className="w-6 h-6" />
            </div>
          </Link>
        </div>

        {/* Profile Form Card */}
        <div className="bg-white rounded-3xl border border-gray-200 p-6 sm:p-8 shadow-sm">
          <div className="flex items-center gap-2.5 pb-4 mb-6 border-b border-gray-100">
            <UserIcon className="w-5 h-5 text-brand-teal" />
            <h2 className="font-extrabold text-lg text-gray-900">Personal Information</h2>
          </div>

          {status && (
            <div
              className={`mb-5 rounded-xl p-3.5 text-xs font-semibold flex items-center gap-2 ${status.type === "ok"
                  ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                  : "bg-red-50 border border-red-200 text-red-700"
                }`}
            >
              {status.type === "ok" && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
              {status.msg}
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-5">
            <div>
              <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">
                Email Address (Auth Service)
              </label>
              <input
                type="email"
                disabled
                value={profile?.email || ""}
                className="w-full rounded-xl border border-gray-200 bg-slate-50 px-4 py-2.5 text-sm text-gray-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
                  First Name
                </label>
                <input
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm focus:border-brand-amber focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
                  Last Name
                </label>
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm focus:border-brand-amber focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
                Phone Number
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-gray-400 absolute left-3.5 top-3" />
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1-206-555-0199"
                  className="w-full rounded-xl border border-gray-300 pl-10 pr-4 py-2.5 text-sm focus:border-brand-amber focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-brand-amber to-amber-400 hover:from-brand-amberDark hover:to-brand-amber text-brand-navy font-extrabold text-sm shadow transition disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? "Saving Changes..." : "Save Profile"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
