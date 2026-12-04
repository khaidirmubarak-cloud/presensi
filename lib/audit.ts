import { NextRequest } from "next/server";
import { query, queryOne, execute } from "./db";
import { getSession } from "./auth";
import { isAdminRole } from "./roles";

// Log aktivitas admin (tabel admin_activity_logs, sql/014). Dua cara mengisi:
//  - withAudit(handler): pembungkus semua endpoint admin yang mengubah data / mencetak
//    (POST/PATCH/PUT/DELETE di app/api/admin/**). Mencatat admin, aksi (dari ROUTES di bawah),
//    objek yang terkena, isian yang dikirim (tanpa rahasia), dan hasilnya.
//  - logActivity(): dipanggil langsung, mis. login/logout.
// Kegagalan menulis log TIDAK PERNAH menggagalkan aksi admin -- hanya dicatat ke console.

type Ctx = { params?: Record<string, string> };

const MASTER_NAMES: Record<string, string> = {
  "functional-positions": "jabatan fungsional",
  "gaji-pokok": "gaji pokok",
  golongan: "golongan",
  "hari-libur": "hari libur",
  "jam-kerja": "jam kerja",
  "jenis-cuti": "jenis cuti",
  "job-classes": "kelas jabatan",
  ramadhan: "periode Ramadhan",
  "tukin-nonpns-grade": "grade Non-ASN",
  "tukin-tiers": "tier potongan tukin",
  unit: "unit",
};

const VERB: Record<string, string> = { POST: "Tambah", PATCH: "Ubah", PUT: "Ubah", DELETE: "Hapus" };

type Body = Record<string, unknown>;
type Rule = {
  method: string;
  re: RegExp;
  action: string;
  label: string | ((body: Body) => string);
  skip?: (body: Body) => boolean; // mis. pratinjau yang tidak menyimpan apa pun
};

