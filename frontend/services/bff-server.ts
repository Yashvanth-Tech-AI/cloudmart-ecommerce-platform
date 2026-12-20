import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

export const ACCESS_COOKIE = "cm_access_token";
export const REFRESH_COOKIE = "cm_refresh_token";
export const SESSION_HINT_COOKIE = "cm_logged_in";

const SERVICE_ENV_MAP: Record<string, string> = {
  auth: "AUTH_SERVICE_ORIGIN",
  users: "USER_SERVICE_ORIGIN",
  products: "PRODUCT_SERVICE_ORIGIN",
  cart: "CART_SERVICE_ORIGIN",
  orders: "ORDER_SERVICE_ORIGIN",
  inventory: "INVENTORY_SERVICE_ORIGIN",
  payments: "PAYMENT_SERVICE_ORIGIN",
  notifications: "NOTIFICATION_SERVICE_ORIGIN",
};

export function resolveBackendOrigin(serviceKey: string): string {
  const overrideEnv = SERVICE_ENV_MAP[serviceKey];
  if (overrideEnv && process.env[overrideEnv]) {
    return process.env[overrideEnv]!.replace(/\/$/, "");
  }
  const base = process.env.INTERNAL_API_BASE_URL || "http://127.0.0.1:8001";
  return base.replace(/\/$/, "");
}

export function buildBackendUrl(serviceKey: string, subPath: string, search = ""): string {
  const origin = resolveBackendOrigin(serviceKey);
  const cleanSub = subPath ? `/${subPath.replace(/^\/+/, "")}` : "";
  return `${origin}/api/${serviceKey}${cleanSub}${search}`;
}

export function cookieOptions(maxAgeSeconds: number, httpOnly = true) {
  const secure = process.env.COOKIE_SECURE !== "false" && process.env.NODE_ENV === "production";
  const sameSite = (process.env.COOKIE_SAME_SITE as "lax" | "strict" | "none") || "lax";
  return {
    httpOnly,
    secure,
    sameSite,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export function attachAuthCookies(
  response: NextResponse,
  accessToken: string,
  refreshToken: string,
  expiresInSeconds = 900
): void {
  response.cookies.set(ACCESS_COOKIE, accessToken, cookieOptions(expiresInSeconds, true));
  response.cookies.set(REFRESH_COOKIE, refreshToken, cookieOptions(7 * 24 * 3600, true));
  response.cookies.set(SESSION_HINT_COOKIE, "1", cookieOptions(7 * 24 * 3600, false));
}

export function clearAuthCookies(response: NextResponse): void {
  response.cookies.delete(ACCESS_COOKIE);
  response.cookies.delete(REFRESH_COOKIE);
  response.cookies.delete(SESSION_HINT_COOKIE);
}

export function verifyCsrfHeader(request: NextRequest): boolean {
  const method = request.method.toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return true;
  const xrw = request.headers.get("x-requested-with");
  if (xrw !== "XMLHttpRequest") return false;

  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) return false;
    } catch {
      return false;
    }
  }
  return true;
}

export async function refreshAccessTokenServer(): Promise<{
  access_token: string;
  refresh_token: string;
  expires_in: number;
} | null> {
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get(REFRESH_COOKIE)?.value;
  if (!refreshToken) return null;

  const res = await fetch(buildBackendUrl("auth", "refresh"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: refreshToken }),
    cache: "no-store",
  });
  if (!res.ok) return null;
  return res.json();
}
