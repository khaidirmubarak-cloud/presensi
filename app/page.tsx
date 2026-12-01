import { redirect } from "next/navigation";

// Halaman utama -> Beranda admin (ringkasan data).
export default function HomePage() {
  redirect("/admin");
}
