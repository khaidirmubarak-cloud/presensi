"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Pagination from "../../../components/Pagination";

// Log aktivitas admin: siapa melakukan apa dan kapan (GET /api/admin/log-aktivitas).
// Pencatatan ada di lib/audit.ts.

type Log = {
  id: number;
  at: string | null;
  adminId: string | null;
  adminName: string | null;
  action: string;
  label: string;
  target: string | null;
  method: string | null;
  path: string | null;
  statusCode: number | null;
  success: boolean;
  details: string | null;
  ip: string | null;
  userAgent: string | null;
};

const KATEGORI: { value: string; label: string }[] = [
  { value: "auth", label: "Login / logout" },
  { value: "pegawai", label: "Pegawai" },
  { value: "presensi", label: "Presensi & import Sevima" },
  { value: "tukin", label: "Tunjangan kinerja" },
  { value: "uang_makan", label: "Uang makan" },
  { value: "cuti", label: "Ketidakhadiran (cuti/izin)" },
  { value: "lembur", label: "Lembur" },
  { value: "tugas_belajar", label: "Tugas belajar" },
  { value: "master", label: "Data master & referensi" },
];

const inputClass =
  "rounded-full border border-line bg-pineLight px-4 py-2 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30";

function formatWaktu(iso: string | null): { tanggal: string; jam: string } {
  if (!iso) return { tanggal: "-", jam: "" };
  const d = new Date(iso);
  return {
    tanggal: new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Makassar" }).format(d),
    jam: new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Makassar" }).format(d),
  };
}

function prettyDetails(details: string | null): string {
  if (!details) return "";
  try {
    return JSON.stringify(JSON.parse(details), null, 2);
  } catch {
    return details;
  }
}

