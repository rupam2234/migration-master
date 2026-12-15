import { Suspense } from "react";
import { Container } from "@/components";
import Main from "./main";

export const metadata = {
  title: "Migration Master | Reset Password",
  description: "Reset your migration master password",
};

export default function ResetPasswordPage() {
  // `Main` reads the reset token with `useSearchParams()`, which opts the
  // component out of static rendering. Without a Suspense boundary above it,
  // `next build` fails while prerendering this page with
  // "useSearchParams() should be wrapped in a suspense boundary".
  return (
    <Suspense
      fallback={
        <Container>
          <div className="mx-auto w-full my-16 max-w-[420px] text-center">
            <p className="text-sm text-gray-500">Loading…</p>
          </div>
        </Container>
      }
    >
      <Main />
    </Suspense>
  );
}
