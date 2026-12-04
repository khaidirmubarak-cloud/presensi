import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { query, queryOne, execute } from "../../../../lib/db";
import { getSession } from "../../../../lib/auth";
import { cleanNip, cleanNipSql } from "../../../../lib/nip";
import { withAudit } from "../../../../lib/audit";
import { isAdminRole } from "../../../../lib/roles";

export const dynamic = "force-dynamic";

type PegawaiRow = {
  id: string;
  name: string;
  nip: string | null;
  department: string | null;
  status: string;
  role: string;
  phone_number: string | null;
  finger_id: number | null;
  employee_category: string | null;
  employment_status: string | null;
  rank_code: string | null;
  unit_name: string | null;
  position_title: string | null;
  login_email_count: number;
  last_lkh_login: string | null;
};

const ALLOWED_PAGE_SIZES = [10, 50, 100];

const WA_TERHUBUNG = "(e.status = 'active' AND e.phone_number IS NOT NULL)";
const ADA_EMAIL = "EXISTS (SELECT 1 FROM employee_login_emails le WHERE le.employee_id = e.id)";
const PERNAH_LOGIN = "EXISTS (SELECT 1 FROM employee_login_emails le WHERE le.employee_id = e.id AND le.last_login_at IS NOT NULL)";
const KIRIM_BULAN_INI =
  "EXISTS (SELECT 1 FROM daily_reports dr WHERE dr.employee_id = e.id AND dr.deleted_at IS NULL AND dr.report_date >= ? AND dr.report_date <= ?)";

// Filter pemakaian aplikasi LKH (lihat kartu "Pemakaian aplikasi LKH" di Beranda).
const PEMAKAIAN_FILTERS: Record<string, { sql: string; month?: boolean }> = {
  wa_terhubung: { sql: WA_TERHUBUNG },
  wa_belum: { sql: `NOT ${WA_TERHUBUNG}` },
  login_lkh: { sql: PERNAH_LOGIN },
  login_lkh_belum: { sql: `NOT ${PERNAH_LOGIN}` },
  kirim_lkh: { sql: KIRIM_BULAN_INI, month: true },
  kirim_lkh_belum: { sql: `NOT ${KIRIM_BULAN_INI}`, month: true },
  email_ada: { sql: ADA_EMAIL },
  email_belum: { sql: `NOT ${ADA_EMAIL}` },
};

// List gabungan employees + employee_profiles (LEFT JOIN -- pegawai hasil sync Sevima
// belum tentu punya baris profile) + nama tabel referensi untuk ditampilkan di kolom.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(session.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim() || "";
  const category = searchParams.get("category")?.trim() || "";
  // finger=kosong -> hanya pegawai tanpa ID finger (scan mesinnya tidak akan terhitung)
  const finger = searchParams.get("finger")?.trim() || "";
  const pageSize = ALLOWED_PAGE_SIZES.includes(Number(searchParams.get("pageSize")))
    ? Number(searchParams.get("pageSize"))
    : 50;
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const offset = (page - 1) * pageSize;

  const conditions: string[] = [];
  const whereParams: string[] = [];
  if (q) {
    conditions.push("(e.name LIKE ? OR e.nip LIKE ?)");
    whereParams.push(`%${q}%`, `%${q}%`);
  }
  if (category) {
    conditions.push("p.employee_category = ?");
    whereParams.push(category);
  }
  if (finger === "kosong") {
    conditions.push("e.finger_id IS NULL");
  }
  // role=admin -> hanya admin & superadmin aplikasi presensi
  if (searchParams.get("role") === "admin") {
    conditions.push("e.role IN ('admin','superadmin')");
  }
  // pemakaian=... -> filter pemakaian aplikasi LKH, sama dengan angka di Beranda
  // (app/api/admin/dashboard): hanya pegawai aktif.
  const pemakaian = searchParams.get("pemakaian") || "";
  const usage = PEMAKAIAN_FILTERS[pemakaian];
  if (usage) {
    conditions.push("(p.employment_status IS NULL OR p.employment_status = 'aktif')");
    conditions.push(usage.sql);
    if (usage.month) {
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
      whereParams.push(`${today.slice(0, 7)}-01`, today);
    }
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const countRow = await queryOne<{ total: number }>(
    `SELECT COUNT(*) AS total FROM employees e LEFT JOIN employee_profiles p ON p.employee_id = e.id ${where}`,
    whereParams,
  );
  const total = countRow?.total ?? 0;

  const pegawai = await query<PegawaiRow>(
    `SELECT
       e.id, e.name, e.nip, e.department, e.status, e.role, e.phone_number, e.finger_id,
       p.employee_category, p.employment_status,
       r.code AS rank_code,
       u.name AS unit_name,
       p.position_title,
       (SELECT COUNT(*) FROM employee_login_emails le WHERE le.employee_id = e.id) AS login_email_count,
       (SELECT MAX(le.last_login_at) FROM employee_login_emails le WHERE le.employee_id = e.id) AS last_lkh_login
     FROM employees e
     LEFT JOIN employee_profiles p ON p.employee_id = e.id
     LEFT JOIN ranks r ON r.id = p.rank_id
     LEFT JOIN units u ON u.id = p.unit_id
     ${where}
     ORDER BY e.name
     LIMIT ? OFFSET ?`,
    [...whereParams, pageSize, offset],
  );

  const categoryRows = await query<{ employee_category: string }>(
    "SELECT DISTINCT employee_category FROM employee_profiles WHERE employee_category IS NOT NULL AND employee_category <> '' ORDER BY employee_category",
  );
  const categories = categoryRows.map((r) => r.employee_category);

  return NextResponse.json({ pegawai, total, page, pageSize, categories });
}

// Create dasar (nama+NIP saja, status akun 'pending' sampai pegawai klaim akun lewat WA di
// dashboard Laporan Kinerja Harian) -- onboarding penuh
// (golongan/unit/jabatan/dst.) terjadi di halaman detail setelah baris ini dibuat.
async function handlePOST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(session.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const nip = cleanNip(body?.nip);

  if (!name || !nip) {
    return NextResponse.json({ error: "Nama lengkap dan NIP wajib diisi." }, { status: 400 });
  }

  const existing = await queryOne<{ id: string }>(`SELECT id FROM employees WHERE ${cleanNipSql("nip")} = ?`, [
    nip.toLowerCase(),
  ]);
  if (existing) {
    return NextResponse.json({ error: "NIP ini sudah terdaftar." }, { status: 409 });
  }

  const id = randomUUID();
  try {
    await execute(
      "INSERT INTO employees (id, name, nip, status, role) VALUES (?, ?, ?, 'pending', 'pegawai')",
      [id, name, nip],
    );
  } catch {
    return NextResponse.json({ error: "Gagal menyimpan data pegawai." }, { status: 500 });
  }

  return NextResponse.json({ pegawai: { id, name, nip } }, { status: 201 });
}

// Log aktivitas admin (lib/audit.ts).
export const POST = withAudit(handlePOST);
