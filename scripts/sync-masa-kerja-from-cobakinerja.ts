// Tarik masa kerja golongan dosen/pegawai dari cobakinerja ke employee_profiles.service_years.
//
// Latar belakang (2026-12): cobakinerja menghitung "potongan awal" serdos (cetak/laptukin.php)
// dari tabel `masa_kerja` (id_user -> id_gaji, mis. '3B-06' = III/b masa kerja 6 tahun) JOIN
// `gaji`, BUKAN dari user.tahun_mk. Migrasi Fase 1 memakai user.tahun_mk yang umumnya 0, jadi
// banyak dosen serdos di aplikasi baru terhitung masa kerja 0 (potongan awal terlalu kecil,
// atau Rp0 untuk golongan PPPK yang tidak punya baris masa kerja 0).
//
// Script ini juga memeriksa salary_scales terhadap tabel `gaji`: di cobakinerja ada dua baris
// untuk III/b MK 0 ('3B-00' Rp2.903.600 dan '3B-99' Rp2.150.800); migrasi gaji pokok dulu
// menyimpan yang terakhir ('3B-99', tidak dipakai pegawai mana pun). Baris kanonik
// (<golongan>-<MK dua digit>, bukan -99) diutamakan.
//
// Aturan pembaruan masa kerja:
//  - default: hanya mengisi pegawai yang service_years-nya masih 0/kosong (tidak menimpa
//    masa kerja yang sudah diperbarui admin lewat Kelola Pegawai);
//  - --timpa: juga menimpa nilai yang berbeda dengan cobakinerja.
//  - Golongan pegawai TIDAK diubah; perbedaan golongan (gaji vs profil) hanya dilaporkan.
//
// Jalankan (dry run dulu, tidak menulis apa pun):
//   npm run fix:masa-kerja
//   npm run fix:masa-kerja -- --apply            # tulis masa kerja kosong/0 + perbaiki gaji pokok
//   npm run fix:masa-kerja -- --apply --timpa    # juga timpa masa kerja yang berbeda
// Env: SOURCE_DB_* (cobakinerja, lewat tunnel seperti migrasi lain) dan DB_* (database baru).