// Urutan penting: pola paling spesifik dulu.
const ROUTES: Rule[] = [
  { method: "POST", re: /^\/api\/admin\/pegawai\/sync-sevima$/, action: "pegawai.sync_sevima", label: "Sync pegawai dari Sevima" },
  { method: "POST", re: /^\/api\/admin\/pegawai$/, action: "pegawai.create", label: "Tambah pegawai manual" },
  { method: "PATCH", re: /^\/api\/admin\/pegawai\/[^/]+\/akun$/, action: "pegawai.akun", label: "Ubah nomor WhatsApp pegawai" },
  { method: "POST", re: /^\/api\/admin\/pegawai\/[^/]+\/emails$/, action: "pegawai.email_add", label: "Tambah email login pegawai" },
  { method: "DELETE", re: /^\/api\/admin\/pegawai\/[^/]+\/emails$/, action: "pegawai.email_delete", label: "Hapus email login pegawai" },
  { method: "PATCH", re: /^\/api\/admin\/pegawai\/[^/]+\/finger$/, action: "pegawai.finger", label: "Ubah ID finger pegawai" },
  {
    method: "PATCH",
    re: /^\/api\/admin\/pegawai\/[^/]+\/role$/,
    action: "pegawai.role",
    label: (b) => (b.role === "superadmin" ? "Set superadmin" : b.role === "admin" ? "Set admin" : "Cabut hak admin"),
  },
  {
    method: "PATCH",
    re: /^\/api\/admin\/pegawai\/[^/]+\/sevima-presensi$/,
    action: "pegawai.sevima_pengakuan",
    label: (b) => (b.allowed === true ? "Akui presensi Sevima" : "Cabut pengakuan presensi Sevima"),
  },
  { method: "PATCH", re: /^\/api\/admin\/pegawai\/[^/]+$/, action: "pegawai.update", label: "Ubah data pegawai" },
  { method: "DELETE", re: /^\/api\/admin\/pegawai\/[^/]+$/, action: "pegawai.delete", label: "Hapus pegawai" },
  {
    method: "POST",
    re: /^\/api\/admin\/presensi\/sync-sevima$/,
    action: "presensi.import_sevima",
    label: "Import presensi Sevima",
    skip: (b) => b.dryRun === true,
  },
  { method: "POST", re: /^\/api\/admin\/presensi\/export$/, action: "presensi.cetak", label: "Cetak presensi" },
  { method: "POST", re: /^\/api\/admin\/tukin\/export$/, action: "tukin.cetak", label: "Cetak tunjangan kinerja" },
  { method: "POST", re: /^\/api\/admin\/tukin$/, action: "tukin.hitung", label: "Hitung tunjangan kinerja" },
  { method: "PATCH", re: /^\/api\/admin\/tukin-settings$/, action: "tukin.pengaturan", label: "Ubah pengaturan potongan tukin" },
  { method: "POST", re: /^\/api\/admin\/uang-makan\/export$/, action: "uang_makan.cetak", label: "Cetak uang makan" },
  { method: "POST", re: /^\/api\/admin\/uang-makan$/, action: "uang_makan.hitung", label: "Hitung uang makan" },
  { method: "POST", re: /^\/api\/admin\/ketidakhadiran$/, action: "cuti.create", label: "Tambah cuti/izin" },
  { method: "PATCH", re: /^\/api\/admin\/ketidakhadiran\/[^/]+$/, action: "cuti.update", label: "Ubah cuti/izin" },
  { method: "DELETE", re: /^\/api\/admin\/ketidakhadiran\/[^/]+$/, action: "cuti.delete", label: "Hapus cuti/izin" },
  { method: "POST", re: /^\/api\/admin\/lembur$/, action: "lembur.create", label: "Tambah lembur" },
  { method: "PATCH", re: /^\/api\/admin\/lembur\/[^/]+$/, action: "lembur.update", label: "Ubah lembur" },
  { method: "DELETE", re: /^\/api\/admin\/lembur\/[^/]+$/, action: "lembur.delete", label: "Hapus lembur" },
  { method: "POST", re: /^\/api\/admin\/study-assignments$/, action: "tugas_belajar.create", label: "Tambah tugas belajar" },
  { method: "PATCH", re: /^\/api\/admin\/study-assignments\/[^/]+$/, action: "tugas_belajar.update", label: "Ubah tugas belajar" },
  { method: "DELETE", re: /^\/api\/admin\/study-assignments\/[^/]+$/, action: "tugas_belajar.delete", label: "Hapus tugas belajar" },
];

function resolveRule(method: string, path: string, body: Body): { action: string; label: string; skip: boolean } {
  for (const r of ROUTES) {
    if (r.method === method && r.re.test(path)) {
      return { action: r.action, label: typeof r.label === "function" ? r.label(body) : r.label, skip: !!r.skip?.(body) };
    }
  }
  const master = path.match(/^\/api\/admin\/master\/([^/]+)/);
  if (master) {
    const name = MASTER_NAMES[master[1]] ?? master[1];
    return { action: `master.${master[1]}.${method.toLowerCase()}`, label: `${VERB[method] ?? method} ${name}`, skip: false };
  }
  return { action: `lain.${method.toLowerCase()}`, label: `${VERB[method] ?? method} ${path.replace("/api/admin/", "")}`, skip: false };
}

const SECRET_KEY = /pass|secret|token|hash/i;
const MAX_DETAILS = 4000;

function sanitize(value: unknown, depth = 0): unknown {
  if (depth > 4) return "…";
  if (Array.isArray(value)) {
    const out = value.slice(0, 50).map((v) => sanitize(v, depth + 1));
    if (value.length > 50) out.push(`… +${value.length - 50}`);
    return out;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY.test(k) ? "[disembunyikan]" : sanitize(v, depth + 1);
    }
    return out;
  }
  if (typeof value === "string" && value.length > 300) return `${value.slice(0, 300)}…`;
  return value;
}

