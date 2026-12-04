import { query, queryOne, execute } from "./db";
import { signSession, setSessionCookie } from "./auth";
import { cleanNip } from "./nip";
import { isAdminRole } from "./roles";

// Pencocokan identitas untuk login admin lewat akun SIAKAD (Sevima) dan Google -- diadaptasi
// dari dashboard-kinerja/lib/loginIdentity.ts (tabel employees & employee_login_emails sama).
// Bedanya: aplikasi ini hanya untuk role admin/superadmin (dicek pemanggil lewat isAdmin()).

export type LoginEmployee = {
  id: string;
  name: string;
  phone_number: string | null;
  role: string;
};

const CLEAN_SQL = (col: string) => `LOWER(REGEXP_REPLACE(COALESCE(${col}, ''), '[^0-9A-Za-z]', ''))`;

export function isAdmin(employee: LoginEmployee): boolean {
  return isAdminRole(employee.role);
}

// Cari pegawai dari daftar NIP/NIDN hasil login Sevima. Pegawai Nonaktif tidak boleh masuk.
// Lebih dari satu pegawai cocok (data ganda) sengaja ditolak.
export async function findEmployeeByNips(nips: string[]): Promise<LoginEmployee | null | "ambiguous"> {
  const cleaned = [...new Set(nips.map((n) => cleanNip(n).toLowerCase()).filter(Boolean))];
  if (cleaned.length === 0) return null;
  const ph = cleaned.map(() => "?").join(",");
  const rows = await query<LoginEmployee>(
    `SELECT DISTINCT e.id, e.name, e.phone_number, e.role
     FROM employees e
     LEFT JOIN employee_profiles p ON p.employee_id = e.id
     WHERE (p.employment_status IS NULL OR p.employment_status <> 'nonaktif')
       AND (${CLEAN_SQL("e.nip")} IN (${ph})
            OR ${CLEAN_SQL("p.nidn")} IN (${ph})
            OR ${CLEAN_SQL("p.nip_lama")} IN (${ph}))`,
    [...cleaned, ...cleaned, ...cleaned],
  );
  if (rows.length === 0) return null;
  if (rows.length > 1) return "ambiguous";
  return rows[0];
}

export async function findEmployeeByLoginEmail(email: string): Promise<LoginEmployee | null> {
  return queryOne<LoginEmployee>(
    `SELECT e.id, e.name, e.phone_number, e.role
     FROM employee_login_emails le
     JOIN employees e ON e.id = le.employee_id
     LEFT JOIN employee_profiles p ON p.employee_id = e.id
     WHERE le.email = ? AND (p.employment_status IS NULL OR p.employment_status <> 'nonaktif')`,
    [email.trim().toLowerCase()],
  );
}

// Ikat email ke pegawai setelah terbukti lewat login Sevima. Email yang sudah terikat ke
// pegawai LAIN tidak pernah dipindah otomatis -- dikembalikan false.
export async function bindLoginEmail(email: string, employeeId: string, source: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  const existing = await queryOne<{ employee_id: string; source: string }>(
    "SELECT employee_id, source FROM employee_login_emails WHERE email = ?",
    [normalized],
  );
  if (existing) {
    if (existing.employee_id !== employeeId) return false;
    if (existing.source !== "sevima_login" && source === "sevima_login") {
      await execute("UPDATE employee_login_emails SET source = ? WHERE email = ?", [source, normalized]);
    }
    return true;
  }
  await execute("INSERT IGNORE INTO employee_login_emails (email, employee_id, source) VALUES (?, ?, ?)", [
    normalized,
    employeeId,
    source,
  ]);
  return true;
}

export async function startSession(employee: LoginEmployee) {
  const token = await signSession({
    employeeId: employee.id,
    name: employee.name,
    phoneNumber: employee.phone_number ?? "",
    role: employee.role,
  });
  setSessionCookie(token);
}

// Pembatas percobaan login sederhana (per proses Node).
const attempts = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;

export function tooManyAttempts(key: string): boolean {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt < now) return false;
  return entry.count >= MAX_ATTEMPTS;
}

export function recordFailedAttempt(key: string) {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt < now) attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
  else entry.count++;
  if (attempts.size > 5000) {
    for (const [k, v] of attempts) if (v.resetAt < now) attempts.delete(k);
  }
}

export function clearAttempts(key: string) {
  attempts.delete(key);
}
