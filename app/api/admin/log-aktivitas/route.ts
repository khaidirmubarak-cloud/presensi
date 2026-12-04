import { NextRequest, NextResponse } from "next/server";
import { query, queryOne, dbDatetimeToIso, toDbDatetime } from "../../../../lib/db";
import { getSession } from "../../../../lib/auth";
import { isSuperadmin } from "../../../../lib/roles";

export const dynamic = "force-dynamic";

const ALLOWED_PAGE_SIZES = [25, 50, 100];
// Kategori = awalan kode aksi (lib/audit.ts).
const KATEGORI = ["auth", "pegawai", "presensi", "tukin", "uang_makan", "cuti", "lembur", "tugas_belajar", "master"];

type Row = {
  id: number;
  created_at: string;
  admin_id: string | null;
  admin_name: string | null;
  action: string;
  label: string;
  target: string | null;
  method: string | null;
  path: string | null;
  status_code: number | null;
  success: number;
  details: string | null;
  ip: string | null;
  user_agent: string | null;
};

// Daftar log aktivitas admin (tabel admin_activity_logs), terbaru dulu.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Log aktivitas hanya untuk superadmin.
  if (!isSuperadmin(session.role)) {
    return NextResponse.json({ error: "Log Aktivitas hanya dapat dibuka oleh superadmin." }, { status: 403 });
  }

  const sp = req.nextUrl.searchParams;
  const q = sp.get("q")?.trim() || "";
  const adminId = sp.get("admin")?.trim() || "";
  const kategori = sp.get("kategori")?.trim() || "";
  const hasil = sp.get("hasil")?.trim() || "";
  const from = sp.get("from") || "";
  const to = sp.get("to") || "";
  const pageSize = ALLOWED_PAGE_SIZES.includes(Number(sp.get("pageSize"))) ? Number(sp.get("pageSize")) : 50;
  const page = Math.max(1, Number(sp.get("page")) || 1);

  const conditions: string[] = [];
  const params: (string | number)[] = [];
  if (q) {
    conditions.push("(l.label LIKE ? OR l.target LIKE ? OR l.admin_name LIKE ? OR l.details LIKE ?)");
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (adminId) {
    conditions.push("l.admin_id = ?");
    params.push(adminId);
  }
  if (KATEGORI.includes(kategori)) {
    conditions.push("l.action LIKE ?");
    params.push(`${kategori}.%`);
  }
  if (hasil === "berhasil") conditions.push("l.success = 1");
  if (hasil === "gagal") conditions.push("l.success = 0");
  // Rentang tanggal kalender WITA -> batas UTC.
  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    conditions.push("l.created_at >= ?");
    params.push(toDbDatetime(new Date(`${from}T00:00:00+08:00`)));
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    conditions.push("l.created_at <= ?");
    params.push(toDbDatetime(new Date(`${to}T23:59:59.999+08:00`)));
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const [countRow, rows, admins] = await Promise.all([
    queryOne<{ total: number }>(`SELECT COUNT(*) AS total FROM admin_activity_logs l ${where}`, params),
    query<Row>(
      `SELECT l.* FROM admin_activity_logs l ${where}
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      params,
    ),
    query<{ admin_id: string; admin_name: string | null }>(
      `SELECT admin_id, MAX(admin_name) AS admin_name FROM admin_activity_logs
       WHERE admin_id IS NOT NULL GROUP BY admin_id ORDER BY admin_name`,
    ),
  ]);

  return NextResponse.json({
    total: Number(countRow?.total ?? 0),
    page,
    pageSize,
    admins: admins.map((a) => ({ id: a.admin_id, name: a.admin_name ?? a.admin_id })),
    logs: rows.map((r) => ({
      id: Number(r.id),
      at: dbDatetimeToIso(r.created_at),
      adminId: r.admin_id,
      adminName: r.admin_name,
      action: r.action,
      label: r.label,
      target: r.target,
      method: r.method,
      path: r.path,
      statusCode: r.status_code,
      success: Number(r.success) === 1,
      details: r.details,
      ip: r.ip,
      userAgent: r.user_agent,
    })),
  });
}
