import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  buildBackendUrl,
  clearAuthCookies,
  verifyCsrfHeader,
} from "@/services/bff-server";

export async function POST(request: NextRequest) {
  if (!verifyCsrfHeader(request)) {
    return NextResponse.json({ error: { code: "CSRF_FAILED", message: "Invalid request origin." } }, { status: 403 });
  }
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(ACCESS_COOKIE)?.value;
  const refreshToken = cookieStore.get(REFRESH_COOKIE)?.value;

  if (accessToken) {
    await fetch(buildBackendUrl("auth", "logout"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ refresh_token: refreshToken || null }),
      cache: "no-store",
    }).catch(() => null);
  }

  const res = NextResponse.json({ message: "Logged out" }, { status: 200 });
  clearAuthCookies(res);
  return res;
}
