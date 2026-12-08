import { pool, verifyPassword, hashPassword, getRedisClient } from "@/lib";

interface Props {
  token: string;
  password: string;
}

export async function POST(request: Request) {
  const { token, password }: Props = await request.json();

  if (!token || !password) {
    return Response.json({ message: "Token and password are required" }, { status: 400 });
  }

  if (password.length < 8) {
    return Response.json({ message: "Password must be at least 8 characters." }, { status: 400 });
  }

  try {
    const redisClient = await getRedisClient();

    // Look up the reset token
    const stored = await redisClient.get(`password_reset:${token}`);

    if (!stored) {
      return Response.json({ message: "Invalid or expired reset token." }, { status: 400 });
    }

    const { userId } = JSON.parse(stored);

    // Hash the new password
    const passwordHash = await hashPassword(password);

    // Update the user's password
    await pool.query(
      `UPDATE users SET password_hash = $1 WHERE id = $2`,
      [passwordHash, userId],
    );

    // Invalidate the token (one-time use)
    await redisClient.del(`password_reset:${token}`);

    return Response.json({ message: "Password reset successfully." }, { status: 200 });
  } catch (error: any) {
    console.error("Reset password error:", error?.message ?? error);
    return Response.json(
      { message: "Something went wrong. Please try again." },
      { status: 500 },
    );
  }
}
