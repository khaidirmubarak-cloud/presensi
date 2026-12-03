import { NextRequest, NextResponse } from "next/server";
import { queryOne, execute } from "../../../../../../lib/db";
import { getSession } from "../../../../../../lib/auth";
import { withAudit } from "../../../../../../lib/audit";

export const dynamic = "force-dynamic";

// Jadikan / cabut admin aplikasi presensi (employees.role 'admin' <-> 'pegawai').
// Admin bisa masuk lewat akun SIAKAD, Google, atau WA + password (lihat app/api/login).
// Pengaman: tidak bisa mencabut diri sendiri, dan admin terakhir tidak bisa dicabut.
async function handlePATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => null);
  if (typeof body?.admin !== "boolean") {
    return NextResponse.json({ error: "Parameter admin (true/false) wajib diisi." }, { status: 400 });
  }
  const makeAdmin: boolean = body.admin;

  const employee = await queryOne<{ id: string; role: string }>("SELECT id, role FROM employees WHERE id = ?", [params.id]);
  if (!employee) return NextResponse.json({ error: "Pegawai tidak ditemukan." }, { status: 404 });

  if (!makeAdmin) {
    if (params.id === session.employeeId) {
      return NextResponse.json({ error: "Tidak bisa mencabut hak admin akun Anda sendiri." }, { status: 400 });
    }
    const admins = await queryOne<{ total: number }>("SELECT COUNT(*) AS total FROM employees WHERE role = 'admin'");
    if (employee.role === "admin" && (admins?.total ?? 0) <= 1) {
      return NextResponse.json({ error: "Ini admin terakhir — tambahkan admin lain dulu." }, { status: 400 });
    }
  }

  const role = makeAdmin ? "admin" : "pegawai";
  await execute("UPDATE employees SET role = ? WHERE id = ?", [role, params.id]);
  return NextResponse.json({ role });
}

// Log aktivitas admin (lib/audit.ts).
export const PATCH = withAudit(handlePATCH);
