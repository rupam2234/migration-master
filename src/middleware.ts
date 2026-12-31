import { NextRequest, NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { getRedisClient } from "./lib/redis";

const sql = neon(process.env.DATABASE_URL!);

/**
 * Unified middleware for both dashboard (auth) and admin (auth + role).
 * Uses Redis-backed session cookie (random sessionId -> user data in Redis).
 * Admin users are redirected from /dashboard to /admin.
 */
export default async function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;

  // Helper: redirect to sign-in with return URL
  const redirectToLogin = (redirectPath: string) => {
    const loginUrl = new URL("/auth/sign-in", req.url);
    loginUrl.searchParams.set("redirect", redirectPath);
    return NextResponse.redirect(loginUrl);
  };

  // Get session cookie (Redis-backed session: random sessionId)
  const sessionId = req.cookies.get("session")?.value;
  if (!sessionId) {
    return redirectToLogin(pathname);
  }

  try {
    // Look up session in Redis
    const redisClient = await getRedisClient();
    const sessionData = await redisClient.get(`session:${sessionId}`);

    if (!sessionData) {
      return redirectToLogin(pathname);
    }

    const session = JSON.parse(sessionData);
    const userId = session.userId;

    if (!userId) {
      return redirectToLogin(pathname);
    }

    // Slide session TTL (best-effort)
    try {
      await redisClient.set(`session:${sessionId}`, sessionData, {
        EX: 60 * 60,
      });
    } catch {
      // Ignore TTL slide failures
    }

    // Check user role for routing
    const rows = await sql`SELECT role FROM users WHERE id = ${userId}`;
    const user = rows[0];
    const isAdmin = user?.role === "admin";

    // Admin users must go to /admin, never /dashboard
    if (isAdmin && pathname.startsWith("/dashboard")) {
      return NextResponse.redirect(new URL("/admin", req.url));
    }

    // Non-admin users cannot access /admin
    if (!isAdmin && pathname.startsWith("/admin")) {
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }

    return NextResponse.next();
  } catch {
    return redirectToLogin(pathname);
  }
}

export const config = {
  matcher: ["/dashboard/:path*", "/admin/:path*"],
};
