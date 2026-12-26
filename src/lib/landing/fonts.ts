import { Geist_Mono } from "next/font/google";

// Font khusus landing (Requirement 21.4 sampai 21.7). Landing hanya memuat satu
// font tambahan, Geist Mono untuk Micro_Label. Headline dan teks isi memakai satu
// keluarga sans dari `globals.css` tanpa font serif (keputusan Owner, task 18.2).
// `next/font` mengunduh berkas saat build dan menyajikannya dari origin sendiri,
// jadi cocok dengan `font-src 'self' data:` di CSP. Variabel hanya dipasang di
// `<div>` akar `LandingPage`, sehingga tidak bocor ke halaman lain. `--font-mono`
// dan kelas `font-mono` Tailwind sengaja tidak ditimpa supaya font Hero tetap sama.
export const landingMono = Geist_Mono({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-landing-mono",
});

export const LANDING_FONT_VARIABLES = landingMono.variable;
