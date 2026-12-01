// Tarik presensi aplikasi Sevima ke fingerprint_scans untuk rentang tanggal (backfill),
// memakai logika yang sama dengan tombol di halaman Presensi (lib/sevima-presensi.ts).
// HARUS dijalankan di server yang IP-nya ada di whitelist API Sevima.
//
// Jalankan: npm run sync:sevima-presensi -- 2026-11-01 2026-11-27 --nip=NIP1,NIP2 [--dry-run]
// --nip wajib: sesuai kebijakan, presensi Sevima hanya ditarik untuk pegawai yang dipilih.
// Env: DB_*, SEVIMA_API_URL, SEVIMA_APP_KEY, SEVIMA_SECRET_KEY (opsional SEVIMA_CONCURRENCY)

import { listDates, syncSevimaPresensi, todayWita } from "../lib/sevima-presensi";
import { query } from "../lib/db";
import { cleanNip, cleanNipSql } from "../lib/nip";

async function main() {
  const nipArg = process.argv.find((a) => a.startsWith("--nip="));
  const args = process.argv.slice(2).filter((a) => a !== "--dry-run" && !a.startsWith("--nip="));
  const dryRun = process.argv.includes("--dry-run");
  const from = args[0] || todayWita();
  const to = args[1] || from;
  const all = listDates(from, to);
  if (!all) throw new Error("Format: npm run sync:sevima-presensi -- YYYY-MM-DD [YYYY-MM-DD] --nip=NIP1,NIP2 [--dry-run]");
  const nips = (nipArg?.slice("--nip=".length) ?? "").split(",").map(cleanNip).filter(Boolean);
  if (nips.length === 0) throw new Error("--nip=NIP1,NIP2 wajib diisi (pegawai yang dipilih pengelola kepegawaian).");
  const rows = await query<{ id: string; name: string; nip: string }>(
    `SELECT id, name, nip FROM employees WHERE ${cleanNipSql("nip")} IN (${nips.map(() => "?").join(",")})`,
    nips.map((n) => n.toLowerCase()),
  );
  if (rows.length === 0) throw new Error("Tidak ada pegawai dengan NIP tersebut.");
  console.log(`Pegawai: ${rows.map((r) => `${r.name} (${r.nip})`).join(", ")}`);
  const employeeIds = rows.map((r) => r.id);

  // Per tanggal supaya progres terlihat dan kegagalan di tengah tidak membuang yang sudah masuk.
  for (const date of all) {
    const r = await syncSevimaPresensi([date], { dryRun, employeeIds });
    console.log(
      `${date}: ${r.pegawaiDicek} pegawai, ${r.recordAdaJam} record berjam, ` +
        `${r.jamBaru} jam ${dryRun ? "akan " : ""}ditambah, ${r.jamSudahAda} sudah ada, ` +
        `${r.dilewatiDekatScanMesin} dilewati (dekat scan mesin), ${r.barisLamaDihapus} koreksi dihapus, ${r.gagal} gagal`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
