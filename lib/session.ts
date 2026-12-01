import { SignJWT, jwtVerify } from "jose";

// Bagian token sesi yang aman untuk edge runtime (dipakai middleware.ts) -- tanpa akses
// database. lib/auth.ts me-re-export semuanya dan menambah getSession() yang cek database.

// Sesi aplikasi ini SENGAJA terpisah dari sesi dashboard-kinerja (cookie beda nama,
// SESSION_SECRET beda) walau keduanya login dengan kredensial employees yang sama --
// dua domain/subdomain berbeda tidak bisa berbagi cookie browser, dan mencampur secret
// akan membuat token dari satu app valid tanpa sengaja di app lain.
export const SESSION_COOKIE_NAME = "presensi_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 hari

const secret = new TextEncoder().encode(process.env.SESSION_SECRET!);

export type SessionPayload = {
  employeeId: string;
  name: string;
  phoneNumber: string;
  role: string;
};

export async function signSession(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(secret);
}

export async function verifySession(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secret);
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}