async function readBody(req: NextRequest): Promise<Body> {
  const type = req.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/json")) {
      const b = await req.clone().json();
      return b && typeof b === "object" && !Array.isArray(b) ? (b as Body) : { value: b };
    }
    if (type.includes("multipart/form-data") || type.includes("application/x-www-form-urlencoded")) {
      const fd = await req.clone().formData();
      const out: Body = {};
      fd.forEach((v, k) => {
        out[k] = typeof v === "string" ? v : `[berkas: ${(v as File).name}]`;
      });
      return out;
    }
  } catch {
    // body kosong / bukan JSON -- abaikan
  }
  return {};
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

async function employeeNames(ids: string[]): Promise<string[]> {
  const unique = [...new Set(ids.filter(Boolean))].slice(0, 50);
  if (unique.length === 0) return [];
  const rows = await query<{ id: string; name: string }>(
    `SELECT id, name FROM employees WHERE id IN (${unique.map(() => "?").join(",")})`,
    unique,
  );
  const byId = new Map(rows.map((r) => [r.id, r.name]));
  return unique.map((id) => byId.get(id) ?? id);
}

function joinNames(names: string[], total: number): string {
  const shown = names.slice(0, 5).join(", ");
  return total > 5 ? `${shown} dan ${total - 5} lainnya` : shown;
}

// Objek yang terkena aksi, dalam bahasa manusia. Dipanggil SEBELUM handler supaya data yang
// akan dihapus masih bisa dibaca namanya.
async function describeTarget(path: string, body: Body, params: Record<string, string>): Promise<string | null> {
  const parts: string[] = [];
  const id = params.id;

  // Pegawai
  const employeeIds: string[] = [];
  if (/^\/api\/admin\/pegawai\/[^/]+/.test(path) && id) employeeIds.push(id);
  for (const key of ["employee_id", "employeeId"]) if (str(body[key])) employeeIds.push(String(body[key]));
  for (const key of ["employeeIds", "employee_ids"]) {
    const v = body[key];
    if (Array.isArray(v)) employeeIds.push(...v.filter((x): x is string => typeof x === "string"));
    else if (typeof v === "string" && v) employeeIds.push(...v.split(","));
  }
  if (id && /^\/api\/admin\/ketidakhadiran\/[^/]+$/.test(path)) {
    const r = await queryOne<{ employee_id: string; start_date: string; end_date: string }>(
      "SELECT employee_id, start_date, end_date FROM leave_requests WHERE id = ?",
      [id],
    );
    if (r) {
      employeeIds.push(r.employee_id);
      parts.push(r.start_date === r.end_date ? r.start_date : `${r.start_date} s.d. ${r.end_date}`);
    }
  }
  if (id && /^\/api\/admin\/study-assignments\/[^/]+$/.test(path)) {
    const r = await queryOne<{ employee_id: string }>("SELECT employee_id FROM study_assignments WHERE id = ?", [id]);
    if (r) employeeIds.push(r.employee_id);
  }
  if (id && /^\/api\/admin\/lembur\/[^/]+$/.test(path)) {
    const r = await queryOne<{ event_date: string; purpose: string | null }>(
      "SELECT event_date, purpose FROM overtime_events WHERE id = ?",
      [id],
    );
    if (r) parts.push([r.event_date, r.purpose].filter(Boolean).join(" · "));
  }
  if (employeeIds.length > 0) {
    const unique = [...new Set(employeeIds)];
    parts.unshift(joinNames(await employeeNames(unique), unique.length));
  } else if (str(body.name)) {
    parts.unshift(String(body.name));
  }

  // Waktu / periode
  const period = str(body.period) ?? str(body.month);
  if (period) parts.push(period);
  const from = str(body.from);
  const to = str(body.to);
  if (from) parts.push(from === to || !to ? from : `${from} s.d. ${to}`);
  for (const key of ["holiday_date", "event_date", "start_date"]) {
    const v = str(body[key]);
    if (v && !parts.includes(v)) {
      const end = key === "start_date" ? str(body.end_date) : null;
      parts.push(end && end !== v ? `${v} s.d. ${end}` : v);
    }
  }
  if (str(body.email)) parts.push(String(body.email));
  if (path.startsWith("/api/admin/master/") && id && !parts.length) parts.push(`#${id}`);
  if (/^\/api\/admin\/master\/ramadhan\/[^/]+$/.test(path) && params.year) parts.push(params.year);

  const text = parts.filter(Boolean).join(" · ");
  return text ? text.slice(0, 500) : null;
}

