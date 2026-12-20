import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  ACCESS_COOKIE,
  attachAuthCookies,
  buildBackendUrl,
  clearAuthCookies,
  refreshAccessTokenServer,
} from "@/services/bff-server";

export async function GET() {
  const cookieStore = await cookies();
  let accessToken = cookieStore.get(ACCESS_COOKIE)?.value;
  let refreshedTokens: { access_token: string; refresh_token: string; expires_in: number } | null = null;

  if (!accessToken) {
    refreshedTokens = await refreshAccessTokenServer();
    accessToken = refreshedTokens?.access_token;
  }

  if (!accessToken) {
    return NextResponse.json({ user: null }, { status: 200 });
  }

  let upstream = await fetch(buildBackendUrl("auth", "me"), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (upstream.status === 401 && !refreshedTokens) {
    refreshedTokens = await refreshAccessTokenServer();
    if (refreshedTokens) {
      upstream = await fetch(buildBackendUrl("auth", "me"), {
        headers: { Authorization: `Bearer ${refreshedTokens.access_token}` },
        cache: "no-store",
      });
    }
  }

  if (!upstream.ok) {
    const res = NextResponse.json({ user: null }, { status: 200 });
    clearAuthCookies(res);
    return res;
  }

  const user = await upstream.json();
  const res = NextResponse.json({ user }, { status: 200 });
  if (refreshedTokens) {
    attachAuthCookies(res, refreshedTokens.access_token, refreshedTokens.refresh_token, refreshedTokens.expires_in);
  }
  return res;
}
