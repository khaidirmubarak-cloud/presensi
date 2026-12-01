import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS, verifySession, type SessionPayload } from "./session";
import bcrypt from "bcryptjs";
import { queryOne } from "./db";

export { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS, signSession, verifySession } from "./session";
export type { SessionPayload } from "./session";

export function setSessionCookie(token: string) {
  cookies().set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie() {
  cookies().set(SESSION_COOKIE_NAME, "", { path: "/", maxAge: 0 });
}

export async function getSession(): Promise<SessionPayload | null> {
  const token = cookies().get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const payload = await verifySession(token);
  if (!payload) return null;
  // Role diambil ulang dari database (bukan hanya dari token) supaya "Cabut admin" langsung
  // berlaku di semua API, tanpa menunggu sesi 7 hari kedaluwarsa.
  const row = await queryOne<{ role: string }>("SELECT role FROM employees WHERE id = ?", [payload.employeeId]);
  if (!row) return null;
  return { ...payload, role: row.role };
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}
