// Verifikasi email + password akun SIAKAD lewat endpoint resmi Sevima
// POST /siakadcloud/v1/user/login (header X-App-Key/X-Secret-Key sama dengan sync pegawai).
// Password hanya diteruskan sekali ke Sevima untuk verifikasi -- tidak pernah disimpan
// atau di-log di sini.

export type SevimaLoginResult =
  | { ok: true; email: string; name: string | null; nips: string[] }
  | { ok: false; reason: "invalid" | "inactive" | "unavailable" | "not_configured" };

type SevimaRole = { id_role?: string; nip?: string | null; nama_role?: string };
type SevimaLoginBody = {
  attributes?: {
    nama?: string;
    email?: string;
    status_aktif?: string | number;
    role?: SevimaRole[];
    nip?: string | null;
  };
};

export async function verifySevimaCredentials(email: string, password: string): Promise<SevimaLoginResult> {
  if (!process.env.SEVIMA_APP_KEY || !process.env.SEVIMA_SECRET_KEY) {
    return { ok: false, reason: "not_configured" };
  }
  const baseUrl = process.env.SEVIMA_API_URL || "https://api.sevimaplatform.com";

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/siakadcloud/v1/user/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-App-Key": process.env.SEVIMA_APP_KEY,
        "X-Secret-Key": process.env.SEVIMA_SECRET_KEY,
      },
      body: JSON.stringify({ email, password }),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return { ok: false, reason: "unavailable" };
  }

  // Respons error Sevima: {"errors":{"code":...,"detail":"..."}}. Diamati di produksi:
  //  - 401 "API key tidak ditemukan..."      -> kunci X-App-Key/X-Secret-Key server salah/kosong
  //  - 422 "The selected email is invalid."  -> akun/email tidak dikenal
  // Masalah kunci API adalah konfigurasi server, bukan salah password -- jangan sampai pegawai
  // diberi tahu "password salah" padahal server yang salah konfigurasi.
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { errors?: { detail?: string } } | null;
    const detail = err?.errors?.detail ?? "";
    if (/api ?key|app ?key|secret ?key/i.test(detail)) return { ok: false, reason: "not_configured" };
    if (res.status >= 400 && res.status < 500) return { ok: false, reason: "invalid" };
    return { ok: false, reason: "unavailable" };
  }

  // Dokumentasi menunjukkan {type, id, attributes} di level atas, tapi endpoint list Sevima
  // membungkus dalam "data" -- terima keduanya (objek atau array) supaya tidak rapuh.
  const raw = (await res.json().catch(() => null)) as
    | (SevimaLoginBody & { data?: SevimaLoginBody | SevimaLoginBody[] })
    | null;
  const wrapped = Array.isArray(raw?.data) ? raw?.data[0] : raw?.data;
  const attrs = raw?.attributes ?? wrapped?.attributes;
  if (!attrs) {
    console.error("Login SIAKAD: respons sukses Sevima tanpa attributes, kunci level atas:", Object.keys(raw ?? {}));
    return { ok: false, reason: "unavailable" };
  }
  if (attrs.status_aktif !== undefined && String(attrs.status_aktif) !== "1") {
    return { ok: false, reason: "inactive" };
  }

  // NIP ada di tiap entri role (DSN, PEG, dst.) -- kumpulkan semuanya; untuk dosen non-PNS
  // isinya bisa NIDN, sama seperti data /dosen yang dipakai sync.
  const nips = new Set<string>();
  for (const r of attrs.role ?? []) {
    const nip = r.nip?.trim();
    if (nip) nips.add(nip);
  }
  if (attrs.nip?.trim()) nips.add(attrs.nip.trim());

  return {
    ok: true,
    email: (attrs.email || email).trim().toLowerCase(),
    name: attrs.nama?.trim() || null,
    nips: [...nips],
  };
}
