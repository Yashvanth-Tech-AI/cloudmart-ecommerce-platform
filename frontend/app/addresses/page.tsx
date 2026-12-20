"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, MapPin, Plus, Sparkles, Trash2 } from "lucide-react";
import { apiFetch } from "@/services/api";
import { TiltCard } from "@/components/TiltCard";
import type { Address } from "@/types";

const EMPTY_FORM = {
  label: "Home",
  full_name: "",
  phone: "",
  line1: "",
  line2: "",
  city: "",
  state: "",
  postal_code: "",
  country: "US",
  is_default: false,
};

export default function AddressesPage() {
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<Address[]>("/api/bff/users/addresses")
      .then(setAddresses)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch("/api/bff/users/addresses", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          phone: form.phone || null,
          line2: form.line2 || null,
        }),
      });
      setForm(EMPTY_FORM);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save address.");
    } finally {
      setSaving(false);
    }
  };

  const setDefault = async (id: string) => {
    await apiFetch(`/api/bff/users/addresses/${id}`, {
      method: "PUT",
      body: JSON.stringify({ is_default: true }),
    });
    load();
  };

  const remove = async (id: string) => {
    await apiFetch(`/api/bff/users/addresses/${id}`, { method: "DELETE" });
    load();
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 via-gray-50 to-slate-100">
      <section className="relative overflow-hidden bg-gradient-to-r from-brand-navy via-slate-900 to-emerald-950 text-white">
        <div className="max-w-6xl mx-auto px-4 py-9 flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
              <Sparkles className="w-3.5 h-3.5" /> Express One-Click Shipping
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight mt-1">Shipping Addresses</h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
              Manage your saved delivery locations stored securely in User Service.
            </p>
          </div>
          <div className="rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 px-5 py-3 text-center">
            <div className="text-2xl font-extrabold text-brand-amber">{addresses.length}</div>
            <div className="text-[11px] text-slate-300 uppercase">Saved Locations</div>
          </div>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 py-8">
        {error && <div className="mb-5 rounded-xl bg-red-50 border border-red-200 p-4 text-xs text-red-700">{error}</div>}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
          {/* 3D Address Cards */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {loading ? (
              <div className="sm:col-span-2 h-40 rounded-2xl bg-gray-200 animate-pulse" />
            ) : addresses.length === 0 ? (
              <div className="sm:col-span-2 bg-white rounded-3xl border border-gray-200 p-12 text-center space-y-3">
                <MapPin className="w-10 h-10 mx-auto text-gray-300" />
                <div className="font-bold text-gray-800">No saved addresses yet</div>
                <p className="text-xs text-gray-500">Add your default shipping address on the right for 1-click Buy Now.</p>
              </div>
            ) : (
              addresses.map((addr) => (
                <TiltCard key={addr.id} maxTilt={6} className="rounded-2xl">
                  <div
                    className={`h-full rounded-2xl border-2 p-5 shadow-sm flex flex-col justify-between bg-white ${
                      addr.is_default
                        ? "border-brand-amber ring-2 ring-brand-amber/20"
                        : "border-gray-200 hover:border-gray-300"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-xs font-bold">
                          <MapPin className="w-3 h-3 text-brand-teal" /> {addr.label}
                        </span>
                        {addr.is_default && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                            <CheckCircle2 className="w-3 h-3" /> Default
                          </span>
                        )}
                      </div>
                      <div className="font-extrabold text-gray-900 text-base">{addr.full_name}</div>
                      <p className="text-xs text-gray-600 mt-1.5 leading-relaxed">
                        {addr.line1}
                        {addr.line2 ? `, ${addr.line2}` : ""}
                        <br />
                        {addr.city}, {addr.state} {addr.postal_code}
                        <br />
                        {addr.country}
                      </p>
                      {addr.phone && <p className="text-xs text-gray-500 mt-1.5">{addr.phone}</p>}
                    </div>

                    <div className="flex items-center justify-between pt-4 mt-4 border-t border-gray-100">
                      {!addr.is_default ? (
                        <button
                          onClick={() => setDefault(addr.id)}
                          className="text-xs font-bold text-brand-teal hover:underline"
                        >
                          Set as Default
                        </button>
                      ) : (
                        <span className="text-[11px] text-emerald-700 font-semibold">Primary Delivery</span>
                      )}
                      <button
                        onClick={() => remove(addr.id)}
                        aria-label="Delete address"
                        className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </TiltCard>
              ))
            )}
          </div>

          {/* Sticky Add Address Form */}
          <div className="lg:col-span-5 sticky top-24 bg-white rounded-3xl border border-gray-200 p-6 shadow-lg">
            <h2 className="font-extrabold text-lg text-gray-900 flex items-center gap-2 mb-4">
              <span className="w-7 h-7 rounded-xl bg-amber-100 text-brand-amberDark flex items-center justify-center">
                <Plus className="w-4 h-4" />
              </span>
              Add New Address
            </h2>
            <form onSubmit={handleAdd} className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Label (Home/Work)"
                  value={form.label}
                  onChange={(e) => setForm({ ...form, label: e.target.value })}
                  className="rounded-xl border border-gray-300 px-3.5 py-2.5"
                />
                <input
                  required
                  placeholder="Full Name"
                  value={form.full_name}
                  onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                  className="rounded-xl border border-gray-300 px-3.5 py-2.5"
                />
              </div>
              <input
                required
                placeholder="Street Address Line 1"
                value={form.line1}
                onChange={(e) => setForm({ ...form, line1: e.target.value })}
                className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5"
              />
              <input
                placeholder="Apt / Suite (Optional)"
                value={form.line2}
                onChange={(e) => setForm({ ...form, line2: e.target.value })}
                className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  placeholder="City"
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="rounded-xl border border-gray-300 px-3.5 py-2.5"
                />
                <input
                  required
                  placeholder="State / Region"
                  value={form.state}
                  onChange={(e) => setForm({ ...form, state: e.target.value })}
                  className="rounded-xl border border-gray-300 px-3.5 py-2.5"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Postal Code"
                  value={form.postal_code}
                  onChange={(e) => setForm({ ...form, postal_code: e.target.value })}
                  className="rounded-xl border border-gray-300 px-3.5 py-2.5"
                />
                <input
                  required
                  maxLength={2}
                  placeholder="Country (US)"
                  value={form.country}
                  onChange={(e) => setForm({ ...form, country: e.target.value.toUpperCase() })}
                  className="rounded-xl border border-gray-300 px-3.5 py-2.5"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 pt-1">
                <input
                  type="checkbox"
                  checked={form.is_default}
                  onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
                  className="accent-amber-500"
                />
                Set as default shipping address
              </label>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-brand-amber to-amber-400 hover:from-brand-amberDark hover:to-brand-amber text-brand-navy font-extrabold shadow transition disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Address"}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