import mysql from "mysql2/promise";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Env var ${name} wajib diisi.`);
  return v;
}

const APPLY = process.argv.includes("--apply");
const OVERWRITE = process.argv.includes("--timpa");

type SourceRow = { id_user: string; id_gaji: string; id_golongan: string; masa_kerja: number; nominal: number };

async function main() {
  const source = await mysql.createConnection({
    host: requireEnv("SOURCE_DB_HOST"),
    port: Number(process.env.SOURCE_DB_PORT || 3306),
    user: requireEnv("SOURCE_DB_USER"),
    password: process.env.SOURCE_DB_PASSWORD || "",
    database: process.env.SOURCE_DB_NAME || "cobakinerja",
    dateStrings: true,
  });
  const target = await mysql.createConnection({
    host: requireEnv("DB_HOST"),
    port: Number(process.env.DB_PORT || 3306),
    user: requireEnv("DB_USER"),
    password: process.env.DB_PASSWORD || "",
    database: requireEnv("DB_NAME"),
    dateStrings: true,
  });

  try {
    console.log(APPLY ? "MODE: APPLY (menulis ke database)" : "MODE: DRY RUN (tidak menulis apa pun)");

    // ---- 1. Gaji pokok: salary_scales vs gaji (baris kanonik diutamakan) ----
    const [gajiRows] = await source.query<any[]>("SELECT id_gaji, id_golongan, masa_kerja, nominal FROM gaji");
    const canonical = new Map<string, { id: string; nominal: number }>();
    for (const g of gajiRows as any[]) {
      const key = `${g.id_golongan}|${g.masa_kerja}`;
      const isCanonical = /^[A-Z0-9]+-\d{2}$/.test(g.id_gaji) && !g.id_gaji.endsWith("-99");
      const cur = canonical.get(key);
      if (!cur || isCanonical) canonical.set(key, { id: g.id_gaji, nominal: Number(g.nominal) });
    }
    const [scaleRows] = await target.query<any[]>("SELECT rank_id, years, nominal FROM salary_scales");
    const scaleFixes: { rank: string; years: number; now: number; should: number; id: string }[] = [];
    for (const s of scaleRows as any[]) {
      const c = canonical.get(`${s.rank_id}|${s.years}`);
      if (c && Math.round(Number(s.nominal)) !== c.nominal) {
        scaleFixes.push({ rank: s.rank_id, years: s.years, now: Number(s.nominal), should: c.nominal, id: c.id });
      }
    }
    console.log(`\nGaji pokok berbeda dengan cobakinerja: ${scaleFixes.length}`);
    for (const f of scaleFixes) {
      console.log(`  ${f.rank} MK ${f.years}: sekarang Rp${f.now.toLocaleString("id-ID")} -> Rp${f.should.toLocaleString("id-ID")} (${f.id})`);
    }
    if (APPLY) {
      for (const f of scaleFixes) {
        await target.execute("UPDATE salary_scales SET nominal = ? WHERE rank_id = ? AND years = ?", [f.should, f.rank, f.years]);
      }
    }

    // ---- 2. Masa kerja per pegawai ----
    const [mkRows] = await source.query<any[]>(
      `SELECT mk.id_user, mk.id_gaji, g.id_golongan, g.masa_kerja, g.nominal
       FROM masa_kerja mk JOIN gaji g ON g.id_gaji = mk.id_gaji`,
    );
    const rows = mkRows as SourceRow[];
    const [profiles] = await target.query<any[]>(
      `SELECT p.employee_id, p.legacy_id_user, p.rank_id, p.service_years, p.is_serdos, e.name, e.nip
       FROM employee_profiles p JOIN employees e ON e.id = p.employee_id
       WHERE p.legacy_id_user IS NOT NULL`,
    );
    const byLegacy = new Map((profiles as any[]).map((p) => [p.legacy_id_user, p]));

    let filled = 0;
    let overwritten = 0;
    let differentKept = 0;
    let same = 0;
    const notFound: string[] = [];
    const rankMismatch: string[] = [];

    console.log(`\nMasa kerja di cobakinerja: ${rows.length} pegawai`);
    for (const r of rows) {
      const p = byLegacy.get(r.id_user);
      if (!p) {
        notFound.push(`${r.id_user} (${r.id_gaji})`);
        continue;
      }
      const current = p.service_years === null ? null : Number(p.service_years);
      const target_mk = Number(r.masa_kerja);
      if (p.rank_id !== r.id_golongan) {
        rankMismatch.push(`${p.name} (${p.nip ?? "-"}): golongan profil ${p.rank_id ?? "kosong"}, cobakinerja ${r.id_golongan} (${r.id_gaji})`);
      }
      if (current === target_mk) {
        same++;
        continue;
      }
      const isEmpty = current === null || current === 0;
      if (!isEmpty && !OVERWRITE) {
        differentKept++;
        console.log(`  [dibiarkan] ${p.name}: MK sekarang ${current}, cobakinerja ${target_mk} (pakai --timpa untuk mengganti)`);
        continue;
      }
      console.log(`  ${isEmpty ? "[isi]" : "[timpa]"} ${p.name}${p.is_serdos ? " (serdos)" : ""}: MK ${current ?? "kosong"} -> ${target_mk} (${r.id_gaji})`);
      if (APPLY) {
        await target.execute("UPDATE employee_profiles SET service_years = ? WHERE employee_id = ?", [target_mk, p.employee_id]);
      }
      if (isEmpty) filled++;
      else overwritten++;
    }

    console.log(`\nRingkasan masa kerja:`);
    console.log(`  sudah sama            : ${same}`);
    console.log(`  ${APPLY ? "diisi" : "akan diisi"} (0/kosong)  : ${filled}`);
    console.log(`  ${APPLY ? "ditimpa" : "akan ditimpa"}          : ${overwritten}`);
    console.log(`  berbeda, dibiarkan    : ${differentKept}`);
    console.log(`  tidak ketemu pegawai  : ${notFound.length}${notFound.length ? ` -> ${notFound.join(", ")}` : ""}`);
    if (rankMismatch.length) {
      console.log(`\nGolongan berbeda (TIDAK diubah, periksa manual di Kelola Pegawai): ${rankMismatch.length}`);
      for (const m of rankMismatch) console.log(`  ${m}`);
    }
    if (!APPLY) console.log("\nDry run selesai. Jalankan ulang dengan --apply untuk menyimpan.");
    else console.log("\nSelesai. Klik Hitung di menu Tunjangan Kinerja untuk bulan yang akan dicetak.");
  } finally {
    await source.end();
    await target.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
