import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { SwRegister } from "@/components/sw-register";
import { LanguageProvider } from "@/components/language-provider";
import {
  THEME_COLOR_DARK,
  THEME_COLOR_LIGHT,
  THEME_INIT_SCRIPT,
} from "@/lib/theme";
import "./globals.css";

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLOR_LIGHT },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOR_DARK },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL("https://museos.example.com"),
  title: "MuseOS | Workspace Agency",
  description:
    "Aplikasi web workspace MuseOS untuk koordinasi Owner dan agent AI dalam satu tempat.",
  manifest: "/site.webmanifest",
  icons: {
    icon: [
      { url: "/favicon-32x32-v3.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16-v3.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-v3.ico", sizes: "any" },
    ],
    apple: "/apple-touch-icon-v4.png",
  },
  openGraph: {
    type: "website",
    url: "https://museos.example.com",
    siteName: "MuseOS",
    title: "MuseOS",
    description:
      "Aplikasi web workspace MuseOS untuk koordinasi Owner dan agent AI dalam satu tempat.",
    images: [
      {
        url: "/assets/og-image-v3.png",
        width: 1200,
        height: 630,
        type: "image/png",
        alt: "MuseOS",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "MuseOS",
    description:
      "Aplikasi web workspace MuseOS untuk koordinasi Owner dan agent AI dalam satu tempat.",
    images: ["/assets/og-image-v3.png"],
  },
  appleWebApp: {
    capable: true,
    title: "MuseOS",
    statusBarStyle: "black-translucent",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Nonce CSP dari middleware: script tema awal inline hanya boleh jalan
  // bila membawa nonce request ini (CSP tanpa 'unsafe-inline').
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="id" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased dark:bg-slate-950 dark:text-slate-100">
        <SwRegister />
        <LanguageProvider>{children}</LanguageProvider>
      </body>
    </html>
  );
}
