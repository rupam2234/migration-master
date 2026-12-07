import { pool, resend, getRedisClient } from "@/lib";
import { randomBytes } from "crypto";
import { emailTemplate } from "@/components/emails/emailTemplate";

interface Props {
  email: string;
}

export async function POST(request: Request) {
  const { email }: Props = await request.json();

  if (!email) {
    return Response.json({ message: "Email is required" }, { status: 400 });
  }

  try {
    // Check if user exists (don't reveal whether email is registered)
    const result = await pool.query(
      `SELECT id, name, email FROM users WHERE email = $1`,
      [email],
    );

    const user = result[0];

    if (user) {
      // Generate a secure one-time reset token
      const token = randomBytes(32).toString("hex");

      // Store token in Redis with 1 hour expiry
      const redisClient = await getRedisClient();
      await redisClient.set(
        `password_reset:${token}`,
        JSON.stringify({ userId: user.id, email: user.email }),
        { EX: 60 * 60 },
      );

      const baseAddress =
        process.env.NODE_ENV === "development"
          ? "http://localhost:3000"
          : "https://migrationmaster.online";

      const resetUrl = `${baseAddress}/auth/reset-password?token=${token}`;

      const html = emailTemplate({
        title: "Reset your password",
        content: `
          <p>Hi ${user.name ?? "there"},</p>
          <p>You requested a password reset for your Migration Master account.</p>
          <p>
            <a href="${resetUrl}" style="color:#CC6CE7; text-decoration:underline; font-weight:600;">
              Reset your password
            </a>
          </p>
          <p>This link will expire in 1 hour.</p>
          <p>If you didn't request this, you can safely ignore this email.</p>
        `,
      });

      // Send reset email — non-fatal: if Resend is misconfigured
      // (e.g. unverified domain) we still generate + store the token
      // so the user can reset their password. The error is logged
      // for ops to fix, but the client always gets a success response.
      try {
        await resend.emails.send({
          from: "Migration Master <client@migrationmaster.online>",
          to: [email],
          subject: "Reset your Migration Master password",
          html,
        });
      } catch (emailError: any) {
        console.error("Forgot password email failed:", emailError?.message ?? emailError);
      }
    }

    // Always return success to prevent email enumeration
    return Response.json(
      { message: "If an account exists for this email, a reset link has been sent." },
      { status: 200 },
    );
  } catch (error: any) {
    console.error("Forgot password error:", error?.message ?? error);
    return Response.json(
      { message: "Something went wrong. Please try again." },
      { status: 500 },
    );
  }
}
