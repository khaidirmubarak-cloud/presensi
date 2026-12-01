import { NextResponse } from "next/server";
import { googleEnabled } from "../../../../lib/googleAuth";

export const dynamic = "force-dynamic";

// Dipakai halaman login untuk menampilkan tombol "Masuk dengan Google" hanya kalau
// kredensial Google OAuth sudah diisi di env server.
export async function GET() {
  return NextResponse.json({ google: googleEnabled() });
}
