"use client";

import { useState } from "react";
import { ArrowRight, Mail } from "lucide-react";
import Link from "next/link";
import { Container } from "@/components";
import { AnimatedLoadingText } from "@/components/animated-loading-text";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{
    text: string;
    type: "error" | "success";
  } | null>(null);
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    if (!email.trim()) {
      setMessage({ text: "Email is required.", type: "error" });
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });

      const data = await res.json();

      if (!res.ok) {
        setMessage({ text: data.message || "Something went wrong.", type: "error" });
        setLoading(false);
        return;
      }

      setSent(true);
      setLoading(false);
    } catch {
      setMessage({ text: "Network error. Please try again.", type: "error" });
      setLoading(false);
    }
  }

  return (
    <Container>
      <div className="mx-auto w-full my-16 max-w-[420px]">
        <div className="mb-7 flex flex-col items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 bg-gray-50">
            <Mail className="h-[18px] w-[18px] text-gray-500" />
          </div>
          <div className="text-center">
            <p className="mb-1 text-lg font-medium">
              {sent ? "Check your email" : "Forgot password"}
            </p>
            <p className="text-sm text-gray-500">
              {sent
                ? "A reset link has been sent to your email address."
                : "Enter your email and we'll send you a link to reset your password"}
            </p>
          </div>
        </div>

        {!sent ? (
          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            <div>
              <label
                htmlFor="email"
                className="mb-1.5 block text-sm text-gray-500"
              >
                Email
              </label>
              <input
                id="email"
                type="email"
                placeholder="jordan@store.com"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none transition focus:border-gray-400 focus:ring-2 focus:ring-gray-100"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="mt-1.5 flex w-full items-center justify-center gap-2 rounded-lg bg-gray-900 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800 disabled:cursor-default disabled:opacity-70"
            >
              <AnimatedLoadingText text={loading ? "Sending" : "Send reset link"} loading={loading} />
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
        ) : null}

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
