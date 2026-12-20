import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import {
  ACCESS_COOKIE,
  attachAuthCookies,
  buildBackendUrl,
  clearAuthCookies,
  refreshAccessTokenServer,
  verifyCsrfHeader,
} from "@/services/bff-server";

const ALLOWED_SERVICES = new Set([
  "auth",
  "users",
  "products",
  "cart",
  "orders",
  "inventory",
  "payments",
  "notifications",
]);

async function handleProxy(request: NextRequest, paramsPromise: Promise<{ path: string[] }>) {
  if (!verifyCsrfHeader(request)) {
    return NextResponse.json({ error: { code: "CSRF_FAILED", message: "CSRF validation failed." } }, { status: 403 });
  }

  const { path } = await paramsPromise;
  if (!path || path.length === 0 || !ALLOWED_SERVICES.has(path[0])) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "Unknown service route." } }, { status: 404 });
  }

  const serviceKey = path[0];
  const subPath = path.slice(1).join("/");
  const targetUrl = buildBackendUrl(serviceKey, subPath, request.nextUrl.search);

  const cookieStore = await cookies();
  let accessToken = cookieStore.get(ACCESS_COOKIE)?.value;
  let refreshedTokens: { access_token: string; refresh_token: string; expires_in: number } | null = null;

  const rawBody = ["GET", "HEAD"].includes(request.method.toUpperCase()) ? undefined : await request.text();

  const forward = async (token?: string) => {
    const headers: Record<string, string> = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const ct = request.headers.get("content-type");
    if (ct) headers["Content-Type"] = ct;
    const idem = request.headers.get("idempotency-key");
    if (idem) headers["Idempotency-Key"] = idem;
    const cid = request.headers.get("x-correlation-id");
    if (cid) headers["X-Correlation-ID"] = cid;

    return fetch(targetUrl, {
      method: request.method,
      headers,
      body: rawBody,
      cache: "no-store",
    });
  };

  let upstream = await forward(accessToken);

  if (upstream.status === 401) {
    refreshedTokens = await refreshAccessTokenServer();
    if (refreshedTokens) {
      accessToken = refreshedTokens.access_token;
      upstream = await forward(accessToken);
    }
  }

  if (upstream.status === 204) {
    const res = new NextResponse(null, { status: 204 });
    if (refreshedTokens) {
      attachAuthCookies(res, refreshedTokens.access_token, refreshedTokens.refresh_token, refreshedTokens.expires_in);
    }
    return res;
  }

  const payloadText = await upstream.text();
  const res = new NextResponse(payloadText, {
    status: upstream.status,
    headers: { "Content-Type": upstream.headers.get("content-type") || "application/json" },
  });

  if (refreshedTokens) {
    attachAuthCookies(res, refreshedTokens.access_token, refreshedTokens.refresh_token, refreshedTokens.expires_in);
  } else if (upstream.status === 401) {
    clearAuthCookies(res);
  }
  return res;
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx.params);
}
export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx.params);
}
export async function PUT(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx.params);
}
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx.params);
}
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx.params);
}
