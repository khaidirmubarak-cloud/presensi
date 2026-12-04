"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import Pagination from "../../../components/Pagination";

type Pegawai = {
  id: string;
  name: string;
  nip: string | null;
  department: string | null;
  status: string;
  role: string;
  phone_number: string | null;
  finger_id: number | null;
  employee_category: string | null;
  employment_status: string | null;
  rank_code: string | null;
  unit_name: string | null;
  position_title: string | null;
  login_email_count: number;
  last_lkh_login: string | null;
};

// Filter pemakaian aplikasi LKH -- sama dengan kartu "Pemakaian aplikasi LKH" di Beranda
// (hanya pegawai aktif). Bisa dibuka langsung lewat /admin/pegawai?pemakaian=...
const PEMAKAIAN_OPTIONS: { value: string; label: string }[] = [
  { value: "wa_terhubung", label: "WhatsApp terhubung" },
  { value: "wa_belum", label: "WhatsApp belum terhubung" },
  { value: "login_lkh", label: "Pernah masuk dashboard LKH" },
  { value: "login_lkh_belum", label: "Belum pernah masuk LKH" },
  { value: "kirim_lkh", label: "Mengirim LKH bulan ini" },
  { value: "kirim_lkh_belum", label: "Belum mengirim LKH bulan ini" },
  { value: "email_ada", label: "Punya email login" },
  { value: "email_belum", label: "Belum punya email login" },
];

function formatLogin(value: string | null): string {
  if (!value) return "";
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Makassar" }).format(
    new Date(`${value.replace(" ", "T")}Z`),
  );
}

const PAGE_SIZES = [10, 50, 100];

