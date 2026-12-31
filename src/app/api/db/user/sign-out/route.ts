import { NextResponse, NextRequest } from "next/server";
import { cookies } from "next/headers";
import { getRedisClient } from "@/lib";

export async function POST(req: NextRequest) {
  const redisClient = await getRedisClient();

  try {
    const sessionId = cookies().get("session")?.value;

    if (sessionId) {
      await redisClient.del(`session:${sessionId}`);
    }

    const response = NextResponse.redirect(new URL("/auth/sign-in", req.url));
    response.cookies.delete("session");
    return response;
  } catch (error) {
    console.error(error);
    const response = NextResponse.redirect(new URL("/auth/sign-in", req.url));
    response.cookies.delete("session");
    return response;
  }
}
