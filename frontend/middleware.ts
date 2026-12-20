import { NextRequest, NextResponse } from "next/server";

const PROTECTED_PREFIXES = ["/profile", "/addresses", "/cart", "/checkout", "/orders", "/admin"];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const requiresAuth = PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (!requiresAuth) {
    return NextResponse.next();
  }

  const hasAccess = Boolean(request.cookies.get("cm_access_token")?.value);
  const hasRefresh = Boolean(request.cookies.get("cm_refresh_token")?.value);
  if (!hasAccess && !hasRefresh) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    const res = NextResponse.redirect(loginUrl);
    res.headers.set("Cache-Control", "private, no-store, max-age=0");
    res.headers.set("Vary", "Cookie");
    return res;
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/profile/:path*", "/addresses/:path*", "/cart/:path*", "/checkout/:path*", "/orders/:path*", "/admin/:path*"],
};
