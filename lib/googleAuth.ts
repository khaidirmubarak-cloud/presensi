import { createRemoteJWKSet, jwtVerify } from "jose";

// "Masuk dengan Google" -- OAuth 2.0 / OpenID Connect authorization code flow (server-side,
// client secret tidak pernah sampai ke browser). Butuh env GOOGLE_CLIENT_ID,
// GOOGLE_CLIENT_SECRET, dan APP_URL; redirect URI yang didaftarkan di Google Cloud Console:
//   ${APP_URL}/api/auth/google/callback

export const GOOGLE_STATE_COOKIE = "google_oauth_state";

export function googleEnabled(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.APP_URL);
}

export function googleRedirectUri(): string {
  return `${process.env.APP_URL!.replace(/\/$/, "")}/api/auth/google/callback`;
}

export function googleAuthorizeUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

const googleJwks = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

// Tukar code -> id_token, lalu verifikasi tanda tangan, issuer, audience, dan masa berlaku
// id_token sendiri (bukan sekadar percaya isi respons). Mengembalikan email yang sudah
// diverifikasi Google, atau null kalau gagal.
export async function exchangeGoogleCode(code: string): Promise<{ email: string; name: string | null } | null> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: googleRedirectUri(),
      grant_type: "authorization_code",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!res || !res.ok) return null;

  const data = (await res.json().catch(() => null)) as { id_token?: string } | null;
  if (!data?.id_token) return null;

  try {
    const { payload } = await jwtVerify(data.id_token, googleJwks, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: process.env.GOOGLE_CLIENT_ID!,
    });
    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    if (!email || payload.email_verified !== true) return null;
    return { email, name: typeof payload.name === "string" ? payload.name : null };
  } catch {
    return null;
  }
}
