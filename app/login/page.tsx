"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import ThemeToggle from "../../components/ThemeToggle";

// Pesan untuk ?error=... dari alur "Masuk dengan Google" (app/api/auth/google/*).
const GOOGLE_ERRORS: Record<string, string> = {
  google_tidak_terdaftar:
    "Email Google ini belum terdaftar pada data pegawai. Masuk dengan akun SIAKAD sekali dulu, atau minta email ditambahkan di detail pegawai.",
  google_gagal: "Masuk dengan Google gagal. Silakan coba lagi.",
  google_dibatalkan: "Masuk dengan Google dibatalkan.",
  google_nonaktif: "Masuk dengan Google belum diaktifkan. Gunakan akun SIAKAD.",
  bukan_admin: "Akun ini tidak punya akses ke aplikasi kepegawaian.",
};

const inputClass =
  "w-full rounded-full border border-line bg-pineLight px-4 py-2.5 text-[13.5px] text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-pine/30";

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"siakad" | "wa">("siakad");
  const [identifier, setIdentifier] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleAvailable, setGoogleAvailable] = useState(false);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("error");
    if (code && GOOGLE_ERRORS[code]) setError(GOOGLE_ERRORS[code]);
    fetch("/api/auth/providers")
      .then((r) => r.json())
      .then((d) => setGoogleAvailable(Boolean(d.google)))
      .catch(() => setGoogleAvailable(false));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "siakad" ? { identifier, password } : { phone_number: phoneNumber, password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Gagal masuk.");
        return;
      }
      router.push("/admin/pegawai");
      router.refresh();
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setLoading(false);
    }
  }

  function switchMode(next: "siakad" | "wa") {
    setMode(next);
    setPassword("");
    setError("");
  }

  return (
    <main className="mx-auto max-w-sm px-5 pt-10 pb-16 sm:pt-16">
      <div className="flex justify-end">
        <ThemeToggle />
      </div>
      <div className="flex flex-col items-center text-center mb-6">
        <div className="mb-4 rounded-2xl bg-white p-2 shadow-card">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-uin-palopo.jpg" alt="Logo UIN Palopo" width={72} height={74} className="h-[74px] w-[72px]" />
        </div>
        <h1 className="font-display font-extrabold text-[26px] leading-tight text-ink">Masuk</h1>
        <p className="mt-1.5 text-[13.5px] text-muted max-w-[19rem]">
          Presensi & Kepegawaian UIN Palopo — khusus admin. Masuk dengan akun Google atau akun SIAKAD Anda.
        </p>
      </div>

      <div className="rounded-card bg-panel border border-line shadow-card p-5">
        {googleAvailable && (
          <>
            <a
              href="/api/auth/google"
              className="flex w-full items-center justify-center gap-2.5 rounded-full border border-line bg-panel px-4 py-2.5 text-[14px] font-semibold text-ink hover:bg-pineLight transition-colors"
            >
              <GoogleIcon />
              Masuk dengan Google
            </a>
            <div className="my-5 flex items-center gap-3 text-[12px] text-muted">
              <span className="h-px flex-1 bg-line" />
              atau
              <span className="h-px flex-1 bg-line" />
            </div>
          </>
        )}

        <form onSubmit={handleSubmit}>
          {mode === "siakad" ? (
            <label className="block mb-4">
              <span className="block text-[12.5px] font-semibold text-ink mb-1.5">Email akun SIAKAD</span>
              <input
                type="email"
                required
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="nama@uinpalopo.ac.id"
                className={inputClass}
              />
            </label>
          ) : (
            <label className="block mb-4">
              <span className="block text-[12.5px] font-semibold text-ink mb-1.5">Nomor WhatsApp</span>
              <input
                type="tel"
                required
                autoComplete="username"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="0812xxxxxxx"
                className={inputClass}
              />
            </label>
          )}

          <label className="block mb-4">
            <span className="block text-[12.5px] font-semibold text-ink mb-1.5">
              {mode === "siakad" ? "Password SIAKAD" : "Password"}
            </span>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              className={inputClass}
            />
          </label>

          {error && <p className="text-[13px] text-red-700 mb-4">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-cardGreen px-4 py-2.5 text-[13.5px] font-semibold text-canvas hover:bg-cardGreenDark transition-colors disabled:opacity-60"
          >
            {loading ? "Memproses…" : mode === "siakad" ? "Masuk dengan akun SIAKAD" : "Masuk"}
          </button>
        </form>
      </div>

      <p className="mt-5 text-center text-[12.5px] text-muted">
        {mode === "siakad" ? (
          <button type="button" onClick={() => switchMode("wa")} className="font-semibold text-pine hover:underline">
            Masuk dengan nomor WhatsApp + password
          </button>
        ) : (
          <button type="button" onClick={() => switchMode("siakad")} className="font-semibold text-pine hover:underline">
            Kembali ke login akun SIAKAD
          </button>
        )}
      </p>
    </main>
  );
}