export default function AdminPegawaiPage() {
  const searchParams = useSearchParams();
  const [pegawai, setPegawai] = useState<Pegawai[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState("");
  const [nip, setNip] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // Tambah pegawai manual hanya lewat tombol + dialog (bukan form terbuka) supaya tidak
  // dipakai untuk pegawai yang seharusnya masuk lewat "Sync dari Sevima" (rawan data ganda).
  const [addOpen, setAddOpen] = useState(false);
  const [addMessage, setAddMessage] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [syncError, setSyncError] = useState("");
  // Pegawai di sistem yang hanya cocok dengan akun TIDAK AKTIF di Sevima (hasil sync terakhir).
  const [inactiveExisting, setInactiveExisting] = useState<
    { id: string; name: string; nip: string | null; sevimaStatus: string; origin: string }[]
  >([]);

  const [fingerConflicts, setFingerConflicts] = useState<
    { id: string; name: string; current: number | null; sevima: number; usedBy: string | null }[]
  >([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [category, setCategory] = useState("");
  const [fingerFilter, setFingerFilter] = useState(searchParams.get("finger") ?? "");
  const [pemakaian, setPemakaian] = useState(searchParams.get("pemakaian") ?? "");
  const [adminOnly, setAdminOnly] = useState(false);
  const [categories, setCategories] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const loadPegawai = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (debouncedSearch) params.set("q", debouncedSearch);
    if (category) params.set("category", category);
    if (fingerFilter) params.set("finger", fingerFilter);
    if (adminOnly) params.set("role", "admin");
    if (pemakaian) params.set("pemakaian", pemakaian);
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));

    return fetch(`/api/admin/pegawai?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        setPegawai(d.pegawai ?? []);
        setTotal(d.total ?? 0);
        setCategories(d.categories ?? []);
      })
      .finally(() => setLoading(false));
  }, [debouncedSearch, category, fingerFilter, adminOnly, pemakaian, page, pageSize]);

  useEffect(() => {
    loadPegawai();
  }, [loadPegawai]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const res = await fetch("/api/admin/pegawai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, nip }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Gagal menambahkan pegawai.");
        return;
      }

      setAddMessage(`${name.trim()} ditambahkan. Lengkapi datanya di halaman detail pegawai.`);
      setName("");
      setNip("");
      setAddOpen(false);
      loadPegawai();
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setSubmitting(false);
    }
  }

  function openAdd() {
    setError("");
    setAddMessage("");
    setAddOpen(true);
  }

  async function handleSyncSevima() {
    setSyncError("");
    setSyncMessage("");
    setInactiveExisting([]);
    setFingerConflicts([]);
    setSyncing(true);

    try {
      const res = await fetch("/api/admin/pegawai/sync-sevima", { method: "POST" });
      const data = await res.json();

      if (!res.ok) {
        setSyncError(data.error || "Gagal sinkronisasi dari Sevima.");
        return;
      }

      setSyncMessage(
        `${data.created} pegawai baru ditambahkan, ${data.skipped} sudah terdaftar (dilewati)` +
          (data.emailsLinked ? `, ${data.emailsLinked} email login (Google) baru dihubungkan` : "") +
          (data.fingersLinked ? `, ${data.fingersLinked} ID finger diisi dari Sevima` : "") +
          (data.sevimaIdsSaved ? `, ${data.sevimaIdsSaved} ID pegawai Sevima disimpan` : "") +
          (data.skippedInactive ? `, ${data.skippedInactive} akun tidak aktif di Sevima tidak diimpor` : "") +
          "." +
          (data.emailNote ? ` ${data.emailNote}` : ""),
      );
      setInactiveExisting(data.inactiveExisting ?? []);
      setFingerConflicts(data.fingerConflicts ?? []);
      loadPegawai();
    } catch {
      setSyncError("Terjadi kesalahan jaringan.");
    } finally {
      setSyncing(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="mx-auto w-full max-w-screen-2xl px-5 py-14 md:py-10 lg:px-10">

      <header className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display font-extrabold text-[28px] leading-tight text-ink">Data Pegawai</h1>
        <button
          type="button"
          onClick={openAdd}
          className="rounded-full border border-line bg-panel px-4 py-2 text-[13px] font-semibold text-ink shadow-soft hover:bg-pineLight transition-colors"
        >
          + Tambah pegawai manual
        </button>
      </header>

      {addMessage && <p className="-mt-4 mb-6 text-[13px] text-cardGreenDark">{addMessage}</p>}

      <section className="rounded-card bg-panel border border-line shadow-card p-5 mb-6">
        <p className="font-mono text-[11px] uppercase tracking-wide text-muted mb-3">
          Sinkronisasi dari Sevima
        </p>
        <p className="text-[13px] text-muted mb-3">Pembaruan Data dari akun Sevima</p>
        {syncError && <p className="text-[13px] text-red-700 mb-3">{syncError}</p>}
        {syncMessage && <p className="text-[13px] text-cardGreenDark mb-3">{syncMessage}</p>}
        {inactiveExisting.length > 0 && (
          <div className="mb-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
            <p className="text-[12.5px] font-semibold text-amber-900">
              {inactiveExisting.length} pegawai di sistem ini akunnya tidak aktif di Sevima — periksa, lalu hapus
              (bila duplikat/tanpa data) atau ubah Status kepegawaian menjadi Nonaktif:
            </p>
            <ul className="mt-2 space-y-1">
              {inactiveExisting.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-2 text-[12.5px] text-amber-900">
                  <Link href={`/admin/pegawai/${r.id}`} className="font-semibold underline">
                    {r.name}
                  </Link>
                  <span>
                    {r.nip ?? "-"} · {r.sevimaStatus} di Sevima · asal {r.origin}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {fingerConflicts.length > 0 && (
          <div className="mb-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
            <p className="text-[12.5px] font-semibold text-amber-900">
              {fingerConflicts.length} pegawai punya ID finger yang berbeda dengan Sevima — tidak diubah otomatis,
              periksa di halaman detail pegawai:
            </p>
            <ul className="mt-2 space-y-1">
              {fingerConflicts.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-2 text-[12.5px] text-amber-900">
                  <Link href={`/admin/pegawai/${r.id}`} className="font-semibold underline">
                    {r.name}
                  </Link>
                  <span>
                    di sini {r.current ?? "kosong"} · di Sevima {r.sevima}
                    {r.usedBy ? ` (ID ${r.sevima} sedang dipakai ${r.usedBy})` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <button
          type="button"
          onClick={handleSyncSevima}
          disabled={syncing}
          className="rounded-full border border-line bg-pineLight px-5 py-2.5 text-[13.5px] font-semibold text-ink hover:bg-pineLight transition-colors disabled:opacity-60"
        >
          {syncing ? "Menyinkronkan…" : "Sync dari Sevima"}
        </button>
      </section>

      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 px-4" onClick={() => !submitting && setAddOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="tambah-pegawai-judul"
            className="w-full max-w-md rounded-card border border-line bg-panel p-5 shadow-card"
            onClick={(e) => e.stopPropagation()}
          >
            <p id="tambah-pegawai-judul" className="font-display text-[18px] font-bold text-ink">
              Tambah pegawai manual
            </p>
            <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-900">
              Pegawai yang terdaftar di Sevima <strong>jangan</strong> ditambahkan di sini — gunakan{" "}
              <strong>Sync dari Sevima</strong> agar tidak terjadi data ganda. Fitur ini hanya untuk pegawai yang
              belum ada di Sevima. Cari dulu nama/NIP-nya di daftar pegawai.
            </div>
            <form onSubmit={handleSubmit} className="mt-4 space-y-3">
              <label className="block">
                <span className="block text-[12.5px] font-semibold text-ink mb-1.5">Nama lengkap</span>
                <input
                  type="text"
                  required
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-full border border-line bg-pineLight px-4 py-2 text-[13.5px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30"
                />
              </label>
              <label className="block">
                <span className="block text-[12.5px] font-semibold text-ink mb-1.5">NIP</span>
                <input
                  type="text"
                  required
                  value={nip}
                  onChange={(e) => setNip(e.target.value)}
                  className="w-full rounded-full border border-line bg-pineLight px-4 py-2 text-[13.5px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30"
                />
              </label>
              {error && <p className="text-[13px] text-red-700">{error}</p>}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  disabled={submitting}
                  className="rounded-full border border-line px-5 py-2.5 text-[13.5px] font-semibold text-ink hover:bg-pineLight transition-colors disabled:opacity-60"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-full bg-cardGreen px-5 py-2.5 text-[13.5px] font-semibold text-canvas hover:bg-cardGreenDark transition-colors disabled:opacity-60"
                >
                  {submitting ? "Menyimpan…" : "Tambah pegawai"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <section>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <p className="font-mono text-[11px] uppercase tracking-wide text-muted">
            Daftar pegawai ({total})
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              placeholder="Cari nama atau NIP…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="rounded-full border border-line bg-pineLight px-4 py-2 text-[13px] text-ink w-56 focus:outline-none focus:ring-2 focus:ring-pine/30"
            />
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="rounded-full border border-line bg-pineLight px-4 py-2 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30"
            >
              <option value="">Semua kategori</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={fingerFilter}
              onChange={(e) => {
                setFingerFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-full border border-line bg-pineLight px-4 py-2 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30"
            >
              <option value="">Semua ID finger</option>
              <option value="kosong">Tanpa ID finger</option>
            </select>
            <select
              value={pemakaian}
              onChange={(e) => {
                setPemakaian(e.target.value);
                setPage(1);
              }}
              className="rounded-full border border-line bg-pineLight px-4 py-2 text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-pine/30"
            >
              <option value="">Semua pemakaian LKH</option>
              {PEMAKAIAN_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-[12.5px] text-ink">
              <input
                type="checkbox"
                checked={adminOnly}
                onChange={(e) => {
                  setAdminOnly(e.target.checked);
                  setPage(1);
                }}
                className="h-4 w-4"
              />
              Hanya admin/superadmin
            </label>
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
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {loading ? (
          <p className="text-[14px] text-muted">Memuat…</p>
        ) : pegawai.length === 0 ? (
          <p className="text-[14px] text-muted">
            {debouncedSearch || category || fingerFilter || adminOnly || pemakaian ? "Tidak ada pegawai yang cocok." : "Belum ada pegawai."}
          </p>
        ) : (
          <div className="rounded-card border border-line bg-panel shadow-card overflow-hidden overflow-x-auto">
            <table className="w-full text-[13.5px]">
              <thead className="bg-pineLight text-ink">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Nama</th>
                  <th className="text-left px-4 py-2.5 font-semibold">NIP</th>
                  <th className="text-left px-4 py-2.5 font-semibold">ID Finger</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Kategori</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Golongan</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Unit</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Status</th>
                  <th className="text-left px-4 py-2.5 font-semibold">WhatsApp</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Login LKH</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {pegawai.map((p) => (
                  <tr key={p.id} className="border-t border-line">
                    <td className="px-4 py-2.5 text-ink">
                      {p.name}
                      {(p.role === "admin" || p.role === "superadmin") && (
                        <span
                          className={`ml-2 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                            p.role === "superadmin" ? "bg-violet-100 text-violet-800" : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {p.role === "superadmin" ? "Superadmin" : "Admin"}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-muted">{p.nip ?? "-"}</td>
                    <td className="px-4 py-2.5">
                      {p.finger_id !== null ? (
                        <span className="font-mono text-[12.5px] text-ink">{p.finger_id}</span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11.5px] font-semibold text-amber-800">Kosong</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-muted">{p.employee_category ?? "-"}</td>
                    <td className="px-4 py-2.5 text-muted">{p.rank_code ?? "-"}</td>
                    <td className="px-4 py-2.5 text-muted">{p.unit_name ?? "-"}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${
                          p.employment_status === "nonaktif"
                            ? "bg-red-100 text-red-800"
                            : "bg-pineLight text-ink"
                        }`}
                      >
                        {p.employment_status === "nonaktif" ? "Nonaktif" : "Aktif"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${
                          p.status === "active" && p.phone_number ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {p.status === "active" && p.phone_number ? "Terhubung" : "Belum"}
                      </span>
                      {p.phone_number ? <span className="block mt-1 text-[11.5px] text-muted">{p.phone_number}</span> : null}
                    </td>
                    <td className="px-4 py-2.5 text-[12.5px]">
                      <span className="text-ink">{Number(p.login_email_count) > 0 ? `${p.login_email_count} email` : "-"}</span>
                      {p.last_lkh_login ? (
                        <span className="block mt-1 text-[11.5px] text-muted">Terakhir masuk {formatLogin(p.last_lkh_login)}</span>
                      ) : Number(p.login_email_count) > 0 ? (
                        <span className="block mt-1 text-[11.5px] text-muted">Belum pernah masuk</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5">
                      <Link
                        href={`/admin/pegawai/${p.id}`}
                        className="rounded-full border border-line px-3 py-1.5 text-[12px] font-semibold text-ink hover:bg-pineLight transition-colors"
                      >
                        Detail
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && total > 0 && (
          <Pagination
            page={page}
            totalPages={totalPages}
            onPrev={() => setPage((p) => Math.max(1, p - 1))}
            onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
          />
        )}
      </section>
    </div>
  );
}
