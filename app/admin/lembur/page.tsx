// Menu Lembur sementara ditutup: hanya menampilkan pemberitahuan. Halaman pengelolaan lembur
// sebelumnya (daftar + tambah/ubah/hapus, memakai /api/admin/lembur) ada di riwayat git --
// kembalikan dari commit sebelum perubahan ini saat fiturnya siap dibuka lagi.
export default function LemburPage() {
  return (
    <div className="mx-auto w-full max-w-screen-2xl px-5 py-14 md:py-10 lg:px-10">
      <header className="mb-8">
        <h1 className="font-display font-extrabold text-[28px] leading-tight text-ink">Lembur</h1>
      </header>

      <div className="rounded-card border border-line bg-panel p-8 text-center shadow-card">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-pineLight text-pine">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden className="h-6 w-6 stroke-current">
            <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3 2" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <p className="mt-4 font-display text-[18px] font-bold text-ink">Fitur ini sedang dalam pengembangan</p>
      </div>
    </div>
  );
}
