"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch } from "@/services/api";
import type { AuthUser, Cart } from "@/types";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  cartCount: number;
  refreshUser: () => Promise<void>;
  refreshCartCount: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  cartCount: 0,
  refreshUser: async () => {},
  refreshCartCount: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [cartCount, setCartCount] = useState(0);

  const refreshCartCount = useCallback(async () => {
    try {
      const cart = await apiFetch<Cart>("/api/bff/cart");
      setCartCount(cart?.item_count || 0);
    } catch {
      setCartCount(0);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiFetch<{ user: AuthUser | null }>("/api/auth/me");
      setUser(data.user);
      if (data.user) {
        await refreshCartCount();
      } else {
        setCartCount(0);
      }
    } catch {
      setUser(null);
      setCartCount(0);
    } finally {
      setLoading(false);
    }
  }, [refreshCartCount]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const logout = useCallback(async () => {
    await apiFetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setCartCount(0);
    window.location.href = "/";
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, cartCount, refreshUser, refreshCartCount, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
