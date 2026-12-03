-- Log aktivitas admin aplikasi presensi (siapa melakukan apa, kapan). Diisi otomatis oleh
-- lib/audit.ts: semua endpoint admin yang mengubah data/mencetak (POST/PATCH/PUT/DELETE di
-- app/api/admin/**) dibungkus withAudit(), plus login/logout. Dilihat di menu Log Aktivitas.
-- Tanpa foreign key ke employees supaya log tetap utuh walau pegawai/admin dihapus.
CREATE TABLE IF NOT EXISTS admin_activity_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,  -- UTC (koneksi app SET time_zone '+00:00')
  admin_id CHAR(36) NULL,                                  -- NULL untuk login gagal
  admin_name VARCHAR(255) NULL,
  action VARCHAR(60) NOT NULL,                             -- kode, mis. pegawai.update, tukin.hitung, auth.login
  label VARCHAR(255) NOT NULL,                             -- teks yang dibaca admin, mis. "Ubah data pegawai"
  target VARCHAR(500) NULL,                                -- objek: nama pegawai, periode, tanggal, dst.
  method VARCHAR(10) NULL,
  path VARCHAR(255) NULL,
  status_code SMALLINT NULL,
  success TINYINT(1) NOT NULL DEFAULT 1,
  details TEXT NULL,                                       -- JSON isian yang dikirim (tanpa password/rahasia)
  ip VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  INDEX idx_aal_created (created_at),
  INDEX idx_aal_admin (admin_id, created_at),
  INDEX idx_aal_action (action, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
