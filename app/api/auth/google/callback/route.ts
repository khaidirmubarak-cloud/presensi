import { NextRequest, NextResponse } from "next/server";
import { GOOGLE_STATE_COOKIE, exchangeGoogleCode, googleEnabled } from "../../../../../lib/googleAuth";
import { findEmployeeByLoginEmail, isAdmin, startSession } from "../../../../../lib/loginIdentity";
import { logActivity } from "../../../../../lib/audit";

export const dynamic = "force-dynamic";

// Kembali dari Google: cek state, verifikasi id_token, cocokkan email Google ke email pegawai
// (employee_login_emails -- dari data Sevima, login SIAKAD, atau diisi admin), lalu wajib admin.
export async function GET(req: NextRequest) {
  const appUrl = process.env.APP_URL || req.nextUrl.origin;
  const fail = (code: string) => {
    const res = NextResponse.redirect(`${appUrl}/login?error=${code}`);
    res.cookies.delete(GOOGLE_STATE_COOKIE);
    return res;
  };

  if (!googleEnabled()) return fail("google_nonaktif");

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const expectedState = req.cookies.get(GOOGLE_STATE_COOKIE)?.value;
  if (req.nextUrl.searchParams.get("error")) return fail("google_dibatalkan");
  if (!code || !state || !expectedState || state !== expectedState) return fail("google_gagal");

  const google = await exchangeGoogleCode(code);
  if (!google) return fail("google_gagal");

  const employee = await findEmployeeByLoginEmail(google.email);
  const log = (error?: string) =>
    logActivity({
      adminId: employee?.id ?? null,
      adminName: employee?.name ?? null,
      action: error ? "auth.login_gagal" : "auth.login",
      label: error ? "Login gagal (Google)" : "Login (Google)",
      target: google.email,
      statusCode: error ? 401 : 200,
      success: !error,
      details: error ? { alasan: error } : undefined,
      req,
    });
  if (!employee) {
    await log("Email Google tidak terdaftar");
    return fail("google_tidak_terdaftar");
  }
  if (!isAdmin(employee)) {
    await log("Bukan admin");
    return fail("bukan_admin");
  }

  await startSession(employee);
  await log();
  const res = NextResponse.redirect(`${appUrl}/admin`);
  res.cookies.delete(GOOGLE_STATE_COOKIE);
  return res;
}
