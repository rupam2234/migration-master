import { NextRequest, NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL!);

export async function POST(req: NextRequest) {
  const formData = await req.formData();
  const userId = formData.get("userId") as string;
  const currentRole = formData.get("currentRole") as "user" | "admin";
  const redirect = (formData.get("redirect") as string) || "/admin/users";

  if (!userId || !currentRole) {
    return NextResponse.redirect(
      new URL("/admin/users?error=missing_params", req.url),
    );
  }

  const newRole = currentRole === "admin" ? "user" : "admin";

  try {
    await sql`UPDATE users SET role = ${newRole} WHERE id = ${userId}`;
  } catch (err) {
    console.error("Failed to toggle user role:", err);
    return NextResponse.redirect(
      new URL("/admin/users?error=db_error", req.url),
    );
  }

  return NextResponse.redirect(new URL(redirect, req.url));
}
