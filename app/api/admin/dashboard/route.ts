import { NextResponse } from "next/server";
import { query, queryOne, toDbDatetime } from "../../../../lib/db";
import { getSession } from "../../../../lib/auth";
import { SCAN_EMPLOYEE_JOIN } from "../../../../lib/finger";
import { isAdminRole } from "../../../../lib/roles";

export const dynamic = "force-dynamic";

// Ringkasan untuk Beranda admin. "Aktif" = employment_status aktif (atau belum ada profil),
// sama seperti halaman Presensi/Tukin. Semua angka dihitung langsung dari database.
const ACTIVE = "(p.employment_status IS NULL OR p.employment_status = 'aktif')";
const FROM_EMP = "FROM employees e LEFT JOIN employee_profiles p ON p.employee_id = e.id";

function witaToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
}

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminRole(session.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const today = witaToday();
  const month = today.slice(0, 7);
  const dayStart = toDbDatetime(new Date(`${today}T00:00:00+08:00`));
  const dayEnd = toDbDatetime(new Date(`${today}T23:59:59.999+08:00`));
  const weekAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10);

  const [
    pegawai,
    kategori,
    loginLkh,
    lkhBulanIni,
    lkhHariIni,
    lkhTren,
    presensiHariIni,
    cutiHariIni,
    libur,
  ] = await Promise.all([
    queryOne<Record<string, number>>(
      `SELECT
         COUNT(*) AS total,
         SUM(${ACTIVE}) AS aktif,
         SUM(NOT ${ACTIVE}) AS nonaktif,
         SUM(${ACTIVE} AND e.status = 'active' AND e.phone_number IS NOT NULL) AS wa_terhubung,
         SUM(${ACTIVE} AND e.finger_id IS NULL) AS tanpa_finger,
         SUM(${ACTIVE} AND e.sevima_presensi_allowed = 1) AS sevima_diakui,
         SUM(e.role IN ('admin','superadmin')) AS admin,
         SUM(${ACTIVE} AND (p.unit_id IS NULL)) AS tanpa_unit,
         SUM(${ACTIVE} AND EXISTS (SELECT 1 FROM employee_login_emails le WHERE le.employee_id = e.id)) AS punya_email
       ${FROM_EMP}`,
    ),
    query<{ kategori: string | null; jumlah: number }>(
      `SELECT NULLIF(p.employee_category, '') AS kategori, COUNT(*) AS jumlah
       ${FROM_EMP} WHERE ${ACTIVE}
       GROUP BY NULLIF(p.employee_category, '') ORDER BY jumlah DESC`,
    ),
    queryOne<{ jumlah: number }>(
      `SELECT COUNT(DISTINCT le.employee_id) AS jumlah
       FROM employee_login_emails le
       JOIN employees e ON e.id = le.employee_id
       LEFT JOIN employee_profiles p ON p.employee_id = e.id
       WHERE le.last_login_at IS NOT NULL AND ${ACTIVE}`,
    ),
    queryOne<{ pegawai: number; laporan: number }>(
      `SELECT COUNT(DISTINCT dr.employee_id) AS pegawai, COUNT(*) AS laporan
       FROM daily_reports dr
       WHERE dr.deleted_at IS NULL AND dr.employee_id IS NOT NULL
         AND dr.report_date >= ? AND dr.report_date <= ?`,
      [`${month}-01`, today],
    ),
    queryOne<{ pegawai: number }>(
      `SELECT COUNT(DISTINCT dr.employee_id) AS pegawai FROM daily_reports dr
       WHERE dr.deleted_at IS NULL AND dr.employee_id IS NOT NULL AND dr.report_date = ?`,
      [today],
    ),
    query<{ tanggal: string; pegawai: number }>(
      `SELECT dr.report_date AS tanggal, COUNT(DISTINCT dr.employee_id) AS pegawai FROM daily_reports dr
       WHERE dr.deleted_at IS NULL AND dr.employee_id IS NOT NULL AND dr.report_date >= ? AND dr.report_date <= ?
       GROUP BY dr.report_date`,
      [weekAgo, today],
    ),
    queryOne<{ hadir: number; ada_mesin: number; ada_sevima: number }>(
      `SELECT COUNT(DISTINCT e.id) AS hadir,
              COUNT(DISTINCT CASE WHEN fs.source <> 'SEVIMA' THEN e.id END) AS ada_mesin,
              COUNT(DISTINCT CASE WHEN fs.source = 'SEVIMA' THEN e.id END) AS ada_sevima
       FROM fingerprint_scans fs
       ${SCAN_EMPLOYEE_JOIN}
       LEFT JOIN employee_profiles p ON p.employee_id = e.id
       WHERE fs.scanned_at BETWEEN ? AND ? AND ${ACTIVE}`,
      [dayStart, dayEnd],
    ),
    queryOne<{ jumlah: number }>(
      `SELECT COUNT(DISTINCT lr.employee_id) AS jumlah FROM leave_requests lr
       WHERE lr.status = 'disetujui' AND ? BETWEEN lr.start_date AND lr.end_date`,
      [today],
    ),
    queryOne<{ jumlah: number }>("SELECT COUNT(*) AS jumlah FROM holidays WHERE holiday_date = ?", [today]),
  ]);

  const n = (v: unknown) => Number(v ?? 0);
  const trenMap = new Map(lkhTren.map((r) => [String(r.tanggal).slice(0, 10), n(r.pegawai)]));
  const tren: { tanggal: string; pegawai: number }[] = [];
  for (let t = Date.parse(`${weekAgo}T00:00:00Z`); t <= Date.parse(`${today}T00:00:00Z`); t += 86400000) {
    const d = new Date(t).toISOString().slice(0, 10);
    tren.push({ tanggal: d, pegawai: trenMap.get(d) ?? 0 });
  }
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();

  return NextResponse.json({
    today,
    hariLibur: n(libur?.jumlah) > 0 || weekday === 0 || weekday === 6,
    pegawai: {
      total: n(pegawai?.total),
      aktif: n(pegawai?.aktif),
      nonaktif: n(pegawai?.nonaktif),
      waTerhubung: n(pegawai?.wa_terhubung),
      punyaEmail: n(pegawai?.punya_email),
      pernahLoginLkh: n(loginLkh?.jumlah),
      tanpaFinger: n(pegawai?.tanpa_finger),
      tanpaUnit: n(pegawai?.tanpa_unit),
      sevimaDiakui: n(pegawai?.sevima_diakui),
      admin: n(pegawai?.admin),
    },
    kategori: kategori.map((k) => ({ kategori: k.kategori ?? "Belum diisi", jumlah: n(k.jumlah) })),
    lkh: {
      pegawaiBulanIni: n(lkhBulanIni?.pegawai),
      laporanBulanIni: n(lkhBulanIni?.laporan),
      pegawaiHariIni: n(lkhHariIni?.pegawai),
      tren,
    },
    presensiHariIni: {
      hadir: n(presensiHariIni?.hadir),
      adaMesin: n(presensiHariIni?.ada_mesin),
      adaSevima: n(presensiHariIni?.ada_sevima),
      cuti: n(cutiHariIni?.jumlah),
    },
  });
}