export default function LogAktivitasPage() {
  const [logs, setLogs] = useState<Log[]>([]);
  const [admins, setAdmins] = useState<{ id: string; name: string }[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [admin, setAdmin] = useState("");
  const [kategori, setKategori] = useState("");
  const [hasil, setHasil] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (q) params.set("q", q);
    if (admin) params.set("admin", admin);
    if (kategori) params.set("kategori", kategori);
    if (hasil) params.set("hasil", hasil);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return fetch(`/api/admin/log-aktivitas?${params.toString()}`)
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (!r.ok || !d) throw new Error(d?.error || "Gagal memuat log aktivitas.");
        setLogs(d.logs ?? []);
        setTotal(d.total ?? 0);
        setAdmins(d.admins ?? []);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat log aktivitas."))
      .finally(() => setLoading(false));
  }, [q, admin, kategori, hasil, from, to, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const resetPage = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  return (
    <div className="mx-auto w-full max-w-screen-2xl px-5 py-14 md:py-10 lg:px-10">
      <header className="mb-8">
        <h1 className="font-display font-extrabold text-[28px] leading-tight text-ink">Log Aktivitas</h1>
        <p className="mt-1.5 text-[14px] text-muted">Riwayat aktivitas admin di aplikasi presensi & kepegawaian.</p>
      </header>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <input
          type="text"
          placeholder="Cari aksi, pegawai, atau admin…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`${inputClass} w-64`}
        />
        <select value={admin} onChange={(e) => resetPage(setAdmin)(e.target.value)} className={inputClass}>
          <option value="">Semua admin</option>
          {admins.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select value={kategori} onChange={(e) => resetPage(setKategori)(e.target.value)} className={inputClass}>
          <option value="">Semua aktivitas</option>
          {KATEGORI.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
        <select value={hasil} onChange={(e) => resetPage(setHasil)(e.target.value)} className={inputClass}>
          <option value="">Berhasil & gagal</option>
          <option value="berhasil">Berhasil</option>
          <option value="gagal">Gagal</option>
        </select>
        <label className="flex items-center gap-1.5 text-[12.5px] text-muted">
          Dari
          <input type="date" value={from} onChange={(e) => resetPage(setFrom)(e.target.value)} className={inputClass} />
        </label>
        <label className="flex items-center gap-1.5 text-[12.5px] text-muted">
          s.d.
          <input type="date" value={to} onChange={(e) => resetPage(setTo)(e.target.value)} className={inputClass} />
        </label>
        <select value={pageSize} onChange={(e) => resetPage(setPageSize)(Number(e.target.value))} className={inputClass}>
          {[25, 50, 100].map((n) => (
            <option key={n} value={n}>
              {n} per halaman
            </option>
          ))}
        </select>
      </div>

      <p className="mb-3 text-[12.5px] text-muted">{total} aktivitas</p>

      {error ? (
        <p className="text-[14px] text-red-700">{error}</p>
      ) : loading ? (
        <p className="text-[14px] text-muted">Memuat…</p>
      ) : logs.length === 0 ? (
        <p className="text-[14px] text-muted">Belum ada aktivitas yang cocok.</p>
      ) : (
        <>
          <div className="overflow-hidden overflow-x-auto rounded-card border border-line bg-panel shadow-card">
            <table className="w-full text-[13px]">
              <thead className="bg-pineLight text-ink">
                <tr>
                  <th className="px-4 py-2.5 text-left font-semibold">Waktu (WITA)</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Admin</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Aktivitas</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Objek</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Hasil</th>
                  <th className="px-4 py-2.5 text-left font-semibold"></th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => {
                  const w = formatWaktu(l.at);
                  const isOpen = open === l.id;
                  return (
                    <Fragment key={l.id}>
                      <tr className="border-t border-line align-top">
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <p className="text-ink">{w.tanggal}</p>
                          <p className="text-[12px] text-muted tabular-nums">{w.jam}</p>
                        </td>
                        <td className="px-4 py-2.5 text-ink">{l.adminName ?? <span className="text-muted">—</span>}</td>
                        <td className="px-4 py-2.5 font-semibold text-ink">{l.label}</td>
                        <td className="max-w-[360px] px-4 py-2.5 text-muted">{l.target ?? "-"}</td>
                        <td className="px-4 py-2.5">
                          {l.success ? (
                            <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11.5px] font-semibold text-emerald-800">Berhasil</span>
                          ) : (
                            <span className="rounded-full bg-red-100 px-2.5 py-1 text-[11.5px] font-semibold text-red-800">Gagal</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setOpen(isOpen ? null : l.id)}
                            className="rounded-full border border-line px-3 py-1.5 text-[12px] font-semibold text-ink transition-colors hover:bg-pineLight"
                          >
                            {isOpen ? "Tutup" : "Rincian"}
                          </button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="border-t border-line bg-pineLight/30">
                          <td colSpan={6} className="px-4 py-3">
                            <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-[12.5px] sm:grid-cols-2">
                              <div>
                                <dt className="inline text-muted">Kode aksi: </dt>
                                <dd className="inline font-mono text-ink">{l.action}</dd>
                              </div>
                              <div>
                                <dt className="inline text-muted">Permintaan: </dt>
                                <dd className="inline font-mono text-ink">
                                  {[l.method, l.path].filter(Boolean).join(" ") || "-"}
                                  {l.statusCode ? ` → ${l.statusCode}` : ""}
                                </dd>
                              </div>
                              <div>
                                <dt className="inline text-muted">Alamat IP: </dt>
                                <dd className="inline text-ink">{l.ip ?? "-"}</dd>
                              </div>
                              <div className="truncate">
                                <dt className="inline text-muted">Perangkat: </dt>
                                <dd className="inline text-ink" title={l.userAgent ?? undefined}>
                                  {l.userAgent ?? "-"}
                                </dd>
                              </div>
                            </dl>
                            {l.details && (
                              <pre className="mt-3 max-h-72 overflow-auto rounded-xl border border-line bg-panel p-3 text-[12px] leading-relaxed text-ink">
                                {prettyDetails(l.details)}
                              </pre>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            totalPages={totalPages}
            onPrev={() => setPage((p) => Math.max(1, p - 1))}
            onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
          />
        </>
      )}
    </div>
  );
}
