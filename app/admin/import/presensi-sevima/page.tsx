"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Pagination from "../../../../components/Pagination";

// Import > Presensi Sevima: tarik jam masuk/keluar dari aplikasi Sevima ke fingerprint_scans
// (source 'SEVIMA') untuk rentang tanggal & pegawai pilihan, plus kelola pegawai yang presensi
// Sevima-nya diakui. Halaman Presensi hanya menampilkan hasil akhirnya.
//
// Penarikan dijalankan per tanggal dari browser (POST /api/admin/presensi/sync-sevima, from = to)
// supaya tiap permintaan ke server pendek, progres terlihat, dan bisa dihentikan di tengah --
// tanggal yang sudah selesai tetap tersimpan.

type Row = {
  id: string;
  name: string;
  nip: string | null;
  unitName: string | null;
  fingerId: number | null;
  sevimaId: number | null;
  allowed: boolean;
  sevimaScans: number;
};

type SyncResult = {
  pegawaiDicek: number;
  tidakDiakui: number;
  tanpaFinger: number;
  tidakDitemukanDiSevima: number;
  permintaan: number;
  gagal: number;
  gagalContoh: { sevimaId: number; date: string; status: number; detail: string }[];
  recordAdaJam: number;
  jamBaru: number;
  jamSudahAda: number;
  dilewatiDekatScanMesin: number;
  barisLamaDihapus: number;
  contoh: { name: string; fingerId: number; date: string; jamMasuk: string | null; jamKeluar: string | null; kode: string }[];
};

type Totals = SyncResult;

const MAX_DAYS = 31;
const PAGE_SIZES = [10, 50, 100];
const MAX_CONTOH = 100;

function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date());
}