function clientIp(req: NextRequest): string | null {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || null;
}

export async function logActivity(entry: {
  adminId: string | null;
  adminName: string | null;
  action: string;
  label: string;
  target?: string | null;
  method?: string | null;
  path?: string | null;
  statusCode?: number | null;
  success?: boolean;
  details?: unknown;
  req?: NextRequest;
}) {
  try {
    let details: string | null = null;
    if (entry.details !== undefined && entry.details !== null) {
      const json = JSON.stringify(sanitize(entry.details));
      if (json && json !== "{}") details = json.length > MAX_DETAILS ? `${json.slice(0, MAX_DETAILS)}…` : json;
    }
    await execute(
      `INSERT INTO admin_activity_logs
         (admin_id, admin_name, action, label, target, method, path, status_code, success, details, ip, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.adminId,
        entry.adminName,
        entry.action,
        entry.label.slice(0, 255),
        entry.target ?? null,
        entry.method ?? entry.req?.method ?? null,
        entry.path ?? entry.req?.nextUrl.pathname ?? null,
        entry.statusCode ?? null,
        entry.success === false ? 0 : 1,
        details,
        entry.req ? clientIp(entry.req) : null,
        entry.req?.headers.get("user-agent")?.slice(0, 255) ?? null,
      ],
    );
  } catch (err) {
    console.error("Gagal menulis log aktivitas admin:", err);
  }
}

// Pembungkus endpoint admin: export const POST = withAudit(handlePOST);
export function withAudit<C>(
  handler: (req: NextRequest, ctx: C) => Promise<Response> | Response,
): (req: NextRequest, ctx: C) => Promise<Response> {
  return async (req: NextRequest, ctx: C) => {
    const path = req.nextUrl.pathname;
    let prepared: { session: Awaited<ReturnType<typeof getSession>>; body: Body; target: string | null } | null = null;
    try {
      const session = await getSession();
      if (session && isAdminRole(session.role)) {
        const body = await readBody(req);
        const query: Body = {};
        req.nextUrl.searchParams.forEach((v, k) => (query[k] = v));
        const merged = { ...query, ...body };
        prepared = { session, body: merged, target: await describeTarget(path, merged, (ctx as Ctx | undefined)?.params ?? {}) };
      }
    } catch (err) {
      console.error("Log aktivitas: gagal menyiapkan data:", err);
    }

    let res: Response;
    try {
      res = await handler(req, ctx);
    } catch (err) {
      if (prepared?.session) {
        const rule = resolveRule(req.method, path, prepared.body);
        await logActivity({
          adminId: prepared.session.employeeId,
          adminName: prepared.session.name,
          action: rule.action,
          label: rule.label,
          target: prepared.target,
          statusCode: 500,
          success: false,
          details: { isian: prepared.body, error: err instanceof Error ? err.message : String(err) },
          req,
        });
      }
      throw err;
    }

    if (prepared?.session) {
      const rule = resolveRule(req.method, path, prepared.body);
      if (!rule.skip) {
        let error: string | undefined;
        if (!res.ok && (res.headers.get("content-type") ?? "").includes("application/json")) {
          const data = await res.clone().json().catch(() => null);
          if (data && typeof data.error === "string") error = data.error;
        }
        await logActivity({
          adminId: prepared.session.employeeId,
          adminName: prepared.session.name,
          action: rule.action,
          label: rule.label,
          target: prepared.target,
          statusCode: res.status,
          success: res.ok,
          details: error ? { isian: prepared.body, error } : { isian: prepared.body },
          req,
        });
      }
    }
    return res;
  };
}
