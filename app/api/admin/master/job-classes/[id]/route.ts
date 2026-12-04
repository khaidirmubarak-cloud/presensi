import { NextRequest, NextResponse } from "next/server";
import { execute } from "../../../../../../lib/db";
import { getSession } from "../../../../../../lib/auth";
import { withAudit } from "../../../../../../lib/audit";
import { isAdminRole } from "../../../../../../lib/roles";

export const dynamic = "force-dynamic";

async function handlePATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminRole(session.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) return NextResponse.json({ error: "Nama wajib diisi." }, { status: 400 });

  const baseAmount =
    body?.base_amount === undefined || body?.base_amount === null || body?.base_amount === ""
      ? null
      : Number(body.base_amount);
  if (baseAmount !== null && (!Number.isFinite(baseAmount) || baseAmount < 0)) {
    return NextResponse.json({ error: "Nominal tukin tidak valid." }, { status: 400 });
  }

  const result = await execute("UPDATE job_classes SET name = ?, base_amount = ? WHERE id = ?", [
    name,
    baseAmount,
    params.id,
  ]);
  if (result.affectedRows === 0) {
    return NextResponse.json({ error: "Kelas jabatan tidak ditemukan." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

async function handleDELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdminRole(session.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const result = await execute("DELETE FROM job_classes WHERE id = ?", [params.id]);
    if (result.affectedRows === 0) {
      return NextResponse.json({ error: "Kelas jabatan tidak ditemukan." }, { status: 404 });
    }
  } catch {
    return NextResponse.json(
      { error: "Gagal menghapus. Kemungkinan masih dipakai fungsional/pegawai." },
      { status: 500 },
    );
  }
  return NextResponse.json({ ok: true });
}

// Log aktivitas admin (lib/audit.ts).
export const PATCH = withAudit(handlePATCH);
export const DELETE = withAudit(handleDELETE);