function listDates(from: string, to: string): string[] {
  const out: string[] = [];
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return out;
  for (let t = start; t <= end; t += 86400000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

function lastDayOfMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function formatTanggal(date: string): string {
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

function emptyTotals(): Totals {
  return {
    pegawaiDicek: 0,
    tidakDiakui: 0,
    tanpaFinger: 0,
    tidakDitemukanDiSevima: 0,
    permintaan: 0,
    gagal: 0,
    gagalContoh: [],
    recordAdaJam: 0,
    jamBaru: 0,
    jamSudahAda: 0,
    dilewatiDekatScanMesin: 0,
    barisLamaDihapus: 0,
    contoh: [],
  };
}

const inputClass =
  "rounded-full border border-line bg-pineLight px-4 py-2 text-[13.5px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30";

export default function ImportPresensiSevimaPage() {
  const today = todayIso();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [status, setStatus] = useState<"diakui" | "belum" | "semua">("diakui");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [totalDiakui, setTotalDiakui] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [selected, setSelected] = useState<Map<string, string>>(new Map());
  const [toggling, setToggling] = useState<string | null>(null);

  const [busy, setBusy] = useState<"preview" | "sync" | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; date: string } | null>(null);
  const [result, setResult] = useState<{ dryRun: boolean; totals: Totals; dates: number; stopped: boolean } | null>(null);
  const [runError, setRunError] = useState("");
  const stopRef = useRef(false);

  const dates = listDates(from, to);
  const rangeError =
    dates.length === 0
      ? "Tanggal akhir harus sama atau setelah tanggal awal."
      : dates.length > MAX_DAYS
        ? `Rentang maksimal ${MAX_DAYS} hari.`
        : to > today
          ? "Tanggal akhir tidak boleh melewati hari ini."
          : "";

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(() => {
    if (listDates(from, to).length === 0) return Promise.resolve();
    setLoading(true);
    setListError("");
    const params = new URLSearchParams({ from, to, status, page: String(page), pageSize: String(pageSize) });
    if (debouncedSearch) params.set("q", debouncedSearch);
    return fetch(`/api/admin/import/presensi-sevima?${params.toString()}`)
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (!r.ok || !d) throw new Error(d?.error || "Gagal memuat daftar pegawai.");
        setRows(d.employees ?? []);
        setTotal(d.total ?? 0);
        setTotalDiakui(d.totalDiakui ?? 0);
      })
      .catch((err) => setListError(err instanceof Error ? err.message : "Gagal memuat daftar pegawai."))
      .finally(() => setLoading(false));
  }, [from, to, status, page, pageSize, debouncedSearch]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const selectable = rows.filter((r) => r.allowed);
  const allOnPageSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.id));

  function toggleRow(r: Row) {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(r.id)) next.delete(r.id);
      else next.set(r.id, r.name);
      return next;
    });
  }

  function toggleAllOnPage() {
    setSelected((prev) => {
      const next = new Map(prev);
      if (allOnPageSelected) for (const r of selectable) next.delete(r.id);
      else for (const r of selectable) next.set(r.id, r.name);
      return next;
    });
  }

  function setMonth(month: string) {
    setFrom(`${month}-01`);
    const last = lastDayOfMonth(month);
    setTo(last > today ? today : last);
  }

  async function toggleAllowed(r: Row) {
    if (r.allowed && !confirm(`Cabut pengakuan presensi Sevima untuk ${r.name}? Jam Sevima yang sudah tersimpan tidak lagi dihitung.`)) {
      return;
    }
    setToggling(r.id);
    try {
      const res = await fetch(`/api/admin/pegawai/${r.id}/sevima-presensi`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowed: !r.allowed }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        alert(d?.error || "Gagal mengubah pengakuan.");
        return;
      }
      if (r.allowed) {
        setSelected((prev) => {
          const next = new Map(prev);
          next.delete(r.id);
          return next;
        });
      }
      await load();
    } finally {
      setToggling(null);
    }
  }

  async function run(dryRun: boolean) {
    if (rangeError || selected.size === 0) return;
    if (!dryRun) {
      const names = Array.from(selected.values());
      const daftar = names.length <= 5 ? names.join(", ") : `${names.slice(0, 5).join(", ")} dan ${names.length - 5} lainnya`;
      if (!confirm(`Tarik dan simpan presensi Sevima ${formatTanggal(from)} – ${formatTanggal(to)} untuk ${daftar}?`)) return;
    }
    stopRef.current = false;
    setRunError("");
    setResult(null);
    setBusy(dryRun ? "preview" : "sync");
    const employeeIds = Array.from(selected.keys());
    const totals = emptyTotals();
    let done = 0;
    try {
      for (const date of dates) {
        if (stopRef.current) break;
        setProgress({ done, total: dates.length, date });
        const res = await fetch("/api/admin/presensi/sync-sevima", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ from: date, to: date, dryRun, employeeIds }),
        });
        const d: SyncResult | null = await res.json().catch(() => null);
        if (!res.ok || !d) {
          setRunError(
            `${formatTanggal(date)}: ${(d as { error?: string } | null)?.error || "Gagal menarik presensi dari Sevima."}` +
              (done > 0 && !dryRun ? ` Tanggal sebelumnya (${done}) sudah tersimpan.` : ""),
          );
          break;
        }
        // Jumlah pegawai sama untuk tiap tanggal -- ambil dari permintaan pertama.
        if (done === 0) {
          totals.pegawaiDicek = d.pegawaiDicek;
          totals.tidakDiakui = d.tidakDiakui;
          totals.tanpaFinger = d.tanpaFinger;
          totals.tidakDitemukanDiSevima = d.tidakDitemukanDiSevima;
        }
        totals.permintaan += d.permintaan;
        totals.gagal += d.gagal;
        totals.recordAdaJam += d.recordAdaJam;
        totals.jamBaru += d.jamBaru;
        totals.jamSudahAda += d.jamSudahAda;
        totals.dilewatiDekatScanMesin += d.dilewatiDekatScanMesin;
        totals.barisLamaDihapus += d.barisLamaDihapus;
        totals.gagalContoh.push(...d.gagalContoh.slice(0, Math.max(0, 10 - totals.gagalContoh.length)));
        totals.contoh.push(...d.contoh.slice(0, Math.max(0, MAX_CONTOH - totals.contoh.length)));
        done++;
        setResult({ dryRun, totals: { ...totals }, dates: done, stopped: false });
      }
      setResult({ dryRun, totals: { ...totals }, dates: done, stopped: stopRef.current && done < dates.length });
      if (!dryRun) load();
    } catch {
      setRunError("Terjadi kesalahan jaringan." + (done > 0 && !dryRun ? ` Tanggal sebelumnya (${done}) sudah tersimpan.` : ""));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  const t = result?.totals;
  // Penyimpanan selesai (bukan pratinjau, tidak sedang berjalan, tanpa error jaringan/server):
  // hijau kalau semua beres dan ada jam tersimpan, kuning kalau ada yang gagal atau kosong.
  const saveDone = !!result && !result.dryRun && !busy && !runError;
  const savedOk = saveDone && !!t && t.gagal === 0 && t.jamBaru + t.jamSudahAda > 0;
  const savedWarn = saveDone && !savedOk;
  const target = `${selected.size} pegawai dicentang`;

  return (
    <div className="mx-auto w-full max-w-screen-2xl px-5 py-14 md:py-10 lg:px-10">
      <header className="mb-8">
        <p className="font-mono text-[11px] uppercase tracking-wide text-muted">Import</p>
        <h1 className="font-display font-extrabold text-[28px] leading-tight text-ink">Presensi Sevima</h1>
        <p className="mt-1.5 max-w-3xl text-[14px] text-muted">
          Tarik jam masuk/keluar dari aplikasi Sevima dan gabungkan dengan scan mesin fingerprint. Hanya pegawai yang
          presensi Sevima-nya diakui yang bisa ditarik, dan jam Sevima hanya dihitung untuk pegawai dan tanggal yang
          diimpor di sini oleh pengelola kepegawaian (tidak ada penarikan otomatis). Hasil akhirnya tampil di menu{" "}
          <Link href="/admin/presensi" className="font-semibold text-pine hover:underline">
            Presensi
          </Link>
          .
        </p>
      </header>

      <section className="rounded-card bg-panel border border-line shadow-card p-5 mb-6">
        <p className="font-mono text-[11px] uppercase tracking-wide text-muted mb-3">Tarik presensi</p>
        <div className="flex flex-wrap items-end gap-3 mb-3">
          <label className="block">
            <span className="block text-[12.5px] font-semibold text-ink mb-1.5">Dari tanggal</span>
            <input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} className={inputClass} />
          </label>
          <label className="block">
            <span className="block text-[12.5px] font-semibold text-ink mb-1.5">Sampai tanggal</span>
            <input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className={inputClass} />
          </label>
          <label className="block">
            <span className="block text-[12.5px] font-semibold text-ink mb-1.5">Satu bulan penuh</span>
            <input
              type="month"
              value={from.slice(0, 7)}
              max={today.slice(0, 7)}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              className={inputClass}
            />
          </label>
          <button
            type="button"
            onClick={() => {
              setFrom(today);
              setTo(today);
            }}
            className="rounded-full border border-line px-4 py-2 text-[13px] font-semibold text-ink hover:bg-pineLight transition-colors"
          >
            Hari ini
          </button>
        </div>

        <p className="text-[13px] text-muted mb-3">
          {rangeError ? (
            <span className="text-red-700">{rangeError}</span>
          ) : (
            <>
              {dates.length} hari ({formatTanggal(from)} – {formatTanggal(to)}) untuk <strong className="text-ink">{target}</strong>.
              {selected.size === 0 && (
                <span className="text-amber-700"> Centang pegawai di tabel terlebih dahulu.</span>
              )}
            </>
          )}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => run(true)}
            disabled={busy !== null || !!rangeError || selected.size === 0}
            className="rounded-full border border-line bg-panel px-5 py-2.5 text-[13.5px] font-semibold text-ink hover:bg-pineLight transition-colors disabled:opacity-60"
          >
            {busy === "preview" ? "Memeriksa…" : "Pratinjau"}
          </button>
          <button
            type="button"
            onClick={() => run(false)}
            disabled={busy !== null || !!rangeError || selected.size === 0}
            className="rounded-full bg-pine px-5 py-2.5 text-[13.5px] font-semibold text-white hover:opacity-90 transition-opacity disabled:opacity-60"
          >
            {busy === "sync" ? "Menarik data…" : "Tarik & simpan"}
          </button>
          {busy && (
            <button
              type="button"
              onClick={() => (stopRef.current = true)}
              className="rounded-full border border-line px-4 py-2.5 text-[13px] font-semibold text-red-700 hover:bg-red-50 transition-colors"
            >
              Hentikan
            </button>
          )}
          {selected.size > 0 && !busy && (
            <button
              type="button"
              onClick={() => setSelected(new Map())}
              className="text-[12.5px] font-semibold text-muted hover:text-ink"
            >
              Hapus centang
            </button>
          )}
        </div>

        {progress && (
          <div className="mt-4">
            <div className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-pineLight">
              <div className="h-full bg-pine transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
            <p className="mt-1.5 text-[12.5px] text-muted">
              Tanggal {progress.done + 1} dari {progress.total} ({formatTanggal(progress.date)})…
            </p>
          </div>
        )}

        {runError && <p className="mt-3 text-[13px] text-red-700">{runError}</p>}

        {result && t && (
          <div
            className={`mt-4 rounded-xl border p-4 ${
              savedOk ? "border-emerald-300 bg-emerald-50" : savedWarn ? "border-amber-300 bg-amber-50" : "border-line bg-pineLight/40"
            }`}
          >
            {savedOk || savedWarn ? (
              <div className="flex items-start gap-2.5">
                <span
                  aria-hidden
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-white ${
                    savedOk ? "bg-emerald-600" : "bg-amber-500"
                  }`}
                >
                  {savedOk ? "✓" : "!"}
                </span>
                <div>
                  <p className={`text-[13.5px] font-semibold ${savedOk ? "text-emerald-900" : "text-amber-900"}`}>
                    {t.jamBaru > 0
                      ? `Berhasil disimpan: ${t.jamBaru} jam presensi Sevima baru masuk ke database.`
                      : t.jamSudahAda > 0
                        ? "Berhasil: semua jam presensi Sevima pada rentang ini sudah tersimpan sebelumnya."
                        : "Selesai, tetapi tidak ada jam presensi Sevima yang bisa disimpan pada rentang ini."}
                    {result.stopped ? ` Dihentikan setelah ${result.dates} dari ${dates.length} tanggal.` : ""}
                  </p>
                  <p className={`mt-0.5 text-[12.5px] ${savedOk ? "text-emerald-800" : "text-amber-800"}`}>
                    {t.gagal > 0
                      ? `${t.gagal} permintaan ke Sevima gagal — ulangi untuk tanggal tersebut.`
                      : t.jamBaru + t.jamSudahAda > 0
                        ? "Jam ini sekarang ikut dihitung di Presensi, Tunjangan Kinerja, dan Uang Makan."
                        : "Pegawai yang dipilih tidak punya jam presensi di aplikasi Sevima pada tanggal tersebut."}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-[13px] font-semibold text-ink">
                {result.dryRun ? "Pratinjau — belum disimpan" : "Hasil tarik"}
                {busy ? " (berjalan…)" : result.stopped ? ` — dihentikan setelah ${result.dates} dari ${dates.length} tanggal` : ""}
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2 text-[12px]">
              <span className="rounded-full bg-panel px-3 py-1 text-ink">{t.pegawaiDicek} pegawai × {result.dates} hari</span>
              <span className="rounded-full bg-panel px-3 py-1 text-ink">{t.recordAdaJam} hari berjam di Sevima</span>
              <span className="rounded-full bg-emerald-100 px-3 py-1 font-semibold text-emerald-800">
                {t.jamBaru} jam {result.dryRun ? "akan ditambahkan" : "ditambahkan"}
              </span>
              <span className="rounded-full bg-panel px-3 py-1 text-ink">{t.jamSudahAda} sudah ada</span>
              {t.dilewatiDekatScanMesin > 0 && (
                <span className="rounded-full bg-panel px-3 py-1 text-ink">{t.dilewatiDekatScanMesin} dilewati (sama dengan scan mesin)</span>
              )}
              {t.barisLamaDihapus > 0 && (
                <span className="rounded-full bg-panel px-3 py-1 text-ink">
                  {t.barisLamaDihapus} jam lama {result.dryRun ? "akan " : ""}diganti koreksi Sevima
                </span>
              )}
              {t.tidakDiakui > 0 && (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800">{t.tidakDiakui} dilewati (tidak diakui)</span>
              )}
              {t.tanpaFinger > 0 && (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800">{t.tanpaFinger} belum punya ID finger</span>
              )}
              {t.tidakDitemukanDiSevima > 0 && (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800">
                  {t.tidakDitemukanDiSevima} ID finger tidak ada di Sevima
                </span>
              )}
              {t.gagal > 0 && (
                <span className="rounded-full bg-red-100 px-3 py-1 font-semibold text-red-800">{t.gagal} permintaan gagal</span>
              )}
            </div>

            {t.gagalContoh.length > 0 && (
              <ul className="mt-3 space-y-0.5 text-[12.5px] text-red-700">
                {t.gagalContoh.map((g, i) => (
                  <li key={i}>
                    presensi-pegawai/{g.sevimaId}-{g.date} → HTTP {g.status}
                    {g.detail ? ` (${g.detail})` : ""}
                  </li>
                ))}
              </ul>
            )}

            {t.contoh.length > 0 && (
              <div className="mt-3 overflow-x-auto rounded-xl border border-line bg-panel">
                <table className="w-full text-[12.5px]">
                  <thead className="bg-pineLight text-ink">
                    <tr>
                      <th className="text-left px-3 py-2 font-semibold">Tanggal</th>
                      <th className="text-left px-3 py-2 font-semibold">Nama</th>
                      <th className="text-left px-3 py-2 font-semibold">ID Finger</th>
                      <th className="text-left px-3 py-2 font-semibold">Masuk (Sevima)</th>
                      <th className="text-left px-3 py-2 font-semibold">Keluar (Sevima)</th>
                      <th className="text-left px-3 py-2 font-semibold">Kode</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.contoh.map((c, i) => (
                      <tr key={i} className="border-t border-line">
                        <td className="px-3 py-1.5 text-muted">{formatTanggal(c.date)}</td>
                        <td className="px-3 py-1.5 text-ink">{c.name}</td>
                        <td className="px-3 py-1.5 text-muted">{c.fingerId}</td>
                        <td className="px-3 py-1.5 text-muted">{c.jamMasuk?.slice(0, 5) ?? "-"}</td>
                        <td className="px-3 py-1.5 text-muted">{c.jamKeluar?.slice(0, 5) ?? "-"}</td>
                        <td className="px-3 py-1.5 text-muted">{c.kode || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {t.contoh.length >= MAX_CONTOH && (
                  <p className="px-3 py-2 text-[12px] text-muted">Hanya {MAX_CONTOH} baris pertama yang ditampilkan.</p>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-end gap-3 mb-4">
        <input
          type="text"
          placeholder="Cari nama, NIP, atau ID finger…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rounded-full border border-line bg-pineLight px-4 py-2 text-[13px] text-ink w-64 focus:outline-none focus:ring-2 focus:ring-pine/30"
        />
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as typeof status);
            setPage(1);
          }}
          className="rounded-full border border-line bg-pineLight px-4 py-2 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30"
        >
          <option value="diakui">Presensi Sevima diakui</option>
          <option value="belum">Belum diakui</option>
          <option value="semua">Semua pegawai</option>
        </select>
        <select
          value={pageSize}
          onChange={(e) => {
            setPageSize(Number(e.target.value));
            setPage(1);
          }}
          className="rounded-full border border-line bg-pineLight px-4 py-2 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30"
        >
          {PAGE_SIZES.map((s) => (
            <option key={s} value={s}>
              {s} per halaman
            </option>
          ))}
        </select>
        <p className="text-[12.5px] text-muted">{totalDiakui} pegawai diakui</p>
      </div>

      {listError ? (
        <p className="text-[14px] text-red-700">{listError}</p>
      ) : loading ? (
        <p className="text-[14px] text-muted">Memuat…</p>
      ) : rows.length === 0 ? (
        <p className="text-[14px] text-muted">
          {status === "diakui" ? "Belum ada pegawai yang presensi Sevima-nya diakui. Pilih \"Belum diakui\" untuk menambahkan." : "Tidak ada data."}
        </p>
      ) : (
        <>
          <div className="rounded-card border border-line bg-panel shadow-card overflow-hidden overflow-x-auto">
            <table className="w-full text-[13.5px]">
              <thead className="bg-pineLight text-ink">
                <tr>
                  <th className="px-4 py-2.5">
                    <input
                      type="checkbox"
                      checked={allOnPageSelected}
                      onChange={toggleAllOnPage}
                      disabled={selectable.length === 0}
                      className="h-4 w-4"
                    />
                  </th>
                  <th className="text-left px-4 py-2.5 font-semibold">Nama</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Unit</th>
                  <th className="text-left px-4 py-2.5 font-semibold">ID Finger</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Presensi Sevima</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Jam Sevima tersimpan</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-line">
                    <td className="px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={selected.has(r.id)}
                        onChange={() => toggleRow(r)}
                        disabled={!r.allowed}
                        title={r.allowed ? undefined : "Akui presensi Sevima dulu"}
                        className="h-4 w-4 disabled:opacity-30"
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="text-ink">{r.name}</p>
                      <p className="text-[12px] text-muted">{r.nip ?? "-"}</p>
                    </td>
                    <td className="px-4 py-2.5 text-muted">{r.unitName ?? "-"}</td>
                    <td className="px-4 py-2.5 text-muted">
                      {r.fingerId ?? <span className="text-amber-700">belum ada</span>}
                    </td>
                    <td className="px-4 py-2.5">
                      {r.allowed ? (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11.5px] font-semibold text-emerald-800">Diakui</span>
                      ) : (
                        <span className="rounded-full bg-pineLight px-2.5 py-1 text-[11.5px] font-semibold text-muted">Belum diakui</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {r.sevimaScans > 0 ? (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11.5px] font-semibold text-emerald-800">
                          ✓ {r.sevimaScans} jam tersimpan
                        </span>
                      ) : (
                        <span className="text-muted">-</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => toggleAllowed(r)}
                          disabled={toggling === r.id || busy !== null}
                          className={`rounded-full border border-line px-3 py-1.5 text-[12px] font-semibold transition-colors disabled:opacity-50 ${
                            r.allowed ? "text-red-700 hover:bg-red-50" : "text-ink hover:bg-pineLight"
                          }`}
                        >
                          {toggling === r.id ? "Menyimpan…" : r.allowed ? "Cabut" : "Akui"}
                        </button>
                        <Link
                          href={`/admin/presensi/${r.id}`}
                          className="rounded-full border border-line px-3 py-1.5 text-[12px] font-semibold text-ink hover:bg-pineLight transition-colors"
                        >
                          Presensi
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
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
