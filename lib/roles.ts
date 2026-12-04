// Peran pengguna aplikasi presensi (employees.role). Aman untuk edge (dipakai middleware).
//  - superadmin: semua hak admin + mengelola siapa yang menjadi admin/superadmin dan melihat
//    Log Aktivitas.
//  - admin: semua menu kerja (pegawai, presensi, tukin, uang makan, ketidakhadiran, master).
//  - pegawai: tidak bisa masuk aplikasi ini (hanya LKH).
export type Role = "superadmin" | "admin" | "pegawai";

export const ROLE_LABEL: Record<string, string> = {
  superadmin: "Superadmin",
  admin: "Admin",
  pegawai: "Pegawai",
};

export function isAdminRole(role: string | null | undefined): boolean {
  return role === "admin" || role === "superadmin";
}

export function isSuperadmin(role: string | null | undefined): boolean {
  return role === "superadmin";
}

// SQL: kondisi "admin atau superadmin" untuk kolom role.
export const ADMIN_ROLES_SQL = "('admin','superadmin')";
