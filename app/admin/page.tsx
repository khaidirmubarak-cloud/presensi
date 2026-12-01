"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

// Beranda admin: identitas pengguna yang sedang masuk + ringkasan data pegawai, pemakaian
// LKH, dan presensi hari ini (GET /api/admin/dashboard, GET /api/me).

type Dashboard = {
  today: string;
  hariLibur: boolean;
  pegawai: {
    total: number;
    aktif: number;
    nonaktif: number;
    waTerhubung: number;
    punyaEmail: number;
    pernahLoginLkh: number;
    tanpaFinger: number;
    tanpaUnit: number;
    sevimaDiakui: number;
    admin: number;
  };
  kategori: { kategori: string; jumlah: number }[];
  lkh: { pegawaiBulanIni: number; laporanBulanIni: number; pegawaiHariIni: number; tren: { tanggal: string; pegawai: number }[] };
  presensiHariIni: { hadir: number; adaMesin: number; adaSevima: number; cuti: number };
};

type Me = {
  name: string;
  role: string;
  nip: string | null;
  unitName: string | null;
  positionTitle: string | null;
  email: string | null;
};

const nf = new Intl.NumberFormat("id-ID");

function pct(part: number, whole: number): string {
  if (!whole) return "0%";
  return `${Math.round((part / whole) * 100)}%`;
}

