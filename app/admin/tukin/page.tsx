"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Pagination from "../../../components/Pagination";

type Calculation = {
  employee_id: string;
  name: string;
  nip: string | null;
  position_name: string | null;
  job_class_amount: string | null;
  initial_deduction: string;
  base_amount: string;
  deduction_percent: string;
  deduction_amount: string;
  net_amount: string;
};

function witaMonthNow(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Makassar" }).format(new Date()).slice(0, 7);
}

function rupiah(value: string | number | null): string {
  if (value === null) return "-";
  return Number(value).toLocaleString("id-ID");
}

const PAGE_SIZES = [10, 50, 100];

const inputClass =
  "w-full rounded-full border border-line bg-pineLight px-4 py-2 text-[13.5px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30";

// "3 Des 2026, 10.15 WITA" -- waktu tombol Hitung terakhir dijalankan untuk periode ini.
function formatDihitung(iso: string): string {
  return (
    new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso)) + " WITA"
  );
}

export default function TukinPage() {
  const [period, setPeriod] = useState(witaMonthNow());
  const [search, setSearch] = useState("");
  const [calculations, setCalculations] = useState<Calculation[]>([]);
  const [total, setTotal] = useState(0);
  const [lastCalculatedAt, setLastCalculatedAt] = useState<string | null>(null);
  // Pegawai yang dilewati saat Hitung terakhir (belum ada nominal) beserta alasannya.
  const [skipped, setSkipped] = useState<{ employeeId: string; name: string; reason: string }[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [units, setUnits] = useState<{ id: string; name: string }[]>([]);
  const [category, setCategory] = useState("");
  const [unitId, setUnitId] = useState("");
  const [loading, setLoading] = useState(true);
  const [calculating, setCalculating] = useState(false);
  const [resultMsg, setResultMsg] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  // Map (bukan Set) supaya nama pegawai yang sudah dicentang tetap bisa ditampilkan di
  // panel Cetak walau pegawainya sedang tidak muncul di halaman/filter saat ini -- pola
  // sama seperti app/admin/presensi/page.tsx.
  const [selected, setSelected] = useState<Map<string, string>>(new Map());
  const [printOpen, setPrintOpen] = useState(false);
  // Filter kelompok khusus cetak (lib/print-groups.ts): jenis dosen/pegawai, status CPNS-PNS/PPPK.
  const [printJenis, setPrintJenis] = useState("");
  const [printStatus, setPrintStatus] = useState("");
  const [printing, setPrinting] = useState<"pdf" | "excel" | null>(null);
  const [printError, setPrintError] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    params.set("period", period);
    if (search) params.set("q", search);
    if (category) params.set("category", category);
    if (unitId) params.set("unitId", unitId);
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
    return fetch(`/api/admin/tukin?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        setCalculations(d.calculations ?? []);
        setTotal(d.total ?? 0);
        setLastCalculatedAt(d.lastCalculatedAt ?? null);
        setCategories(d.categories ?? []);
        setUnits(d.units ?? []);
      })
      .finally(() => setLoading(false));
  }, [period, search, category, unitId, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [period, search, category, unitId]);

  function toggleRow(id: string, name: string) {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(id)) next.delete(id);
      else next.set(id, name);
      return next;
    });
  }

  function removeSelected(id: string) {
    setSelected((prev) => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  }

  const allOnPageSelected = calculations.length > 0 && calculations.every((c) => selected.has(c.employee_id));

  function toggleAllOnPage() {
    setSelected((prev) => {
      const next = new Map(prev);
      if (allOnPageSelected) {
        for (const c of calculations) next.delete(c.employee_id);
      } else {
        for (const c of calculations) next.set(c.employee_id, c.name);
      }
      return next;
    });
  }

  async function handlePrint(format: "pdf" | "excel") {
    setPrintError("");
    setPrinting(format);
    try {
      const res = await fetch("/api/admin/tukin/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          period,
          format,
          employeeIds: selected.size > 0 ? Array.from(selected.keys()) : undefined,
          q: search || undefined,
          category: category || undefined,
          unitId: unitId || undefined,
          jenis: printJenis || undefined,
          status: printStatus || undefined,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setPrintError(data?.error || "Gagal membuat file cetak.");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const suffix = selected.size > 0 ? "" : [printJenis, printStatus].filter(Boolean).map((v) => `_${v}`).join("");
      a.download = `tukin_${period}${suffix}.${format === "pdf" ? "pdf" : "xlsx"}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setPrintError("Terjadi kesalahan jaringan.");
    } finally {
      setPrinting(null);
    }
  }

  async function handleHitung() {
    setCalculating(true);
    setResultMsg("");
    try {
      const res = await fetch("/api/admin/tukin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ period }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResultMsg(data.error || "Gagal menghitung.");
        return;
      }
      setSkipped(data.skipped ?? []);
      setResultMsg(
        `Selesai: ${data.calculated} pegawai dihitung${
          data.skipped?.length ? `, ${data.skipped.length} dilewati (belum ada nominal tunjangan kinerja)` : ""
        }.`,
      );
      load();
    } catch {
      setResultMsg("Terjadi kesalahan jaringan.");
    } finally {
      setCalculating(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const totalNet = calculations.reduce((sum, c) => sum + Number(c.net_amount), 0);

  return (
    <div className="mx-auto w-full max-w-screen-2xl px-5 py-14 md:py-10 lg:px-10">
      <header className="mb-8">
        <h1 className="font-display font-extrabold text-[28px] leading-tight text-ink">Tunjangan Kinerja</h1>
      </header>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className={inputClass + " w-fit"} />
        <button
          onClick={handleHitung}
          disabled={calculating}
          className="rounded-full bg-cardGreen px-5 py-2.5 text-[13.5px] font-semibold text-canvas hover:bg-cardGreenDark transition-colors disabled:opacity-60 w-fit"
        >
          {calculating ? "Menghitung…" : "Hitung"}
        </button>
        <input
          type="text"
          placeholder="Cari nama atau NIP…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={inputClass + " w-56"}
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-full border border-line bg-pineLight px-4 py-2 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30"
        >
          <option value="">Semua kategori</option>
          {categories.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select
          value={unitId}
          onChange={(e) => setUnitId(e.target.value)}
          className="rounded-full border border-line bg-pineLight px-4 py-2 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30"
        >
          <option value="">Semua unit</option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-[12.5px] text-muted">
          Tampilkan
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="rounded-full border border-line bg-pineLight px-3 py-1.5 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30"
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>{size}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => setPrintOpen((v) => !v)}
          className="rounded-full bg-cardGreen px-5 py-2.5 text-[13.5px] font-semibold text-canvas hover:bg-cardGreenDark transition-colors"
        >
          Cetak
        </button>
      </div>

      {printOpen && (
        <div className="rounded-card bg-panel border border-line p-5 mb-6">
          <div className="flex flex-wrap items-end gap-3">
            <label className="block">
              <span className="block text-[12.5px] font-semibold text-ink mb-1.5">Jenis</span>
              <select value={printJenis} onChange={(e) => setPrintJenis(e.target.value)} className="rounded-full border border-line bg-pineLight px-4 py-2 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30">
                <option value="">Dosen & pegawai</option>
                <option value="dosen">Dosen</option>
                <option value="pegawai">Pegawai</option>
              </select>
            </label>
            <label className="block">
              <span className="block text-[12.5px] font-semibold text-ink mb-1.5">Status kepegawaian</span>
              <select value={printStatus} onChange={(e) => setPrintStatus(e.target.value)} className="rounded-full border border-line bg-pineLight px-4 py-2 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30">
                <option value="">Semua status</option>
                <option value="pns">CPNS/PNS</option>
                <option value="pppk">PPPK</option>
              </select>
            </label>
            <button
              type="button"
              disabled={printing !== null}
              onClick={() => handlePrint("pdf")}
              className="rounded-full border border-line px-4 py-2 text-[13px] font-semibold text-ink hover:bg-pineLight transition-colors disabled:opacity-60"
            >
              {printing === "pdf" ? "Membuat PDF…" : "Unduh PDF"}
            </button>
            <button
              type="button"
              disabled={printing !== null}
              onClick={() => handlePrint("excel")}
              className="rounded-full border border-line px-4 py-2 text-[13px] font-semibold text-ink hover:bg-pineLight transition-colors disabled:opacity-60"
            >
              {printing === "excel" ? "Membuat Excel…" : "Unduh Excel"}
            </button>
          </div>

          {selected.size === 0 ? (
            <p className="text-[12.5px] text-muted mt-3">
              Semua pegawai sesuai filter saat ini
              {printJenis || printStatus ? " dan kelompok yang dipilih" : ""}
            </p>
          ) : (
            <div className="mt-3">
              <div className="flex items-center justify-between mb-2">
                <p className="text-[12.5px] font-semibold text-ink">
                  {selected.size} pegawai dipilih
                  {printJenis || printStatus ? (
                    <span className="ml-1 font-normal text-muted">(filter jenis/status tidak berlaku untuk pegawai yang dipilih)</span>
                  ) : null}
                </p>
                <button
                  type="button"
                  onClick={() => setSelected(new Map())}
                  className="text-[12px] font-semibold text-red-700 hover:underline"
                >
                  Kosongkan semua
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {Array.from(selected.entries()).map(([id, name]) => (
                  <span
                    key={id}
                    className="flex items-center gap-1.5 rounded-full bg-pineLight px-3 py-1 text-[12px] text-ink"
                  >
                    {name}
                    <button
                      type="button"
                      onClick={() => removeSelected(id)}
                      aria-label={`Batalkan pilihan ${name}`}
                      className="text-muted hover:text-red-700"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {printError && <p className="text-[13px] text-red-700 mt-3">{printError}</p>}
        </div>
      )}
      {resultMsg && <p className="mb-4 text-[13px] text-ink">{resultMsg}</p>}
      {skipped.length > 0 && (
        <details className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
          <summary className="cursor-pointer text-[12.5px] font-semibold text-amber-900">
            {skipped.length} pegawai dilewati — lihat daftar
          </summary>
          <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">
            {skipped.map((s) => (
              <li key={s.employeeId} className="text-[12.5px] text-amber-900">
                <Link href={`/admin/pegawai/${s.employeeId}`} className="font-semibold underline">
                  {s.name}
                </Link>{" "}
                — {s.reason}
              </li>
            ))}
          </ul>
        </details>
      )}

      {loading ? (
        <p className="text-[14px] text-muted">Memuat…</p>
      ) : calculations.length === 0 ? (
        <p className="text-[14px] text-muted">
          Belum dihitung untuk periode ini -- klik "Hitung" di atas.
        </p>
      ) : (
        <>
          <p className="mb-3 text-[12.5px] text-muted">
            {total} pegawai -- total diterima (halaman ini) Rp{rupiah(totalNet)}
            {lastCalculatedAt && (
              <>
                {" "}
                · Dihitung pada <span className="font-semibold text-ink">{formatDihitung(lastCalculatedAt)}</span>
              </>
            )}
          </p>
          <div className="rounded-card border border-line bg-panel shadow-card overflow-hidden overflow-x-auto">
            <table className="w-full text-[13.5px]">
              <thead className="bg-pineLight text-ink">
                <tr>
                  <th className="px-4 py-2.5">
                    <input type="checkbox" checked={allOnPageSelected} onChange={toggleAllOnPage} className="h-4 w-4" />
                  </th>
                  <th className="text-left px-4 py-2.5 font-semibold">Pegawai</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Nama Jabatan</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Nilai Tunjangan Kinerja</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Potongan Awal</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Tunjangan Kinerja</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Potongan %</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Potongan Rp</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Tunjangan Kinerja Diterima</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {calculations.map((c) => (
                  <tr key={c.employee_id} className="border-t border-line">
                    <td className="px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={selected.has(c.employee_id)}
                        onChange={() => toggleRow(c.employee_id, c.name)}
                        className="h-4 w-4"
                      />
                    </td>
                    <td className="px-4 py-2.5 text-ink">
                      {c.name}
                      {c.nip ? <span className="block text-[11.5px] text-muted">{c.nip}</span> : null}
                    </td>
                    <td className="px-4 py-2.5 text-muted">{c.position_name ?? "-"}</td>
                    <td className="px-4 py-2.5 text-muted text-right">Rp{rupiah(c.job_class_amount)}</td>
                    <td className="px-4 py-2.5 text-muted text-right">Rp{rupiah(c.initial_deduction)}</td>
                    <td className="px-4 py-2.5 text-muted text-right">Rp{rupiah(c.base_amount)}</td>
                    <td className="px-4 py-2.5 text-muted text-right">{Number(c.deduction_percent).toFixed(2)}%</td>
                    <td className="px-4 py-2.5 text-muted text-right">Rp{rupiah(c.deduction_amount)}</td>
                    <td className="px-4 py-2.5 text-ink text-right font-semibold">Rp{rupiah(c.net_amount)}</td>
                    <td className="px-4 py-2.5">
                      <Link
                        href={`/admin/tukin/${c.employee_id}?period=${period}`}
                        className="rounded-full border border-line px-3 py-1.5 text-[12px] font-semibold text-ink hover:bg-pineLight"
                      >
                        Detail
                      </Link>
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
