// Filter kelompok untuk cetak Tunjangan Kinerja & Uang Makan (alias tabel employee_profiles = p).
//  - status kepegawaian dari p.employee_category: CPNS/PNS atau PPPK (termasuk PPPK Paruh Waktu)
//  - jenis dari flag p.is_dosen / p.is_pegawai (tukin saja)
export const STATUS_GROUPS = {
  pns: { label: "CPNS/PNS", sql: "p.employee_category IN ('PNS','CPNS')" },
  pppk: { label: "PPPK", sql: "p.employee_category IN ('PPPK','PPPK PW')" },
} as const;

export const JENIS_GROUPS = {
  dosen: { label: "Dosen", sql: "p.is_dosen = 1" },
  pegawai: { label: "Pegawai", sql: "p.is_pegawai = 1" },
} as const;

export type StatusGroup = keyof typeof STATUS_GROUPS;
export type JenisGroup = keyof typeof JENIS_GROUPS;

export function parseStatus(v: unknown): StatusGroup | null {
  return typeof v === "string" && v in STATUS_GROUPS ? (v as StatusGroup) : null;
}

export function parseJenis(v: unknown): JenisGroup | null {
  return typeof v === "string" && v in JENIS_GROUPS ? (v as JenisGroup) : null;
}

// Label untuk judul cetakan, mis. "DOSEN CPNS/PNS"; null = semua.
export function groupLabel(status: StatusGroup | null, jenis: JenisGroup | null): string | null {
  const parts = [jenis ? JENIS_GROUPS[jenis].label : null, status ? STATUS_GROUPS[status].label : null].filter(Boolean);
  return parts.length ? parts.join(" ").toUpperCase() : null;
}