function formatTanggalPanjang(date: string): string {
  return new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

function hariSingkat(date: string): string {
  return new Intl.DateTimeFormat("id-ID", { weekday: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

function sapaan(): string {
  const jam = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Makassar" }).format(new Date()));
  if (jam < 11) return "Selamat pagi";
  if (jam < 15) return "Selamat siang";
  if (jam < 18) return "Selamat sore";
  return "Selamat malam";
}

function StatCard({
  label,
  value,
  note,
  href,
}: {
  label: string;
  value: number;
  note?: React.ReactNode;
  href?: string;
}) {
  const body = (
    <>
      <p className="text-[12.5px] font-semibold text-muted">{label}</p>
      <p className="mt-1 font-display text-[30px] font-extrabold leading-none text-ink tabular-nums">{nf.format(value)}</p>
      {note && <p className="mt-2 text-[12.5px] text-muted">{note}</p>}
    </>
  );
  const cls = "block rounded-card border border-line bg-panel p-5 shadow-card";
  return href ? (
    <Link href={href} className={`${cls} transition-colors hover:bg-pineLight/40`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

// Batang progres: bagian dari total pegawai aktif.
function Meter({ label, value, total, hint }: { label: string; value: number; total: number; hint?: string }) {
  const w = total ? Math.min(100, (value / total) * 100) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] text-ink">{label}</p>
        <p className="text-[13px] tabular-nums text-ink">
          <span className="font-semibold">{nf.format(value)}</span>
          <span className="text-muted"> / {nf.format(total)} · {pct(value, total)}</span>
        </p>
      </div>
      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-pineLight">
        <div className="h-full rounded-full bg-pine" style={{ width: `${w}%` }} />
      </div>
      {hint && <p className="mt-1 text-[11.5px] text-muted">{hint}</p>}
    </div>
  );
}

// Tren 7 hari: satu seri (pegawai yang mengirim LKH per hari), satu warna, tanpa legenda;
// nilai muncul saat kursor di atas batang, hanya hari ini yang diberi label tetap.
function TrenLkh({ data, today }: { data: { tanggal: string; pegawai: number }[]; today: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.pegawai));
  return (
    <div>
      <div className="relative flex h-32 items-end gap-2 border-b border-line">
        {data.map((d, i) => {
          const h = (d.pegawai / max) * 100;
          const isToday = d.tanggal === today;
          return (
            <div
              key={d.tanggal}
              className="relative flex h-full flex-1 items-end justify-center"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            >
              {(hover === i || (hover === null && isToday)) && (
                <span className="absolute -top-1 left-1/2 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md bg-ink px-2 py-1 text-[11px] font-semibold text-canvas">
                  {nf.format(d.pegawai)} pegawai
                </span>
              )}
              <div
                className={`w-full max-w-[28px] rounded-t-[4px] ${hover === i ? "bg-pine" : "bg-pine/70"}`}
                style={{ height: `${Math.max(h, d.pegawai > 0 ? 2 : 0)}%` }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-2">
        {data.map((d) => (
          <p key={d.tanggal} className={`flex-1 text-center text-[11px] ${d.tanggal === today ? "font-semibold text-ink" : "text-muted"}`}>
            {d.tanggal === today ? "Hari ini" : hariSingkat(d.tanggal)}
          </p>
        ))}
      </div>
    </div>
  );
}

export default function BerandaPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/admin/dashboard")
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (!r.ok || !d) throw new Error(d?.error || "Gagal memuat ringkasan.");
        setData(d);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat ringkasan."));
    fetch("/api/me")
      .then((r) => r.json())
      .then((d) => setMe(d.user ?? null))
      .catch(() => undefined);
  }, []);

  const p = data?.pegawai;
  const aktif = p?.aktif ?? 0;

  return (
    <div className="mx-auto w-full max-w-screen-2xl px-5 py-14 md:py-10 lg:px-10">
      <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[13px] text-muted">{data ? formatTanggalPanjang(data.today) : " "}</p>
          <h1 className="font-display text-[28px] font-extrabold leading-tight text-ink">
            {sapaan()}
            {me ? `, ${me.name}` : ""}
          </h1>
          <p className="mt-1.5 text-[14px] text-muted">Ringkasan presensi & kepegawaian UIN Palopo.</p>
        </div>
        {me && (
          <div className="rounded-card border border-line bg-panel px-4 py-3 shadow-card">
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Masuk sebagai</p>
            <p className="mt-0.5 text-[14px] font-semibold text-ink">{me.name}</p>
            <p className="text-[12.5px] text-muted">
              {[me.nip, me.positionTitle || me.unitName].filter(Boolean).join(" · ") || "—"}
            </p>
            {me.email && <p className="text-[12.5px] text-muted">{me.email}</p>}
            <span className="mt-1.5 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
              {me.role === "admin" ? "Admin" : me.role}
            </span>
          </div>
        )}
      </header>

      {error && <p className="mb-6 text-[13px] text-red-700">{error}</p>}
      {!data && !error && <p className="text-[14px] text-muted">Memuat…</p>}

      {data && p && (
        <>
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Pegawai aktif"
              value={p.aktif}
              href="/admin/pegawai"
              note={`${nf.format(p.total)} total · ${nf.format(p.nonaktif)} nonaktif`}
            />
            <StatCard
              label="Terhubung WhatsApp LKH"
              value={p.waTerhubung}
              note={`${pct(p.waTerhubung, aktif)} dari pegawai aktif`}
            />
            <StatCard
              label="Mengirim LKH bulan ini"
              value={data.lkh.pegawaiBulanIni}
              note={`${nf.format(data.lkh.laporanBulanIni)} laporan · ${nf.format(data.lkh.pegawaiHariIni)} pegawai hari ini`}
            />
            <StatCard
              label="Presensi hari ini"
              value={data.presensiHariIni.hadir}
              href="/admin/presensi"
              note={
                data.hariLibur
                  ? "Hari libur / akhir pekan"
                  : `${pct(data.presensiHariIni.hadir, aktif)} hadir · ${nf.format(data.presensiHariIni.cuti)} cuti/izin`
              }
            />
          </div>

          <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-card border border-line bg-panel p-5 shadow-card">
              <p className="mb-4 font-mono text-[11px] uppercase tracking-wide text-muted">Pemakaian aplikasi LKH</p>
              <div className="space-y-4">
                <Meter label="Nomor WhatsApp terhubung" value={p.waTerhubung} total={aktif} hint="Bisa mengirim LKH lewat WhatsApp." />
                <Meter
                  label="Pernah masuk dashboard LKH"
                  value={p.pernahLoginLkh}
                  total={aktif}
                  hint="Login dengan akun SIAKAD atau Google."
                />
                <Meter label="Mengirim LKH bulan ini" value={data.lkh.pegawaiBulanIni} total={aktif} />
                <Meter label="Punya email login terdaftar" value={p.punyaEmail} total={aktif} />
              </div>
            </section>

            <section className="rounded-card border border-line bg-panel p-5 shadow-card">
              <p className="mb-1 font-mono text-[11px] uppercase tracking-wide text-muted">Pegawai mengirim LKH · 7 hari</p>
              <p className="mb-6 text-[12.5px] text-muted">Jumlah pegawai berbeda yang mengirim laporan per hari.</p>
              <TrenLkh data={data.lkh.tren} today={data.today} />
            </section>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <section className="rounded-card border border-line bg-panel p-5 shadow-card">
              <p className="mb-4 font-mono text-[11px] uppercase tracking-wide text-muted">Presensi hari ini</p>
              {data.hariLibur && <p className="mb-3 text-[12.5px] text-muted">Hari ini libur / akhir pekan.</p>}
              <dl className="space-y-2.5 text-[13px]">
                <div className="flex justify-between gap-3">
                  <dt className="text-ink">Ada scan (hadir)</dt>
                  <dd className="font-semibold tabular-nums text-ink">{nf.format(data.presensiHariIni.hadir)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Scan mesin fingerprint</dt>
                  <dd className="tabular-nums text-ink">{nf.format(data.presensiHariIni.adaMesin)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Presensi aplikasi Sevima</dt>
                  <dd className="tabular-nums text-ink">{nf.format(data.presensiHariIni.adaSevima)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Cuti / izin disetujui</dt>
                  <dd className="tabular-nums text-ink">{nf.format(data.presensiHariIni.cuti)}</dd>
                </div>
              </dl>
              <Link href="/admin/presensi" className="mt-4 inline-block text-[12.5px] font-semibold text-pine hover:underline">
                Lihat presensi →
              </Link>
            </section>

            <section className="rounded-card border border-line bg-panel p-5 shadow-card">
              <p className="mb-4 font-mono text-[11px] uppercase tracking-wide text-muted">Pegawai aktif per kategori</p>
              <ul className="space-y-2.5 text-[13px]">
                {data.kategori.map((k) => (
                  <li key={k.kategori} className="flex justify-between gap-3">
                    <span className={k.kategori === "Belum diisi" ? "text-muted" : "text-ink"}>{k.kategori}</span>
                    <span className="tabular-nums text-ink">
                      <span className="font-semibold">{nf.format(k.jumlah)}</span>
                      <span className="text-muted"> · {pct(k.jumlah, aktif)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-card border border-line bg-panel p-5 shadow-card">
              <p className="mb-4 font-mono text-[11px] uppercase tracking-wide text-muted">Perlu dilengkapi</p>
              <ul className="space-y-2.5 text-[13px]">
                <li className="flex justify-between gap-3">
                  <Link href="/admin/pegawai" className="text-ink hover:text-pine hover:underline">
                    Belum punya ID finger
                  </Link>
                  <span className={`font-semibold tabular-nums ${p.tanpaFinger ? "text-amber-700" : "text-ink"}`}>{nf.format(p.tanpaFinger)}</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span className="text-ink">Belum ada unit</span>
                  <span className={`font-semibold tabular-nums ${p.tanpaUnit ? "text-amber-700" : "text-ink"}`}>{nf.format(p.tanpaUnit)}</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span className="text-ink">Belum terhubung WhatsApp</span>
                  <span className="font-semibold tabular-nums text-ink">{nf.format(Math.max(0, aktif - p.waTerhubung))}</span>
                </li>
              </ul>
              <div className="mt-5 border-t border-line pt-4 text-[13px]">
                <div className="flex justify-between gap-3">
                  <Link href="/admin/import/presensi-sevima" className="text-ink hover:text-pine hover:underline">
                    Presensi Sevima diakui
                  </Link>
                  <span className="font-semibold tabular-nums text-ink">{nf.format(p.sevimaDiakui)}</span>
                </div>
                <div className="mt-2.5 flex justify-between gap-3">
                  <span className="text-ink">Admin aplikasi presensi</span>
                  <span className="font-semibold tabular-nums text-ink">{nf.format(p.admin)}</span>
                </div>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
