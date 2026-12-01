import { NextResponse } from "next/server";
import { getSession } from "../../../lib/auth";
import { queryOne, query } from "../../../lib/db";

export const dynamic = "force-dynamic";

// Identitas pengguna yang sedang masuk (ditampilkan di sidebar & Beranda).
export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const [profile, emails] = await Promise.all([
    queryOne<{ nip: string | null; unit_name: string | null; position_title: string | null }>(
      `SELECT e.nip, u.name AS unit_name, p.position_title
       FROM employees e
       LEFT JOIN employee_profiles p ON p.employee_id = e.id
       LEFT JOIN units u ON u.id = p.unit_id
       WHERE e.id = ?`,
      [session.employeeId],
    ),
    query<{ email: string }>(
      "SELECT email FROM employee_login_emails WHERE employee_id = ? ORDER BY last_login_at IS NULL, last_login_at DESC, created_at LIMIT 1",
      [session.employeeId],
    ),
  ]);
  return NextResponse.json({
    session,
    user: {
      id: session.employeeId,
      name: session.name,
      role: session.role,
      nip: profile?.nip ?? null,
      unitName: profile?.unit_name ?? null,
      positionTitle: profile?.position_title ?? null,
      email: emails[0]?.email ?? null,
    },
  });
}
