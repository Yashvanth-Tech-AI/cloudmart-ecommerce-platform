import { NextRequest, NextResponse } from "next/server";
import { attachAuthCookies, buildBackendUrl, verifyCsrfHeader } from "@/services/bff-server";

export async function POST(request: NextRequest) {
  if (!verifyCsrfHeader(request)) {
    return NextResponse.json({ error: { code: "CSRF_FAILED", message: "Invalid request origin." } }, { status: 403 });
  }
  const body = await request.json();
  const upstream = await fetch(buildBackendUrl("auth", "register"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await upstream.json();
  if (!upstream.ok) {
    return NextResponse.json(data, { status: upstream.status });
  }
  const res = NextResponse.json({ user: data.user }, { status: 201 });
  attachAuthCookies(res, data.access_token, data.refresh_token, data.expires_in);
  return res;
}
