import { NextRequest, NextResponse } from "next/server";
import { queryOne } from "../../../lib/db";
import { signSession, setSessionCookie, verifyPassword } from "../../../lib/auth";
import { normalizePhoneNumber } from "../../../lib/phone";
import { verifySevimaCredentials } from "../../../lib/sevimaAuth";
import {
  findEmployeeByNips,
  bindLoginEmail,
  startSession,
  isAdmin,
  tooManyAttempts,
  recordFailedAttempt,
  clearAttempts,
} from "../../../lib/loginIdentity";

export const dynamic = "force-dynamic";

const NOT_ADMIN = "Akun ini tidak punya akses ke aplikasi kepegawaian.";

// Login admin. Dua cara:
//  1. Akun SIAKAD (body.identifier = email + password) -- diverifikasi ke Sevima
//     POST siakadcloud/v1/user/login, NIP-nya dicocokkan ke employees (sama seperti LKH).
//  2. Cadangan: nomor WhatsApp + password lokal (body.phone_number) -- untuk admin yang
//     sudah punya password_hash.
// "Masuk dengan Google" ada di app/api/auth/google/*. Semua cara hanya untuk role='admin'.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const password = typeof body?.password === "string" ? body.password : "";

  if (typeof body?.identifier === "string") {
    return loginSiakad(body.identifier.trim().toLowerCase(), password, ip);
  }

  const phoneRaw = typeof body?.phone_number === "string" ? body.phone_number.trim() : "";
  // Nomor yang diketik ("0812...") dinormalisasi ke format tersimpan ("62812...").
  const phoneNumber = phoneRaw ? normalizePhoneNumber(phoneRaw) : "";
  if (!phoneNumber || !password) {
    return NextResponse.json({ error: "Nomor WhatsApp dan password wajib diisi." }, { status: 400 });
  }

  const limitKey = `${ip}|${phoneNumber}`;
  if (tooManyAttempts(limitKey)) {
    return NextResponse.json({ error: "Terlalu banyak percobaan login. Coba lagi sekitar 15 menit lagi." }, { status: 429 });
  }

  const employee = await queryOne<{
    id: string;
    name: string;
    phone_number: string;
    password_hash: string | null;
    status: string;
    role: string;
  }>(
    "SELECT id, name, phone_number, password_hash, status, role FROM employees WHERE phone_number = ?",
    [phoneNumber],
  );

  if (!employee || employee.status !== "active" || !employee.password_hash) {
    recordFailedAttempt(limitKey);
    return NextResponse.json({ error: "Nomor atau password salah." }, { status: 401 });
  }
  if (employee.role !== "admin") {
    return NextResponse.json({ error: NOT_ADMIN }, { status: 403 });
  }
  const valid = await verifyPassword(password, employee.password_hash);
  if (!valid) {
    recordFailedAttempt(limitKey);
    return NextResponse.json({ error: "Nomor atau password salah." }, { status: 401 });
  }

  clearAttempts(limitKey);
  const token = await signSession({
    employeeId: employee.id,
    name: employee.name,
    phoneNumber: employee.phone_number,
    role: employee.role,
  });
  setSessionCookie(token);
  return NextResponse.json({ message: "Login berhasil.", name: employee.name });
}

async function loginSiakad(identifier: string, password: string, ip: string) {
  if (!identifier || !password) {
    return NextResponse.json({ error: "Email akun SIAKAD dan password wajib diisi." }, { status: 400 });
  }
  // Endpoint login Sevima hanya menerima email.
  if (!identifier.includes("@")) {
    return NextResponse.json(
      { error: "Masukkan email akun SIAKAD Anda (bukan NIP atau nomor HP), atau gunakan Masuk dengan Google." },
      { status: 400 },
    );
  }

  const limitKey = `${ip}|${identifier}`;
  if (tooManyAttempts(limitKey)) {
    return NextResponse.json({ error: "Terlalu banyak percobaan login. Coba lagi sekitar 15 menit lagi." }, { status: 429 });
  }

  const result = await verifySevimaCredentials(identifier, password);
  if (!result.ok) {
    if (result.reason === "invalid") {
      recordFailedAttempt(limitKey);
      return NextResponse.json({ error: "Email atau password akun SIAKAD salah." }, { status: 401 });
    }
    if (result.reason === "inactive") {
      return NextResponse.json({ error: "Akun SIAKAD ini tidak aktif. Hubungi administrator." }, { status: 403 });
    }
    if (result.reason === "not_configured") {
      console.error("Login SIAKAD: SEVIMA_APP_KEY/SEVIMA_SECRET_KEY kosong atau ditolak Sevima (cek env presensi).");
      return NextResponse.json(
        { error: "Login dengan akun SIAKAD belum dikonfigurasi di server. Hubungi administrator." },
        { status: 503 },
      );
    }
    return NextResponse.json(
      { error: "Layanan login SIAKAD sedang tidak dapat dihubungi. Coba lagi, atau gunakan cara masuk lain." },
      { status: 503 },
    );
  }

  const match = await findEmployeeByNips(result.nips);
  if (match === "ambiguous") {
    return NextResponse.json(
      { error: "NIP akun SIAKAD ini cocok dengan lebih dari satu data pegawai. Hubungi administrator." },
      { status: 409 },
    );
  }
  if (!match) {
    return NextResponse.json(
      { error: "Akun SIAKAD valid, tetapi NIP-nya belum terdaftar sebagai pegawai. Hubungi administrator." },
      { status: 403 },
    );
  }
  if (!isAdmin(match)) {
    clearAttempts(limitKey);
    return NextResponse.json({ error: NOT_ADMIN }, { status: 403 });
  }

  // Ikat email ke pegawai (sama seperti LKH) supaya Masuk dengan Google berikutnya dikenali.
  const bound = await bindLoginEmail(result.email, match.id, "sevima_login");
  if (!bound) {
    return NextResponse.json({ error: "Email ini sudah terhubung ke pegawai lain. Hubungi administrator." }, { status: 409 });
  }
  if (identifier !== result.email) await bindLoginEmail(identifier, match.id, "sevima_login");

  clearAttempts(limitKey);
  await startSession(match);
  return NextResponse.json({ message: "Login berhasil.", name: match.name });
}
