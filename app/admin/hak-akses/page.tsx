"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ROLE_LABEL, isSuperadmin } from "../../../lib/roles";

// Sistem > Hak Akses (khusus superadmin): daftar admin & superadmin aplikasi presensi,
// tambah admin dari data pegawai, ubah peran, cabut akses. Perubahan peran lewat
// PATCH /api/admin/pegawai/[id]/role (pengaman superadmin terakhir & diri sendiri ada di sana).

type Pegawai = {
  id: string;
  name: string;
  nip: string | null;
  role: string;
  unit_name: string | null;
  position_title: string | null;
  employment_status: string | null;
};

type Role = "pegawai" | "admin" | "superadmin";

const inputClass =
  "rounded-full border border-line bg-pineLight px-4 py-2 text-[13.5px] text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-pine/30";

function RoleBadge({ role }: { role: string }) {
  return (
    <span
      className={`rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${
        role === "superadmin" ? "bg-violet-100 text-violet-800" : "bg-emerald-100 text-emerald-800"
      }`}
    >
      {ROLE_LABEL[role] ?? role}
    </span>
  );
}

export default function HakAksesPage() {
  const [me, setMe] = useState<{ id: string; role: string } | null>(null);
  const [meLoaded, setMeLoaded] = useState(false);
  const [admins, setAdmins] = useState<Pegawai[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Pegawai[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setMe(d?.user ? { id: d.user.id, role: d.user.role } : null))
      .catch(() => setMe(null))
      .finally(() => setMeLoaded(true));
  }, []);

  const loadAdmins = useCallback(() => {
    setLoading(true);
    return fetch("/api/admin/pegawai?role=admin&pageSize=100")
      .then((r) => r.json())
      .then((d) => setAdmins(d.pegawai ?? []))
      .catch(() => setError("Gagal memuat daftar admin."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadAdmins();
  }, [loadAdmins]);

  // Cari pegawai untuk dijadikan admin.
  useEffect(() => {
    const q = search.trim();
    if (q.length < 3) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => {
      setSearching(true);
      fetch(`/api/admin/pegawai?q=${encodeURIComponent(q)}&pageSize=10`)
        .then((r) => r.json())
        .then((d) => setResults(d.pegawai ?? []))
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  async function setRole(p: Pegawai, role: Role) {
    const msg =
      role === "superadmin"
        ? `Jadikan ${p.name} SUPERADMIN? Ia bisa mengatur hak akses admin dan melihat Log Aktivitas.`
        : role === "admin"
          ? `Jadikan ${p.name} admin aplikasi presensi?`
          : `Cabut hak akses ${p.name}? Ia tidak bisa lagi masuk ke aplikasi presensi.`;
    if (!confirm(msg)) return;
    setBusyId(p.id);
    setError("");
    setMessage("");
    try {
      const res = await fetch(`/api/admin/pegawai/${p.id}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Gagal mengubah hak akses.");
        return;
      }
      setMessage(
        role === "pegawai" ? `Hak akses ${p.name} dicabut.` : `${p.name} sekarang ${ROLE_LABEL[role].toLowerCase()}.`,
      );
      setResults((rs) => rs.map((r) => (r.id === p.id ? { ...r, role } : r)));
      await loadAdmins();
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setBusyId(null);
    }
  }

  if (meLoaded && !isSuperadmin(me?.role)) {
    return (
      <div className="mx-auto w-full max-w-screen-2xl px-5 py-14 md:py-10 lg:px-10">
        <h1 className="font-display font-extrabold text-[28px] leading-tight text-ink">Hak Akses</h1>
        <p className="mt-3 text-[14px] text-muted">Halaman ini hanya dapat dibuka oleh superadmin.</p>
      </div>
    );
  }

  const supers = admins.filter((a) => a.role === "superadmin").length;

  return (
    <div className="mx-auto w-full max-w-screen-2xl px-5 py-14 md:py-10 lg:px-10">
      <header className="mb-8">
        <h1 className="font-display font-extrabold text-[28px] leading-tight text-ink">Hak Akses</h1>
        <p className="mt-1.5 text-[14px] text-muted">
          Kelola pegawai yang dapat masuk ke aplikasi presensi. Admin mengelola data kepegawaian & presensi; superadmin juga
          mengatur hak akses dan melihat Log Aktivitas.
        </p>
      </header>

      {error && <p className="mb-4 text-[13px] text-red-700">{error}</p>}
      {message && <p className="mb-4 text-[13px] text-cardGreenDark">{message}</p>}

      <section className="mb-6 rounded-card border border-line bg-panel p-5 shadow-card">
        <p className="mb-3 font-mono text-[11px] uppercase tracking-wide text-muted">Tambah admin</p>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama atau NIP pegawai (min. 3 huruf)…"
          className={`${inputClass} w-full sm:max-w-md`}
        />
        {search.trim().length >= 3 && (
          <div className="mt-3">
            {searching ? (
              <p className="text-[13px] text-muted">Mencari…</p>
            ) : results.length === 0 ? (
              <p className="text-[13px] text-muted">Tidak ada pegawai yang cocok.</p>
            ) : (
              <ul className="divide-y divide-line rounded-2xl border border-line">
                {results.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[13.5px] text-ink">
                        {p.name}
                        {p.employment_status === "nonaktif" && <span className="ml-2 text-[11.5px] text-red-700">(nonaktif)</span>}
                      </p>
                      <p className="text-[12px] text-muted">
                        {[p.nip, p.position_title || p.unit_name].filter(Boolean).join(" · ") || "-"}
                      </p>
                    </div>
                    {p.role === "admin" || p.role === "superadmin" ? (
                      <RoleBadge role={p.role} />
                    ) : (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setRole(p, "admin")}
                          disabled={busyId !== null}
                          className="rounded-full border border-line px-3 py-1.5 text-[12px] font-semibold text-ink transition-colors hover:bg-pineLight disabled:opacity-50"
                        >
                          Jadikan admin
                        </button>
                        <button
                          type="button"
                          onClick={() => setRole(p, "superadmin")}
                          disabled={busyId !== null}
                          className="rounded-full border border-line px-3 py-1.5 text-[12px] font-semibold text-violet-800 transition-colors hover:bg-violet-50 disabled:opacity-50"
                        >
                          Jadikan superadmin
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <section>
        <p className="mb-3 font-mono text-[11px] uppercase tracking-wide text-muted">
          Admin & superadmin ({admins.length})
        </p>
        {loading ? (
          <p className="text-[14px] text-muted">Memuat…</p>
        ) : admins.length === 0 ? (
          <p className="text-[14px] text-muted">Belum ada admin.</p>
        ) : (
          <div className="overflow-hidden overflow-x-auto rounded-card border border-line bg-panel shadow-card">
            <table className="w-full text-[13.5px]">
              <thead className="bg-pineLight text-ink">
                <tr>
                  <th className="px-4 py-2.5 text-left font-semibold">Nama</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Jabatan / Unit</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Peran</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {[...admins]
                  .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === "superadmin" ? -1 : 1))
                  .map((p) => {
                    const self = p.id === me?.id;
                    const lastSuper = p.role === "superadmin" && supers <= 1;
                    return (
                      <tr key={p.id} className="border-t border-line">
                        <td className="px-4 py-2.5">
                          <Link href={`/admin/pegawai/${p.id}`} className="text-ink hover:text-pine hover:underline">
                            {p.name}
                          </Link>
                          {self && <span className="ml-2 text-[11.5px] font-semibold text-pine">(Anda)</span>}
                          <p className="text-[12px] text-muted">{p.nip ?? "-"}</p>
                        </td>
                        <td className="px-4 py-2.5 text-muted">{p.position_title || p.unit_name || "-"}</td>
                        <td className="px-4 py-2.5">
                          <RoleBadge role={p.role} />
                        </td>
                        <td className="px-4 py-2.5">
                          {self ? (
                            <span className="text-[12px] text-muted">Tidak bisa mengubah akun sendiri</span>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              {p.role === "admin" ? (
                                <button
                                  type="button"
                                  onClick={() => setRole(p, "superadmin")}
                                  disabled={busyId !== null}
                                  className="rounded-full border border-line px-3 py-1.5 text-[12px] font-semibold text-violet-800 transition-colors hover:bg-violet-50 disabled:opacity-50"
                                >
                                  Jadikan superadmin
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setRole(p, "admin")}
                                  disabled={busyId !== null || lastSuper}
                                  title={lastSuper ? "Superadmin terakhir tidak bisa diturunkan" : undefined}
                                  className="rounded-full border border-line px-3 py-1.5 text-[12px] font-semibold text-ink transition-colors hover:bg-pineLight disabled:opacity-50"
                                >
                                  Jadikan admin
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setRole(p, "pegawai")}
                                disabled={busyId !== null || lastSuper}
                                title={lastSuper ? "Superadmin terakhir tidak bisa dicabut" : undefined}
                                className="rounded-full border border-line px-3 py-1.5 text-[12px] font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50"
                              >
                                {busyId === p.id ? "Menyimpan…" : "Cabut akses"}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
