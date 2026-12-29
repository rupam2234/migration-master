import { cookies } from "next/headers";
import { getRedisClient } from "@/lib";
import { NextResponse } from "next/server";

const SESSION_TTL_SECONDS = 60 * 60; // 60 minutes

export async function POST() {
  const sessionId = cookies().get("session")?.value;

  if (!sessionId) {
    return NextResponse.json({ message: "No session" }, { status: 401 });
  }

  try {
    const redisClient = await getRedisClient();
    const sessionData = await redisClient.get(`session:${sessionId}`);

    if (!sessionData) {
      return NextResponse.json(
        { message: "Session expired" },
        { status: 401 },
      );
    }

    // Slide the Redis TTL
    await redisClient.set(`session:${sessionId}`, sessionData, {
      EX: SESSION_TTL_SECONDS,
    });

    const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
    cookies().set("session", sessionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      expires: expiresAt,
      path: "/",
    });

    return NextResponse.json({ message: "Session refreshed" }, { status: 200 });
  } catch (error: any) {
    console.error("Session refresh failed:", error?.message ?? error);
    return NextResponse.json(
      { message: "Something went wrong" },
      { status: 500 },
    );
  }
}