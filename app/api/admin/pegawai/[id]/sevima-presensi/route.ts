import { NextRequest, NextResponse } from "next/server";
import { queryOne, execute } from "../../../../../../lib/db";
import { getSession } from "../../../../../../lib/auth";
import { withAudit } from "../../../../../../lib/audit";
import { isAdminRole } from "../../../../../../lib/roles";

export const dynamic = "force-dynamic";

// Akui / cabut pengakuan presensi aplikasi Sevima untuk satu pegawai (keputusan admin
// kepegawaian, lihat SCAN_EMPLOYEE_JOIN di lib/finger.ts). Hanya mengubah status -- tidak
// menarik data. Penarikan dipusatkan di menu Import > Presensi Sevima (pratinjau dulu, lalu
// simpan). Mencabut tidak menghapus data: scan Sevima yang tersimpan hanya tidak dihitung lagi.
async function handlePATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminRole(session.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => null);
  if (typeof body?.allowed !== "boolean") {
    return NextResponse.json({ error: "Parameter allowed (true/false) wajib diisi." }, { status: 400 });
  }
  const allowed: boolean = body.allowed;

  const employee = await queryOne<{ id: string; finger_id: number | null }>(
    "SELECT id, finger_id FROM employees WHERE id = ?",
    [params.id],
  );
  if (!employee) return NextResponse.json({ error: "Pegawai tidak ditemukan." }, { status: 404 });

  await execute("UPDATE employees SET sevima_presensi_allowed = ? WHERE id = ?", [allowed ? 1 : 0, params.id]);

  return NextResponse.json({ sevima_presensi_allowed: allowed ? 1 : 0, hasFinger: employee.finger_id !== null });
}

// Log aktivitas admin (lib/audit.ts).
export const PATCH = withAudit(handlePATCH);
