import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, getSession } from "../../../lib/auth";
import { logActivity } from "../../../lib/audit";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getSession().catch(() => null);
  if (session) {
    await logActivity({ adminId: session.employeeId, adminName: session.name, action: "auth.logout", label: "Logout", req });
  }
  clearSessionCookie();
  return NextResponse.json({ ok: true });
}
