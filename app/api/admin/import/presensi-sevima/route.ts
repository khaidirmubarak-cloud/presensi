import { NextRequest, NextResponse } from "next/server";
import { query, queryOne } from "../../../../../lib/db";
import { getSession } from "../../../../../lib/auth";
import { listDates } from "../../../../../lib/sevima-presensi";
import { isAdminRole } from "../../../../../lib/roles";

export const dynamic = "force-dynamic";

type Row = {
  id: string;
  name: string;
  nip: string | null;
  unit_name: string | null;
  finger_id: number | null;
  sevima_id: number | null;
  sevima_presensi_allowed: number;
  sevima_scans: number;
};

const ALLOWED_PAGE_SIZES = [10, 50, 100];
const WITA_OFFSET_MS = 8 * 60 * 60 * 1000;

function utcDb(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace("T", " ");
}

// Daftar pegawai untuk halaman Import > Presensi Sevima: status pengakuan presensi aplikasi
// Sevima + jumlah jam Sevima yang sudah tersimpan di rentang tanggal (WITA) yang dipilih.
// Penarikannya sendiri lewat POST /api/admin/presensi/sync-sevima (per tanggal dari klien).
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminRole(session.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const sp = new URL(req.url).searchParams;
  const q = sp.get("q")?.trim() || "";
  const status = sp.get("status") || "diakui"; // diakui | belum | semua
  const from = sp.get("from") || "";
  const to = sp.get("to") || from;
  const dates = listDates(from, to);
  if (!dates) return NextResponse.json({ error: "Rentang tanggal tidak valid." }, { status: 400 });
  const pageSize = ALLOWED_PAGE_SIZES.includes(Number(sp.get("pageSize"))) ? Number(sp.get("pageSize")) : 50;
  const page = Math.max(1, Number(sp.get("page")) || 1);

  const conditions: string[] = ["(p.employment_status IS NULL OR p.employment_status = 'aktif')"];
  const params: (string | number)[] = [];
  if (q) {
    conditions.push("(e.name LIKE ? OR e.nip LIKE ? OR CAST(e.finger_id AS CHAR) = ?)");
    params.push(`%${q}%`, `%${q}%`, q);
  }
  if (status === "diakui") conditions.push("e.sevima_presensi_allowed = 1");
  else if (status === "belum") conditions.push("e.sevima_presensi_allowed = 0");
  const where = `WHERE ${conditions.join(" AND ")}`;

  const startUtc = utcDb(Date.parse(`${dates[0]}T00:00:00Z`) - WITA_OFFSET_MS);
  const endUtc = utcDb(Date.parse(`${dates[dates.length - 1]}T00:00:00Z`) + 24 * 60 * 60 * 1000 - WITA_OFFSET_MS);

  const [countRow, allowedRow, rows] = await Promise.all([
    queryOne<{ total: number }>(
      `SELECT COUNT(*) AS total FROM employees e LEFT JOIN employee_profiles p ON p.employee_id = e.id ${where}`,
      params,
    ),
    queryOne<{ total: number }>(
      `SELECT COUNT(*) AS total FROM employees e LEFT JOIN employee_profiles p ON p.employee_id = e.id
       WHERE e.sevima_presensi_allowed = 1 AND (p.employment_status IS NULL OR p.employment_status = 'aktif')`,
    ),
    query<Row>(
      `SELECT e.id, e.name, e.nip, u.name AS unit_name, e.finger_id, e.sevima_id, e.sevima_presensi_allowed,
         (SELECT COUNT(*) FROM fingerprint_scans fs
           WHERE fs.finger_id = e.finger_id AND fs.source = 'SEVIMA'
             AND fs.scanned_at >= ? AND fs.scanned_at < ?) AS sevima_scans
       FROM employees e
       LEFT JOIN employee_profiles p ON p.employee_id = e.id
       LEFT JOIN units u ON u.id = p.unit_id
       ${where}
       ORDER BY e.sevima_presensi_allowed DESC, e.name
       LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      [startUtc, endUtc, ...params],
    ),
  ]);

  return NextResponse.json({
    total: countRow?.total ?? 0,
    totalDiakui: allowedRow?.total ?? 0,
    employees: rows.map((r) => ({
      id: r.id,
      name: r.name,
      nip: r.nip,
      unitName: r.unit_name,
      fingerId: r.finger_id,
      sevimaId: r.sevima_id,
      allowed: Number(r.sevima_presensi_allowed) === 1,
      sevimaScans: Number(r.sevima_scans),
    })),
  });
}
