import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { GOOGLE_STATE_COOKIE, googleAuthorizeUrl, googleEnabled } from "../../../../lib/googleAuth";

export const dynamic = "force-dynamic";

// Mulai "Masuk dengan Google": simpan state acak di cookie (anti-CSRF), arahkan ke Google.
export async function GET() {
  const appUrl = process.env.APP_URL || "";
  if (!googleEnabled()) {
    return NextResponse.redirect(`${appUrl}/login?error=google_nonaktif`);
  }
  const state = randomUUID();
  const res = NextResponse.redirect(googleAuthorizeUrl(state));
  res.cookies.set(GOOGLE_STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 10 * 60,
  });
  return res;
}
