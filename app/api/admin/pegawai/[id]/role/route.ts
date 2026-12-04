import { NextRequest, NextResponse } from "next/server";
import { queryOne, execute } from "../../../../../../lib/db";
import { getSession } from "../../../../../../lib/auth";
import { isSuperadmin, type Role } from "../../../../../../lib/roles";
import { withAudit } from "../../../../../../lib/audit";

export const dynamic = "force-dynamic";

const ROLES: Role[] = ["pegawai", "admin", "superadmin"];

// Ubah hak akses aplikasi presensi (employees.role): pegawai / admin / superadmin.
// HANYA superadmin. Pengaman: superadmin tidak bisa mengubah perannya sendiri, dan
// superadmin terakhir tidak bisa diturunkan. Superadmin pertama ditetapkan lewat SQL.
async function handlePATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isSuperadmin(session.role)) {
    return NextResponse.json({ error: "Hanya superadmin yang dapat mengatur hak akses admin." }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const role = body?.role as Role;
  if (!ROLES.includes(role)) {
    return NextResponse.json({ error: "Peran tidak valid (pegawai, admin, atau superadmin)." }, { status: 400 });
  }

  const employee = await queryOne<{ id: string; role: string }>("SELECT id, role FROM employees WHERE id = ?", [params.id]);
  if (!employee) return NextResponse.json({ error: "Pegawai tidak ditemukan." }, { status: 404 });
  if (employee.role === role) return NextResponse.json({ role });

  if (params.id === session.employeeId) {
    return NextResponse.json({ error: "Tidak bisa mengubah hak akses akun Anda sendiri." }, { status: 400 });
  }
  if (employee.role === "superadmin") {
    const supers = await queryOne<{ total: number }>("SELECT COUNT(*) AS total FROM employees WHERE role = 'superadmin'");
    if (Number(supers?.total ?? 0) <= 1) {
      return NextResponse.json({ error: "Ini superadmin terakhir — tetapkan superadmin lain dulu." }, { status: 400 });
    }
  }

  await execute("UPDATE employees SET role = ? WHERE id = ?", [role, params.id]);
  return NextResponse.json({ role });
}

// Log aktivitas admin (lib/audit.ts).
export const PATCH = withAudit(handlePATCH);
