"use client";

import { useState, useEffect } from "react";
import { ArrowRight, Lock } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Container } from "@/components";
import { AnimatedLoadingText } from "@/components/animated-loading-text";

export default function ResetPassword() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{
    text: string;
    type: "error" | "success";
  } | null>(null);

  useEffect(() => {
    if (!token) {
      setMessage({ text: "Invalid or missing reset link.", type: "error" });
    }
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    if (!token) {
      setMessage({ text: "Invalid or missing reset link.", type: "error" });
      return;
    }

    if (!password || !confirmPassword) {
      setMessage({ text: "Please enter and confirm your new password.", type: "error" });
      return;
    }

    if (password.length < 8) {
      setMessage({ text: "Password must be at least 8 characters.", type: "error" });
      return;
    }

    if (password !== confirmPassword) {
      setMessage({ text: "Passwords do not match.", type: "error" });
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });

      const data = await res.json();

      if (!res.ok) {
        setMessage({ text: data.message || "Something went wrong.", type: "error" });
        setLoading(false);
        return;
      }

      setMessage({ text: data.message || "Password reset successfully.", type: "success" });
      setLoading(false);

      // Redirect to sign-in after a short delay
      setTimeout(() => router.push("/auth/sign-in"), 1500);
    } catch {
      setMessage({ text: "Network error. Please try again.", type: "error" });
      setLoading(false);
    }
  }

  if (!token) {
    return (
      <Container>
        <div className="mx-auto w-full my-16 max-w-[420px] text-center">
          <p className="mb-1 text-lg font-medium">Invalid reset link</p>
          <p className="text-sm text-gray-500">
            The password reset link is missing or invalid.
          </p>
          <p className="mt-6 text-center">
            <Link
              href="/auth/sign-in"
              className="font-medium text-gray-700 hover:underline"
            >
              Back to sign in
            </Link>
          </p>
        </div>
      </Container>
    );
  }

  return (
    <Container>
      <div className="mx-auto w-full my-16 max-w-[420px]">
        <div className="mb-7 flex flex-col items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 bg-gray-50">
            <Lock className="h-[18px] w-[18px] text-gray-500" />
          </div>
          <div className="text-center">
            <p className="mb-1 text-lg font-medium">Reset your password</p>
            <p className="text-sm text-gray-500">
              Enter your new password below
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <div>
            <label
              htmlFor="password"
              className="mb-1.5 block text-sm text-gray-500"
            >
              New password
            </label>
            <input
              id="password"
              type="password"
              placeholder="At least 8 characters"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none transition focus:border-gray-400 focus:ring-2 focus:ring-gray-100"
            />
          </div>

          <div>
            <label
              htmlFor="confirmPassword"
              className="mb-1.5 block text-sm text-gray-500"
            >
              Confirm new password
            </label>
            <input
              id="confirmPassword"
              type="password"
              placeholder="Confirm your password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none transition focus:border-gray-400 focus:ring-2 focus:ring-gray-100"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="mt-1.5 flex w-full items-center justify-center gap-2 rounded-lg bg-gray-900 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800 disabled:cursor-default disabled:opacity-70"
          >
            <AnimatedLoadingText text={loading ? "Resetting" : "Reset password"} loading={loading} />
            {!loading && <ArrowRight className="h-4 w-4" />}
          </button>

          <p
            className={`min-h-[18px] text-center text-sm ${
              message?.type === "error" ? "text-red-500" : "text-emerald-500"
            }`}
          >
            {message?.text || ""}
          </p>
        </form>

        <p className="text-center text-xs text-gray-400 mt-6">
          Remember your password?{" "}
          <Link
            href="/auth/sign-in"
            className="font-medium text-gray-700 hover:underline"
          >
            Sign in
          </Link>
        </p>
      </div>
    </Container>
  );
}
