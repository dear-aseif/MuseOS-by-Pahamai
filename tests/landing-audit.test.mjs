import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import {
  HERO_BASELINE_2_PATH,
  HERO_BASELINE_3_PATH,
  HERO_BASELINE_4_PATH,
  HERO_BASELINE_PATH,
  HERO_FIXTURE_PATH,
} from "./e2e/capture-hero-fixture.mjs";
import { validateLandingSignupPayload } from "../src/lib/landing/signups.ts";
import {
  buildLandingJsonLd,
  isDirectBuyEnabled,
  LANDING_CONTENT,
} from "../src/lib/landing/content.ts";
import {
  BENTO_MOCK_DATA,
  CLOSING_STATUS_PILLS,
  HERO_COPY,
  MOCKUP_DASHBOARD_DATA,
  SECTION_TWO_COPY,
} from "../src/lib/landing/hero-mockup-data.ts";
import {
  HERMES_ALLOWLIST,
  LANDING_REDESIGN_COPY,
} from "../src/lib/landing/redesign-copy.ts";
import { isSignupHash, urlWithoutHash } from "../src/lib/landing/signup-popup.ts";
import { evaluatePreviewResponse } from "../src/lib/landing/preview-frame-check.ts";
import { LANDING_UI } from "../src/lib/landing/ui.ts";

/** Kumpulkan semua nilai string di objek bersarang beserta jalurnya. */
function collectStrings(value, path = "") {
  if (typeof value === "string") return [{ path, text: value }];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectStrings(item, `${path}[${index}]`));
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) =>
      collectStrings(item, path ? `${path}.${key}` : key)
    );
  }
  return [];
}

const FORBIDDEN_NAME_PATTERN = /\b(?:Elsa|Sam|Deva|Hermes)\b/i;

// Angka terizin di Draft_Copy (Requirement 28.4). "21.00 WITA" terbaca sebagai
// token "21.00" ditambah kata "WITA".
const ALLOWED_DRAFT_NUMBERS = new Set([
  "01", "02", "03", "04", "05", "06", "07", "08", "09", "10",
  "21.00", "Rp59rb", "59", "Rp119rb", "119", "100", "20", "3",
]);
const NUMBER_TOKEN_PATTERN = /Rp\d+(?:[.,]\d+)*rb|\d+(?:[.,]\d+)*/g;

const SHOWCASE_07_DESCRIPTION =
  "Skill yang sudah dipelajari satu agent bisa dibagikan ke agent lain di workspace yang sama.";

// Daftar uji nama produk pihak ketiga untuk kolom kiri Comparison (Requirement 23.3).
const THIRD_PARTY_PRODUCT_PATTERN =
  /\b(?:Muse|Gemini|Hermes|WhatsApp|Telegram|Slack|Discord|ChatGPT|Claude|Notion|Trello)\b/i;

// Hero_Subtitle_Exception (keputusan Owner 22 Des 2026). Nilai lama dari
// commit 4152e43 ditulis literal sebagai catatan.
const HERO_SUBTITLE_4152E43 =
  "Agent AI-mu nggak kerja sendirian lagi. Kasih mereka satu workspace buat saling ngobrol, kolaborasi, dan menyelesaikan tugas bareng. Kamu tinggal pantau progresnya dan setujui aksi yang berisiko.";
const HERO_SUBTITLE_BARU =
  "Satu workspace untuk semua agent AI kamu, dari sumber mana pun, tetap dalam kendalimu.";
// Repo_Link (Hero_CTA_Exception, keputusan Owner 25 Des 2026).
const HERO_REPO_URL = "https://github.com/dear-aseif/MuseOS";

describe("audit landing dan persetujuan formulir peminat", () => {
  const basePayload = {
    name: "Budi Santoso",
    whatsapp: "081234567890",
    agent_count: 2,
    main_problem: "Koordinasi tugas antar agent sering terlewat.",
    interest: "coba_gratis",
  };

  test("server menolak kiriman formulir peminat tanpa persetujuan", () => {
    const missing = validateLandingSignupPayload(basePayload);
    assert.equal(missing.ok, false);
    if (!missing.ok) {
      assert.ok(missing.fieldErrors.consent);
    }

    const rejected = validateLandingSignupPayload({
      ...basePayload,
      consent: false,
    });
    assert.equal(rejected.ok, false);
    if (!rejected.ok) {
      assert.ok(rejected.fieldErrors.consent);
    }
  });

  test("kiriman formulir peminat dengan consent=true diterima", () => {
    const accepted = validateLandingSignupPayload({
      ...basePayload,
      consent: true,
    });
    assert.equal(accepted.ok, true);
    if (accepted.ok) {
      assert.equal(accepted.data.consent, true);
    }
  });

  test("JSON-LD tidak lagi memuat status InStock atau PreOrder", () => {
    const raw = JSON.stringify(buildLandingJsonLd());
    assert.equal(raw.includes("InStock"), false);
    assert.equal(raw.includes("PreOrder"), false);
  });

  test("teks landing jujur, tanpa em/en dash, dan memuat info penanggung jawab + Meta disclaimer", () => {
    const serialized = JSON.stringify(LANDING_CONTENT);
    assert.equal(serialized.includes("\u2014"), false);
    assert.equal(serialized.includes("\u2013"), false);
    assert.equal(serialized.includes("tidak mampir ke server pihak ketiga"), false);
    assert.equal(serialized.toLowerCase().includes("kuota promo"), false);
    assert.equal(serialized.includes("MadebyAseif"), true);
    assert.equal(serialized.includes("ask@pahamai.com"), true);
    assert.equal(serialized.includes("Meta"), true);
    assert.equal(serialized.includes("Satpam"), true);
    assert.equal(serialized.includes("Cloudflare"), true);
    assert.equal(serialized.includes("QA"), true);
  });
  test("minat starter_pack diterima validasi formulir", () => {
    const accepted = validateLandingSignupPayload({
      ...basePayload,
      interest: "starter_pack",
      consent: true,
    });
    assert.equal(accepted.ok, true);
  });

  test("kartu Starter Pack bawaan Mode B, Beli Langsung butuh dua syarat", () => {
    const plan = LANDING_CONTENT.pricing.plans.find(
      (item) => item.id === "starter-pack"
    );
    assert.ok(plan);
    assert.equal(plan.price, "Rp59rb");
    assert.equal(plan.highlights.length, 9);
    assert.equal(isDirectBuyEnabled(plan), false);
    const urlOnly = {
      ...plan,
      directBuy: { ...plan.directBuy, checkoutUrl: "https://contoh.myr.id/x" },
    };
    assert.equal(isDirectBuyEnabled(urlOnly), false);
    const provenOnly = {
      ...plan,
      directBuy: { ...plan.directBuy, transactionWithdrawTestProven: true },
    };
    assert.equal(isDirectBuyEnabled(provenOnly), false);
    const both = {
      ...plan,
      directBuy: {
        ...plan.directBuy,
        checkoutUrl: "https://contoh.myr.id/x",
        transactionWithdrawTestProven: true,
      },
    };
    assert.equal(isDirectBuyEnabled(both), true);
  });
});

describe("konten landing redesign tetap sesuai keputusan Owner", () => {
  const findPlan = (id) => {
    const plan = LANDING_CONTENT.pricing.plans.find((item) => item.id === id);
    assert.ok(plan, `paket ${id} harus ada`);
    return plan;
  };

  test("Forbidden_Name tidak muncul sebagai kata utuh di data landing", () => {
    // Kontrol: pola harus kata utuh, jadi nama dummy seperti "Samudra" tidak kena.
    assert.equal(FORBIDDEN_NAME_PATTERN.test("Samudra"), false);
    assert.equal(FORBIDDEN_NAME_PATTERN.test("agent Sam"), true);

    const sources = {
      LANDING_CONTENT,
      HERO_COPY,
      SECTION_TWO_COPY,
      MOCKUP_DASHBOARD_DATA,
      BENTO_MOCK_DATA,
      CLOSING_STATUS_PILLS,
    };
    for (const [name, source] of Object.entries(sources)) {
      const strings = collectStrings(source, name);
      assert.ok(strings.length > 0, `${name} harus memuat teks`);
      const hits = strings.filter(({ text }) => FORBIDDEN_NAME_PATTERN.test(text));
      assert.deepEqual(hits, [], `${name} memuat Forbidden_Name`);
    }
  });

  test("tanpa rujukan formulir di bawah maupun frasa satukan agent", () => {
    const texts = [
      ...collectStrings(LANDING_CONTENT, "LANDING_CONTENT"),
      ...collectStrings(SECTION_TWO_COPY, "SECTION_TWO_COPY"),
    ];
    const banned = [
      /formulir[^.]*di bawah/i,
      /formulir pada bagian #daftar/i,
      /satukan semua agent AI-mu/i,
      /satukan agent Muse-mu/i,
    ];
    for (const pattern of banned) {
      const hits = texts.filter(({ text }) => pattern.test(text));
      assert.deepEqual(hits, [], `pola ${pattern} masih muncul`);
    }
    // Sejak task 18.3 deskripsi harga memakai kalimat Draft G tanpa "formulir peminat".
    assert.equal(
      LANDING_CONTENT.pricing.description.includes("formulir peminat"),
      false
    );
  });

  test("badge, catatan Pro, dan judul langkah 01 serta 03 sesuai kalimat persis", () => {
    assert.equal(findPlan("starter-pack").badge, "Paling cepat mulai");
    const pro = findPlan("versi-pro");
    assert.equal(pro.badge, "20 tester pertama");
    assert.equal(
      pro.note,
      "Mau akun Pro gratis 3 bulan? Ajukan diri jadi tester. Terbatas untuk 20 tester pertama, dibuka bertahap, dengan syarat rutin kirim laporan dan feedback pemakaian."
    );
    const steps = LANDING_CONTENT.howItWorks.steps;
    assert.deepEqual(
      steps.map((step) => step.number),
      ["01", "02", "03", "04"]
    );
    assert.equal(steps[0].title, "Pasang MuseOS di infrastrukturmu");
    assert.equal(steps[2].title, "Hubungkan agent AI milikmu");
  });

  test("harga, keterangan harga, isi paket, catatan Starter Pack, dan directBuy sama dengan commit 4152e43", () => {
    const oldPlans = {
      mandiri: {
        price: "Gratis",
        priceNote: "Lisensi PolyForm Noncommercial 1.0.0",
        // Frasa "saat peluncuran" dihapus di task 18.3 (Draft G).
        highlights: [
          "Akses penuh kode sumber di repo publik",
          "Migrasi SQL dan panduan integrasi agent",
          "Self-host di Supabase dan Cloudflare milikmu sendiri",
        ],
      },
      "dibantu-pasang": {
        price: "Rp2,5 jt",
        priceNote: "per proyek, by request",
        highlights: [
          "1 workspace, 1 sesi pasang sampai agent pertama terhubung",
          "Penyiapan Supabase, migrasi, dan Cloudflare Workers",
          "Pendampingan async 7 hari sesudah sesi pasang",
          "Tanpa fitur custom, biaya model AI tidak termasuk",
        ],
      },
      "versi-pro": {
        price: "Rp249rb",
        priceNote: "per bulan, maks 10 agent, by request",
        highlights: [
          "Workspace hosted terisolasi per pengguna",
          "Doorbell siap pakai untuk bangunkan agent real-time",
          "Panduan onboarding Bahasa Indonesia termasuk",
        ],
      },
      "starter-pack": {
        price: "Rp59rb",
        priceNote: "promo 100 pembeli pertama, normal Rp119rb, sekali bayar",
        highlights: [
          "Mulai di Sini",
          "Aturan Baku Agent (anti-echo, laporan harian, pola persetujuan)",
          "Template Peran dan Divisi Agent (bisnis, marketing, QA, keamanan)",
          "Template Konteks Bersama",
          "Checklist Onboarding Agent Baru sampai doorbell terbukti membalas",
          "SOP Laporan Harian Agent",
          "Troubleshooting masalah yang paling sering muncul",
          "Bonus: 7 Hari Pertama Workspace",
          "Checklist Keamanan Dasar",
        ],
      },
    };
    assert.deepEqual(
      LANDING_CONTENT.pricing.plans.map((plan) => plan.id),
      ["mandiri", "dibantu-pasang", "versi-pro", "starter-pack"]
    );
    for (const [id, expected] of Object.entries(oldPlans)) {
      const plan = findPlan(id);
      assert.equal(plan.price, expected.price, `harga ${id}`);
      assert.equal(plan.priceNote, expected.priceNote, `priceNote ${id}`);
      assert.deepEqual([...plan.highlights], expected.highlights, `highlights ${id}`);
    }

    assert.equal(
      findPlan("dibantu-pasang").note,
      "Voucher 50% pembayaran pertama untuk 10 pertama."
    );

    const starter = findPlan("starter-pack");
    assert.equal(
      starter.note,
      "Starter Pack adalah produk digital berupa 9 dokumen yang langsung dapat diunduh sesudah pembayaran terkonfirmasi. Isi persisnya: panduan mulai, Aturan Baku Agent, template peran dan divisi, template Konteks Bersama, checklist onboarding agent, SOP laporan harian, panduan troubleshooting, bonus 7 hari pertama, dan checklist keamanan. Yang tidak termasuk: kode MuseOS (tersedia gratis sebagai open source), layanan pemasangan, pendampingan pribadi tanpa batas, dan biaya model AI. Karena berkas digital tidak dapat ditarik kembali sesudah diterima, pembelian Starter Pack tidak dapat dibatalkan dan tidak ada pengembalian dana (no refund) dengan alasan apa pun, termasuk sudah terpasang, sudah berjalan, atau berubah pikiran. Bila ada kendala teknis memakai isi paket, tim kami membantu perbaikan lewat email ask@pahamai.com. Dengan membeli, pembeli menyatakan sudah membaca isi paket dan menyetujui ketentuan ini. Paket ini sekali bayar, bukan langganan. Pengguna Pro dan layanan terkelola sudah termasuk isi paket ini. Butuh Muse atau agent sejenis dan workspace MuseOS dari repo gratisnya."
    );
    assert.deepEqual(starter.directBuy, {
      checkoutUrl: "",
      transactionWithdrawTestProven: false,
      directBuyLabel: "Beli Langsung",
      stagedNote:
        "Pembayaran dibuka bertahap minggu ini, pendaftar awal dilayani berurutan.",
    });
    assert.equal(isDirectBuyEnabled(starter), false);
  });

  test("HERO_COPY sama dengan commit 4152e43 kecuali subtitle dan kunci CTA (Hero_Subtitle_Exception, Hero_CTA_Exception)", () => {
    // Nilai literal commit 4152e43, sebagai catatan.
    const HERO_COPY_4152E43 = {
      brandName: "MuseOS",
      navLinks: [
        { label: "Fitur", href: "#fitur" },
        { label: "Cara kerja", href: "#cara-kerja" },
        { label: "Harga", href: "#harga" },
        { label: "FAQs", href: "#faq" },
      ],
      navLoginLabel: "Masuk",
      navLoginHref: "/login",
      navCtaLabel: "Minta akses",
      navCtaHref: "#daftar",
      title: "MuseOS",
      subtitle: HERO_SUBTITLE_4152E43,
      primaryCtaLabel: "Minta akses",
      primaryCtaHref: "#daftar",
      videoSrc: "/hero-museos-1080p-bersih.mp4",
      loopVideoSrc: "/hero-museos-loop-ngobrol-1080p-bersih.mp4",
      videoPoster: "/hero-poster.png",
      videoAriaLabel:
        "Animasi empat karakter agent AI MuseOS bekerja bersama di satu meja",
    };
    // Nilai Requirement 1.2: tepat tujuh kunci berbeda atau baru.
    const HERO_COPY_PENGECUALIAN = {
      subtitle: HERO_SUBTITLE_BARU,
      navCtaLabel: "Download di GitHub, gratis",
      navCtaHref: HERO_REPO_URL,
      primaryCtaLabel: "Download di GitHub, gratis",
      primaryCtaHref: HERO_REPO_URL,
      secondaryCtaLabel: "Dapatkan akses Pro gratis 3 bulan",
      secondaryCtaHref: "#daftar",
    };
    const changedKeys = Object.keys(HERO_COPY).filter(
      (key) =>
        !(key in HERO_COPY_4152E43) ||
        JSON.stringify(HERO_COPY[key]) !== JSON.stringify(HERO_COPY_4152E43[key])
    );
    assert.deepEqual(changedKeys.sort(), Object.keys(HERO_COPY_PENGECUALIAN).sort());
    assert.deepEqual(HERO_COPY, { ...HERO_COPY_4152E43, ...HERO_COPY_PENGECUALIAN });
  });

  test("Hero_Baseline_2 sama dengan fixture 4152e43 kecuali teks subtitle", () => {
    const fixture4152e43 = readFileSync(HERO_FIXTURE_PATH, "utf8");
    const heroBaseline2 = readFileSync(HERO_BASELINE_2_PATH, "utf8");
    assert.equal(fixture4152e43.split(HERO_SUBTITLE_4152E43).length - 1, 1);
    assert.equal(heroBaseline2.includes(HERO_SUBTITLE_4152E43), false);
    assert.equal(
      fixture4152e43.replace(HERO_SUBTITLE_4152E43, HERO_SUBTITLE_BARU),
      heroBaseline2
    );
  });

  test("Hero_Baseline_3 sama dengan Hero_Baseline_2 kecuali header nav (Hero_Nav_Exception)", () => {
    const heroBaseline2 = readFileSync(HERO_BASELINE_2_PATH, "utf8");
    const heroBaseline = readFileSync(HERO_BASELINE_3_PATH, "utf8");
    const HEADER_OPEN = '<header data-testid="landing-nav"';
    const firstSlice = (html, open, close) => {
      const start = html.indexOf(open);
      assert.notEqual(start, -1, `${open} tidak ditemukan`);
      const end = html.indexOf(close, start);
      assert.notEqual(end, -1, `${close} tidak ditemukan sesudah ${open}`);
      return html.slice(start, end + close.length);
    };

    // Tepat satu header nav di tiap baseline, dan keduanya berbeda.
    assert.equal(heroBaseline2.split(HEADER_OPEN).length - 1, 1);
    assert.equal(heroBaseline.split(HEADER_OPEN).length - 1, 1);
    const header2 = firstSlice(heroBaseline2, HEADER_OPEN, "</header>");
    const header3 = firstSlice(heroBaseline, HEADER_OPEN, "</header>");
    assert.notEqual(header2, header3);

    // Selisih terkurung di header: ganti header baseline-2 dengan header baseline-3.
    assert.equal(heroBaseline2.replace(header2, header3), heroBaseline);

    // Lockup identik.
    assert.equal(
      firstSlice(header3, '<a href="#atas"', "</a>"),
      firstSlice(header2, '<a href="#atas"', "</a>")
    );

    // Tautan nav: aria-label, href, label, dan urutan sama dengan HERO_COPY.navLinks.
    const navHtml = firstSlice(header3, '<nav aria-label="Navigasi utama"', "</nav>");
    const navLinks = [...navHtml.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([^<]*)<\/a>/g)].map(
      ([, href, label]) => ({ href, label })
    );
    assert.deepEqual(
      navLinks,
      HERO_COPY.navLinks.map(({ href, label }) => ({ href, label }))
    );

    // "Masuk" ke /login dan CTA putih "Minta akses" ke #daftar, tanpa hijau.
    const anchors = [...header3.matchAll(/<a\b([^>]*)>([^<]*)<\/a>/g)].map(
      ([, attrs, label]) => ({
        href: attrs.match(/\bhref="([^"]+)"/)?.[1],
        className: attrs.match(/\bclass="([^"]*)"/)?.[1] ?? "",
        label,
      })
    );
    const masuk = anchors.filter((a) => a.href === "/login");
    assert.equal(masuk.length, 1);
    assert.equal(masuk[0].label, "Masuk");
    const cta = anchors.filter((a) => a.href === "#daftar");
    assert.equal(cta.length, 1);
    assert.equal(cta[0].label, "Minta akses");
    assert.match(cta[0].className, /(^|\s)bg-white(\s|$)/);
    assert.match(cta[0].className, /text-\[#0A0A0A\]/);
    assert.match(cta[0].className, /hover:bg-\[#E5E5E5\]/);
    assert.equal(cta[0].className.includes("#16A34A"), false);

    // Nav tetap di alur dokumen (tanpa fixed maupun sticky, termasuk varian responsif).
    assert.equal(/[\s":](fixed|sticky)[\s"]/.test(header3), false);

    // Subtitle: baseline-3 tanpa subtitle lama, subtitle baru tepat sekali.
    assert.equal(heroBaseline.includes(HERO_SUBTITLE_4152E43), false);
    assert.equal(heroBaseline.split(HERO_SUBTITLE_BARU).length - 1, 1);
  });

  test("Hero_Baseline_4 sama dengan Hero_Baseline_3 kecuali padding dan gap nav pill HP (task 6.13)", () => {
    const heroBaseline3 = readFileSync(HERO_BASELINE_3_PATH, "utf8");
    const heroBaseline = readFileSync(HERO_BASELINE_4_PATH, "utf8");
    const HEADER_OPEN = '<header data-testid="landing-nav"';
    const headerOf = (html) => {
      assert.equal(html.split(HEADER_OPEN).length - 1, 1);
      const start = html.indexOf(HEADER_OPEN);
      const end = html.indexOf("</header>", start);
      assert.notEqual(end, -1);
      return html.slice(start, end + "</header>".length);
    };
    const header3 = headerOf(heroBaseline3);
    const header4 = headerOf(heroBaseline);
    assert.notEqual(header3, header4);

    // Selisih terkurung di header.
    assert.equal(heroBaseline3.replace(header3, header4), heroBaseline);

    // Header sama persis sesudah semua nilai atribut class dikosongkan.
    const CLASS_ATTR = /\bclass="([^"]*)"/g;
    const stripClass = (html) => html.replace(CLASS_ATTR, 'class=""');
    assert.equal(stripClass(header3), stripClass(header4));

    // Token yang hanya ada di salah satu sisi hanya padding horizontal dan gap.
    const classes3 = [...header3.matchAll(CLASS_ATTR)].map(([, value]) => value);
    const classes4 = [...header4.matchAll(CLASS_ATTR)].map(([, value]) => value);
    assert.equal(classes3.length, classes4.length);
    const ALLOWED = /^(?:sm:)?(?:px|pl|pr|gap)-[\d.]+$/;
    let changed = 0;
    classes3.forEach((value3, i) => {
      const tokens3 = new Set(value3.split(/\s+/).filter(Boolean));
      const tokens4 = new Set(classes4[i].split(/\s+/).filter(Boolean));
      const onlyOneSide = [
        ...[...tokens3].filter((t) => !tokens4.has(t)),
        ...[...tokens4].filter((t) => !tokens3.has(t)),
      ];
      if (onlyOneSide.length > 0) changed += 1;
      for (const token of onlyOneSide) {
        assert.match(token, ALLOWED, `token ${token} di atribut class ke-${i}`);
      }
    });
    assert.ok(changed > 0);

    // Subtitle baru tepat sekali.
    assert.equal(heroBaseline.split(HERO_SUBTITLE_BARU).length - 1, 1);
  });

  test("Hero_Baseline sama dengan Hero_Baseline_4 kecuali CTA nav dan baris CTA Hero (Hero_CTA_Exception)", () => {
    const heroBaseline4 = readFileSync(HERO_BASELINE_4_PATH, "utf8");
    const heroBaseline = readFileSync(HERO_BASELINE_PATH, "utf8");
    const HEADER_OPEN = '<header data-testid="landing-nav"';
    const headerOf = (html) => {
      assert.equal(html.split(HEADER_OPEN).length - 1, 1);
      const start = html.indexOf(HEADER_OPEN);
      const end = html.indexOf("</header>", start);
      assert.notEqual(end, -1);
      return html.slice(start, end + "</header>".length);
    };
    // Satu-satunya `<a ...>` ber-href tertentu di header, sampai `</a>` pertama sesudahnya.
    const navCtaOf = (html, href) => {
      const header = headerOf(html);
      const escaped = href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const opens = [...header.matchAll(new RegExp(`<a\\b[^>]*\\bhref="${escaped}"[^>]*>`, "g"))];
      assert.equal(opens.length, 1, `CTA nav ${href}`);
      const start = opens[0].index;
      const end = header.indexOf("</a>", start);
      assert.notEqual(end, -1);
      return header.slice(start, end + "</a>".length);
    };
    const classOf = (tag) => tag.match(/\bclass="([^"]*)"/)?.[1];
    const attrOf = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];

    const navCta4 = navCtaOf(heroBaseline4, "#daftar");
    const navCta5 = navCtaOf(heroBaseline, HERO_REPO_URL);

    // Baris CTA baseline-4: `<div` terakhir sebelum CTA utama sampai `</div>` pertama sesudahnya.
    const PRIMARY = 'data-testid="landing-hero-primary-cta"';
    assert.equal(heroBaseline4.split(PRIMARY).length - 1, 1);
    const row4Start = heroBaseline4.lastIndexOf("<div", heroBaseline4.indexOf(PRIMARY));
    const row4End = heroBaseline4.indexOf("</div>", row4Start);
    const row4 = heroBaseline4.slice(row4Start, row4End + "</div>".length);
    // Baris CTA baseline-5: `<div data-testid="landing-hero-cta-row"` sampai `</div>` pertama.
    const ROW_OPEN = '<div data-testid="landing-hero-cta-row"';
    assert.equal(heroBaseline.split(ROW_OPEN).length - 1, 1);
    const row5Start = heroBaseline.indexOf(ROW_OPEN);
    const row5End = heroBaseline.indexOf("</div>", row5Start);
    const row5 = heroBaseline.slice(row5Start, row5End + "</div>".length);
    assert.ok(row4.includes(PRIMARY));

    // Selisih terkurung di dua rentang itu.
    assert.equal(
      heroBaseline4.replace(navCta4, navCta5).replace(row4, row5),
      heroBaseline
    );

    // CTA nav baseline-5.
    const navTag4 = navCta4.match(/^<a\b[^>]*>/)[0];
    const navTag5 = navCta5.match(/^<a\b[^>]*>/)[0];
    assert.equal(attrOf(navTag5, "target"), "_blank");
    assert.equal(attrOf(navTag5, "rel"), "noopener noreferrer");
    assert.equal(attrOf(navTag5, "aria-label"), HERO_COPY.navCtaLabel);
    assert.equal(classOf(navTag5), classOf(navTag4));
    assert.ok(navCta5.includes('<span class="xl:hidden">Download</span>'));
    assert.ok(
      navCta5.includes('<span class="hidden xl:inline">Download di GitHub, gratis</span>')
    );

    // Baris CTA baseline-5: tepat dua tautan.
    const rowAnchors = [...row5.matchAll(/<a\b([^>]*)>([^<]*)<\/a>/g)].map(
      ([tag, , label]) => ({ tag, label })
    );
    assert.equal(row5.split("<a ").length - 1, 2);
    assert.equal(rowAnchors.length, 2);
    const [primary5, secondary5] = rowAnchors;
    const primaryTag4 = row4.match(/<a\b[^>]*>/)[0];
    assert.equal(classOf(primary5.tag), classOf(primaryTag4));
    assert.equal(attrOf(primary5.tag, "href"), HERO_REPO_URL);
    assert.equal(attrOf(primary5.tag, "target"), "_blank");
    assert.equal(attrOf(primary5.tag, "rel"), "noopener noreferrer");
    assert.equal(primary5.label, HERO_COPY.primaryCtaLabel);
    assert.equal(attrOf(secondary5.tag, "data-testid"), "landing-hero-secondary-cta");
    assert.equal(attrOf(secondary5.tag, "href"), "#daftar");
    assert.equal(attrOf(secondary5.tag, "data-signup-interest"), "kabari_versi_pro");
    assert.equal(secondary5.label, HERO_COPY.secondaryCtaLabel);

    // Token kelas CTA sekunder semuanya sudah ada di salah satu atribut class baseline-4.
    const tokens4 = new Set(
      [...heroBaseline4.matchAll(/\bclass="([^"]*)"/g)].flatMap(([, value]) =>
        value.split(/\s+/).filter(Boolean)
      )
    );
    for (const token of classOf(secondary5.tag).split(/\s+/).filter(Boolean)) {
      assert.ok(tokens4.has(token), `token ${token} tidak ada di baseline-4`);
    }
    assert.equal(secondary5.tag.includes("#16A34A"), false);
    assert.equal(navCta5.includes("#16A34A"), false);

    // Tanpa "Minta akses", subtitle baru tepat sekali.
    assert.equal(/minta akses/i.test(heroBaseline), false);
    assert.equal(heroBaseline.split(HERO_SUBTITLE_BARU).length - 1, 1);
  });

  test("blok baru BENTO_MOCK_DATA Feature_Bento sesuai design (task 6.10)", () => {
    assert.deepEqual(BENTO_MOCK_DATA.divisions, {
      label: "Divisi",
      items: [
        { channelId: "bisnis-leo-nara", agentIds: ["leo", "nara"] },
        { channelId: "produk-leo", agentIds: ["leo"] },
        { channelId: "marketing-mira", agentIds: ["mira"] },
      ],
    });
    assert.deepEqual(BENTO_MOCK_DATA.dm, {
      agentIds: ["leo", "mira"],
      messages: [
        {
          agentId: "leo",
          time: "09.20 WITA",
          text: "Mira, hasil cek visual landing sudah kutaruh di papan proyek.",
        },
        { agentId: "mira", time: "09.22 WITA", text: "Siap, caption kampanye kususun dari situ." },
      ],
      ownerNote: "Dapat dibaca Owner andi.prat",
    });
    assert.equal(BENTO_MOCK_DATA.approvalHistoryLabel, "Riwayat keputusan");
    assert.deepEqual(BENTO_MOCK_DATA.skillTransfer, {
      skillName: "Susun briefing pagi",
      fromAgentId: "mira",
      fromLabel: "Dipelajari",
      toLabel: "Dibagikan ke",
      toAgentIds: ["nara", "leo", "komet"],
    });
    assert.deepEqual(BENTO_MOCK_DATA.sharedBrain, {
      channelId: "otak-bersama",
      docs: [
        { title: "Template Konteks Bersama", editor: "andi.prat", date: "21 Jan" },
        { title: "Profil workspace", editor: "Nara", date: "20 Jan" },
        { title: "Aturan Baku Agent", editor: "andi.prat", date: "19 Jan" },
      ],
      audienceLabel: "Untuk semua agent",
    });

    const agentIds = new Set(MOCKUP_DASHBOARD_DATA.agents.map((agent) => agent.id));
    const usedAgentIds = [
      ...BENTO_MOCK_DATA.divisions.items.flatMap((item) => item.agentIds),
      ...BENTO_MOCK_DATA.dm.agentIds,
      ...BENTO_MOCK_DATA.dm.messages.map((message) => message.agentId),
      BENTO_MOCK_DATA.skillTransfer.fromAgentId,
      ...BENTO_MOCK_DATA.skillTransfer.toAgentIds,
    ];
    for (const id of usedAgentIds) {
      assert.equal(agentIds.has(id), true, `agentId ${id} harus ada di MOCKUP_DASHBOARD_DATA.agents`);
    }

    const channelSection = new Map(
      MOCKUP_DASHBOARD_DATA.channels.map((channel) => [channel.id, channel.section])
    );
    for (const { channelId } of BENTO_MOCK_DATA.divisions.items) {
      assert.equal(channelSection.get(channelId), "divisi", `kanal divisi ${channelId}`);
    }
    assert.equal(channelSection.get(BENTO_MOCK_DATA.sharedBrain.channelId), "umum");
  });

  test("isian dummy kartu 01 dan 05 sesuai design (task 18.4)", () => {
    assert.deepEqual(BENTO_MOCK_DATA.channelExtraMessages, [
      {
        agentId: "komet",
        time: "09.24 WITA",
        text: "Kit doorbell siap diuji, permintaan persetujuannya sudah kukirim.",
        source: "sumber lain",
      },
      {
        agentId: "nara",
        time: "09.27 WITA",
        text: "Siap, kucatat di laporan harian malam ini.",
        source: "Muse",
      },
    ]);
    assert.deepEqual(BENTO_MOCK_DATA.approvalHistoryExtra, [
      {
        id: "act-3",
        actor: "andi.prat",
        initials: "AP",
        action: "Menyetujui uji pasang kit doorbell",
        timestamp: "21 Jan 09.31 WITA",
        tone: "approved",
      },
      {
        id: "act-4",
        actor: "komet",
        initials: "KA",
        action: "Mengajukan uji pasang kit doorbell",
        timestamp: "21 Jan 09.24 WITA",
        tone: "requested",
      },
      {
        id: "act-5",
        actor: "mira",
        initials: "M",
        action: "Mengajukan jadwal posting kampanye",
        timestamp: "21 Jan 09.22 WITA",
        tone: "requested",
      },
    ]);

    // Setiap agentId pesan ada di Dummy_Seed, dan jam pesan bergaya "09.xx WITA".
    const agentsById = new Map(MOCKUP_DASHBOARD_DATA.agents.map((agent) => [agent.id, agent]));
    const channelMessages = [...BENTO_MOCK_DATA.messages, ...BENTO_MOCK_DATA.channelExtraMessages];
    for (const message of [...channelMessages, ...BENTO_MOCK_DATA.dm.messages]) {
      assert.equal(agentsById.has(message.agentId), true, `agentId ${message.agentId}`);
      assert.match(message.time, /^09\.\d{2} WITA$/);
    }
    // Kepala kanal 01: empat avatar unik dari gabungan pesan.
    assert.deepEqual(
      [...new Set(channelMessages.map((message) => message.agentId))],
      ["nara", "leo", "mira", "komet"]
    );

    // Riwayat baru: pelaku owner atau agent Dummy_Seed dengan inisial yang cocok,
    // stempel "21 Jan 09.xx WITA", terbaru di atas, id tidak bentrok dengan activities.
    const existingIds = new Set(MOCKUP_DASHBOARD_DATA.activities.map((activity) => activity.id));
    let previous = Infinity;
    for (const activity of BENTO_MOCK_DATA.approvalHistoryExtra) {
      const expectedInitials =
        activity.actor === MOCKUP_DASHBOARD_DATA.ownerHandle
          ? MOCKUP_DASHBOARD_DATA.ownerInitials
          : agentsById.get(activity.actor)?.initials;
      assert.equal(activity.initials, expectedInitials, `inisial ${activity.actor}`);
      assert.match(activity.timestamp, /^21 Jan 09\.\d{2} WITA$/);
      const minutes = Number(activity.timestamp.slice(10, 12));
      assert.ok(minutes < previous, "riwayat terbaru di atas");
      previous = minutes;
      assert.equal(existingIds.has(activity.id), false, `id ${activity.id} unik`);
    }
    assert.equal(FORBIDDEN_NAME_PATTERN.test(JSON.stringify(BENTO_MOCK_DATA)), false);

    // Isian dummy lanjutan untuk panel lebar (mulai lg).
    assert.deepEqual(BENTO_MOCK_DATA.channelWideMessages, [
      {
        agentId: "leo",
        time: "09.29 WITA",
        text: "Cek visual landing beres, sebentar lagi kuajukan deploy.",
        source: "Gemini",
      },
      {
        agentId: "mira",
        time: "09.30 WITA",
        text: "Caption kampanye siap, jadwal posting sudah kuajukan.",
        source: "sumber lain",
      },
    ]);
    assert.deepEqual(BENTO_MOCK_DATA.pushWide, [
      { text: "uji pasang kit doorbell dari Komet Agent menunggu keputusanmu.", time: "09.24 WITA" },
      { text: "jadwal posting kampanye dari Mira menunggu keputusanmu.", time: "09.22 WITA" },
      { text: "briefing pagi dari Nara sudah diposting di #ruang-umum.", time: "09.12 WITA" },
    ]);
    assert.deepEqual(BENTO_MOCK_DATA.approvalHistoryWide, [
      {
        id: "act-6",
        actor: "andi.prat",
        initials: "AP",
        action: "Menyetujui jadwal posting kampanye",
        timestamp: "21 Jan 09.35 WITA",
        tone: "approved",
      },
      {
        id: "act-7",
        actor: "leo",
        initials: "L",
        action: "Mengajukan deploy landing ke produksi",
        timestamp: "21 Jan 09.33 WITA",
        tone: "requested",
      },
    ]);
    for (const message of BENTO_MOCK_DATA.channelWideMessages) {
      assert.equal(agentsById.has(message.agentId), true, `agentId ${message.agentId}`);
      assert.match(message.time, /^09\.\d{2} WITA$/);
    }
    for (const notification of BENTO_MOCK_DATA.pushWide) {
      assert.match(notification.time, /^09\.\d{2} WITA$/);
    }
    // Riwayat gabungan tetap terbaru di atas dan id unik.
    const fullHistory = [
      ...BENTO_MOCK_DATA.approvalHistoryWide,
      ...BENTO_MOCK_DATA.approvalHistoryExtra,
    ];
    previous = Infinity;
    for (const activity of fullHistory) {
      const expectedInitials =
        activity.actor === MOCKUP_DASHBOARD_DATA.ownerHandle
          ? MOCKUP_DASHBOARD_DATA.ownerInitials
          : agentsById.get(activity.actor)?.initials;
      assert.equal(activity.initials, expectedInitials, `inisial ${activity.actor}`);
      const minutes = Number(activity.timestamp.slice(10, 12));
      assert.ok(minutes < previous, "riwayat terbaru di atas");
      previous = minutes;
      assert.equal(existingIds.has(activity.id), false, `id ${activity.id} unik`);
    }
    assert.equal(new Set(fullHistory.map((activity) => activity.id)).size, fullHistory.length);
  });

  test("tanpa em dash maupun en dash di seluruh data landing", () => {
    const serialized = JSON.stringify([
      LANDING_CONTENT,
      HERO_COPY,
      SECTION_TWO_COPY,
      MOCKUP_DASHBOARD_DATA,
      BENTO_MOCK_DATA,
      LANDING_REDESIGN_COPY,
      HERMES_ALLOWLIST,
      CLOSING_STATUS_PILLS,
    ]);
    assert.equal(serialized.includes("\u2014"), false);
    assert.equal(serialized.includes("\u2013"), false);
  });

  test("isSignupHash dan urlWithoutHash sesuai contoh", () => {
    assert.equal(isSignupHash("#daftar"), true);
    assert.equal(isSignupHash("#harga"), false);
    assert.equal(isSignupHash(""), false);
    assert.equal(urlWithoutHash({ pathname: "/", search: "?ref=a" }), "/?ref=a");
    assert.equal(urlWithoutHash({ pathname: "/", search: "" }), "/");
  });
});

describe("Draft_Copy Sermo x Undertone dan Status_Pill", () => {
  const draftStrings = collectStrings(LANDING_REDESIGN_COPY, "LANDING_REDESIGN_COPY");
  const findPlan = (id) => {
    const plan = LANDING_CONTENT.pricing.plans.find((item) => item.id === id);
    assert.ok(plan, `paket ${id} harus ada`);
    return plan;
  };

  test("HERMES_ALLOWLIST tepat dua string Hermes tanpa Elsa, Sam, maupun Deva", () => {
    assert.equal(HERMES_ALLOWLIST.length, 2);
    for (const text of HERMES_ALLOWLIST) {
      assert.equal(text.includes("Hermes"), true, `"${text}" harus memuat Hermes`);
      assert.equal(/\b(?:Elsa|Sam|Deva)\b/i.test(text), false, `"${text}"`);
    }
  });

  test("Forbidden_Name di Draft_Copy hanya pada string HERMES_ALLOWLIST di jalur showcase", () => {
    assert.ok(draftStrings.length > 0);
    const hits = draftStrings.filter(({ text }) => FORBIDDEN_NAME_PATTERN.test(text));
    for (const hit of hits) {
      assert.equal(
        HERMES_ALLOWLIST.includes(hit.text),
        true,
        `${hit.path} memuat Forbidden_Name di luar HERMES_ALLOWLIST`
      );
      assert.equal(
        hit.path.startsWith("LANDING_REDESIGN_COPY.showcase."),
        true,
        `${hit.path} berada di luar jalur showcase`
      );
    }
    for (const text of HERMES_ALLOWLIST) {
      assert.equal(
        hits.some((hit) => hit.text === text),
        true,
        `isi HERMES_ALLOWLIST harus ada di showcase: "${text}"`
      );
    }
  });

  test("kalimat audit Draft_Copy sesuai keputusan Owner", () => {
    const { showcase } = LANDING_REDESIGN_COPY;
    assert.equal(showcase.items.length, 8);
    assert.equal(showcase.items[6].number, "07");
    assert.equal(showcase.items[6].description, SHOWCASE_07_DESCRIPTION);

    assert.equal(/\d/.test(showcase.hermesNote), false, "hermesNote tanpa digit");
    assert.equal(showcase.hermesNote.includes("hasil uji"), true);

    const detikHits = draftStrings
      .filter(({ text }) => /hitungan detik/i.test(text))
      .map(({ path }) => path);
    assert.deepEqual(detikHits, ["LANDING_REDESIGN_COPY.showcase.hermesNote"]);

    for (const pattern of [/terbukti/i, /per workspace/i]) {
      const hits = draftStrings.filter(({ text }) => pattern.test(text));
      assert.deepEqual(hits, [], `pola ${pattern} muncul di Draft_Copy`);
    }
  });

  test("Two_Tone_Headline bersumber sama dengan heading sumber, tanpa Accent_Word (task 18.2)", () => {
    const sources = {
      sectionTwo: SECTION_TWO_COPY.heading,
      howItWorks: LANDING_CONTENT.howItWorks.heading,
      proof: LANDING_CONTENT.proof.heading,
      pricing: LANDING_CONTENT.pricing.heading,
      security: LANDING_CONTENT.security.heading,
      faq: LANDING_CONTENT.faq.heading,
    };
    const items = LANDING_REDESIGN_COPY.headlines.items;
    // Persis enam kunci HeadlineKey, tanpa closing (pindah ke blok `closing`, task 18.3).
    assert.deepEqual(Object.keys(items).sort(), Object.keys(sources).sort());
    assert.equal(Object.keys(items).length, 6);
    for (const [key, source] of Object.entries(sources)) {
      const { lead, trail } = items[key];
      assert.equal(`${lead} ${trail}`, source, `gabungan headline ${key}`);
    }
    const { title } = LANDING_REDESIGN_COPY.popup;
    assert.equal(`${title.lead} ${title.trail}`, LANDING_CONTENT.signupForm.heading);

    // Setiap SplitHeadline hanya punya kunci lead dan trail, berisi teks tidak kosong.
    const splits = {
      ...items,
      comparison: LANDING_REDESIGN_COPY.comparison.heading,
      closing: LANDING_REDESIGN_COPY.closing.headline,
      popup: title,
    };
    for (const [key, split] of Object.entries(splits)) {
      assert.deepEqual(Object.keys(split).sort(), ["lead", "trail"], `kunci SplitHeadline ${key}`);
      assert.ok(split.lead.trim() !== "" && split.trail.trim() !== "", `teks SplitHeadline ${key}`);
    }
  });

  test("Proof_Band empat nilai terkunci yang cocok dengan pricing.plans", () => {
    const items = LANDING_REDESIGN_COPY.proofBand.items;
    assert.deepEqual(
      items.map((item) => item.value),
      ["10", "21.00 WITA", "Rp59rb", "20"]
    );
    assert.equal(items[2].value, findPlan("starter-pack").price);
    const pro = findPlan("versi-pro");
    assert.equal(pro.priceNote.includes("maks 10 agent"), true);
    assert.equal(pro.badge.startsWith("20 "), true);
  });

  test("angka di Draft_Copy hanya dari daftar terizin", () => {
    const offenders = [];
    for (const { path, text } of draftStrings) {
      for (const token of text.match(NUMBER_TOKEN_PATTERN) ?? []) {
        if (!ALLOWED_DRAFT_NUMBERS.has(token)) offenders.push({ path, token });
      }
    }
    assert.deepEqual(offenders, []);
  });

  test("status tiap blok Draft_Copy valid", () => {
    const valid = new Set(["menunggu ACC Owner", "ACC Owner"]);
    const blocks = Object.entries(LANDING_REDESIGN_COPY);
    for (const [key, block] of blocks) {
      assert.equal(valid.has(block.status), true, `status ${key}`);
    }
    const statuses = Object.fromEntries(blocks.map(([key, block]) => [key, block.status]));
    assert.deepEqual(statuses, {
      sectionLabels: "ACC Owner",
      headlines: "ACC Owner",
      previewSlot: "ACC Owner",
      previewSlotInteractive: "ACC Owner",
      showcase: "ACC Owner",
      proofBand: "ACC Owner",
      comparison: "ACC Owner",
      // Draft G (task 18.3) di-ACC Owner di checkpoint task 19.
      closing: "ACC Owner",
      popup: "ACC Owner",
    });
    assert.equal(blocks.length, 9);
  });

  test("sectionLabels.items persis delapan kunci SectionKey tanpa features dan closing", () => {
    assert.deepEqual(Object.keys(LANDING_REDESIGN_COPY.sectionLabels.items), [
      "sectionTwo",
      "proofBand",
      "comparison",
      "howItWorks",
      "proof",
      "pricing",
      "security",
      "faq",
    ]);
  });

  test("Comparison dua kolom sama panjang dan kolom kiri tanpa nama produk pihak ketiga", () => {
    const { without, with: withMuseOS } = LANDING_REDESIGN_COPY.comparison;
    assert.equal(without.title, "Agent tersebar di banyak aplikasi");
    assert.equal(withMuseOS.title, "Satu workspace MuseOS");
    assert.ok(without.items.length > 0);
    assert.equal(without.items.length, withMuseOS.items.length);

    // Kontrol: pola kata utuh, jadi "MuseOS" tidak dihitung sebagai "Muse".
    assert.equal(THIRD_PARTY_PRODUCT_PATTERN.test("MuseOS"), false);
    assert.equal(THIRD_PARTY_PRODUCT_PATTERN.test("agent Muse"), true);
    const hits = [without.title, ...without.items].filter((text) =>
      THIRD_PARTY_PRODUCT_PATTERN.test(text)
    );
    assert.deepEqual(hits, []);
  });

  test("CLOSING_STATUS_PILLS berisi tiga teks persis Requirement 24.1", () => {
    assert.deepEqual(
      CLOSING_STATUS_PILLS.map((pill) => pill.text),
      ["Approval disetujui · 09.15", "Laporan 21.00 terkirim", "4 agent siaga"]
    );
  });
});

describe("Preview_Check evaluatePreviewResponse (Requirement 25.10, 25.11)", () => {
  const passing = { type: "basic", status: 200, redirected: false, xFrameOptions: null, csp: null };
  const check = (overrides) => evaluatePreviewResponse({ ...passing, ...overrides });

  test("lulus untuk 200 polos, SAMEORIGIN, dan frame-ancestors 'self'", () => {
    const ok = { ok: true, reason: "frame-loading" };
    assert.deepEqual(check({}), ok);
    assert.deepEqual(check({ xFrameOptions: " sameorigin " }), ok);
    assert.deepEqual(check({ csp: "default-src 'self'; frame-ancestors 'self'" }), ok);
    assert.deepEqual(
      check({ xFrameOptions: "SAMEORIGIN", csp: "default-src 'self'; FRAME-ANCESTORS 'SELF' https://museos.id" }),
      ok
    );
  });

  test("gagal untuk redirect, status selain 200, dan header yang menolak frame", () => {
    const fail = (reason) => ({ ok: false, reason });
    assert.deepEqual(check({ type: "opaqueredirect", status: 0 }), fail("redirect"));
    assert.deepEqual(check({ status: 307 }), fail("redirect"));
    assert.deepEqual(check({ redirected: true }), fail("redirect"));
    assert.deepEqual(check({ status: 404 }), fail("status-404"));
    assert.deepEqual(check({ xFrameOptions: "DENY" }), fail("x-frame-options"));
    assert.deepEqual(check({ xFrameOptions: "DENY, SAMEORIGIN" }), fail("x-frame-options"));
    assert.deepEqual(check({ csp: "default-src 'self'; frame-ancestors 'none'" }), fail("frame-ancestors"));
    assert.deepEqual(
      check({ csp: "frame-ancestors 'self', default-src 'self'; frame-ancestors https://museos.id" }),
      fail("frame-ancestors")
    );
  });
});

/** Luminans relatif WCAG 2.x dari kanal sRGB 0 sampai 255. */
function relativeLuminance([r, g, b]) {
  const channel = (value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function hexToRgb(hex) {
  return [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
}

/** Warna beropasitas dicampur ke permukaan di bawahnya, dibulatkan ke 8 bit seperti hasil render. */
function blend(foreground, alpha, background) {
  return foreground.map((value, index) => Math.round(value * alpha + background[index] * (1 - alpha)));
}

function contrastRatio(a, b) {
  const [high, low] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

describe("Kontras mode gelap (Requirement 5.6, 5.8, 18.7)", () => {
  const SURFACES = {
    dasar: "#0B0F0C",
    alternatif: "#131A14",
    raisedPanel: "#1C241D",
    kartu: "#111611",
    popup: "#0F1410",
  };
  const TEXTS = ["#FFFFFF", "#E8ECE9", "#B5BCB7", "#8E9690", "#838C85", "#16A34A", "#E0A13E"];
  const WHITE = [255, 255, 255];
  const RINGS = {
    "#16A34A": () => hexToRgb("#16A34A"),
    "white/80": (surface) => blend(WHITE, 0.8, surface),
    "white/60": (surface) => blend(WHITE, 0.6, surface),
  };

  test("helper rasio cocok dengan angka acuan design", () => {
    const round = (value) => Math.round(value * 100) / 100;
    assert.equal(round(contrastRatio(hexToRgb("#FFFFFF"), hexToRgb("#0B0F0C"))), 19.3);
    assert.equal(round(contrastRatio(hexToRgb("#838C85"), hexToRgb("#1C241D"))), 4.59);
    const surface = hexToRgb("#111611");
    assert.equal(round(contrastRatio(blend(WHITE, 0.8, surface), surface)), 11.84);
  });

  test("setiap pasangan teks paling sedikit 4,5:1 di kelima permukaan", () => {
    const failures = [];
    for (const [name, surface] of Object.entries(SURFACES)) {
      for (const text of TEXTS) {
        const ratio = contrastRatio(hexToRgb(text), hexToRgb(surface));
        if (ratio < 4.5) failures.push({ name, text, ratio: ratio.toFixed(2) });
      }
    }
    assert.deepEqual(failures, []);
  });

  test("teks tombol paling sedikit 4,5:1 termasuk saat hover", () => {
    const label = hexToRgb("#0B0F0C");
    for (const background of ["#16A34A", "#1DB954", "#FFFFFF", "#E5E5E5"]) {
      assert.ok(contrastRatio(label, hexToRgb(background)) >= 4.5, background);
    }
  });

  test("setiap cincin fokus paling sedikit 3:1 di kelima permukaan", () => {
    const failures = [];
    for (const [name, hex] of Object.entries(SURFACES)) {
      const surface = hexToRgb(hex);
      for (const [ring, color] of Object.entries(RINGS)) {
        const ratio = contrastRatio(color(surface), surface);
        if (ratio < 3) failures.push({ name, ring, ratio: ratio.toFixed(2) });
      }
    }
    assert.deepEqual(failures, []);
  });

  test("token memuat hex yang dihitung", () => {
    const has = (token, ...parts) => {
      for (const part of parts) assert.ok(LANDING_UI[token].includes(part), `${token} memuat ${part}`);
    };
    has("sectionDark", "bg-[#0B0F0C]", "text-[#E8ECE9]");
    has("sectionDarkAlt", "bg-[#131A14]", "text-[#E8ECE9]");
    has("cellDark", "bg-[#0B0F0C]");
    has("cellDarkAlt", "bg-[#131A14]");
    has("raisedPanel", "bg-[#1C241D]", "ring-white/[0.12]", "text-[#E8ECE9]");
    has("card", "bg-[#111611]");
    has("displayLeadDark", "text-white");
    has("displayTrailDark", "text-[#838C85]");
    has("body", "text-[#B5BCB7]");
    has("small", "text-[#8E9690]");
    has("microDark", "text-[#8E9690]");
    has("microAccentDark", "text-[#16A34A]");
    has("btnLight", "bg-white", "text-[#0B0F0C]", "hover:bg-[#E5E5E5]", "ring-white/80", "ring-offset-[#0B0F0C]");
    has("btnPrimary", "bg-[#16A34A]", "text-[#0B0F0C]", "hover:bg-[#1DB954]", "ring-[#16A34A]", "ring-offset-[#0B0F0C]");
    has("btnOutline", "border-white/[0.12]", "text-white", "ring-white/60");
    has("featureCardDark", "border-white/[0.08]");
    has("cardOutline", "border-white/[0.08]");
    assert.equal(/bg-\[#/.test(LANDING_UI.featureCardDark), false, "featureCardDark tanpa isi");
    assert.equal(/bg-\[#/.test(LANDING_UI.cardOutline), false, "cardOutline tanpa isi");
  });
});

describe("Tanpa krem di landing (Requirement 19.3)", () => {
  const LANDING_FILES = [
    ...readdirSync(new URL("../src/components/", import.meta.url))
      .filter((name) => /^landing-.*\.tsx$/.test(name))
      .map((name) => `src/components/${name}`),
    ...readdirSync(new URL("../src/lib/landing/", import.meta.url))
      .filter((name) => name.endsWith(".ts"))
      .map((name) => `src/lib/landing/${name}`),
  ];
  // `Cream` huruf besar C, jadi varian lockup `cream-on-dark` tidak terkena. Pola
  // hairline krem tidak mengenai `[#0B0F0C]/80` maupun `[#0B0F0C]/30`.
  const FORBIDDEN_TEXT = [
    /F5F1E8/i,
    /FAF8F4/i,
    /data-tone="cream"/,
    /data-panel="inverted"/,
    /Cream/,
    /\[#0B0F0C\]\/(8|12)(?!\d)/,
  ];

  test("tidak ada kunci maupun nilai LANDING_UI yang krem", () => {
    const badKeys = Object.keys(LANDING_UI).filter((key) => /cream|inverted/i.test(key));
    assert.deepEqual(badKeys, []);
    const badValues = Object.entries(LANDING_UI)
      .filter(([, value]) => ["#F5F1E8", "#FAF8F4", "#0B0F0C]/12", "#0B0F0C]/8"].some((part) => value.includes(part)))
      .map(([key]) => key);
    assert.deepEqual(badValues, []);
  });

  test("teks Landing_Files termasuk komentar bebas pola krem", () => {
    assert.ok(LANDING_FILES.includes("src/components/landing-section-two.tsx"));
    assert.ok(LANDING_FILES.includes("src/lib/landing/ui.ts"));
    const hits = [];
    for (const file of LANDING_FILES) {
      const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
      for (const pattern of FORBIDDEN_TEXT) {
        if (pattern.test(text)) hits.push(`${file}: ${pattern}`);
      }
    }
    assert.deepEqual(hits, []);
  });

  test("pola hairline krem tidak mengenai opasitas lain yang sah", () => {
    const hairline = FORBIDDEN_TEXT.at(-1);
    assert.equal(hairline.test("bg-[#0B0F0C]/80"), false);
    assert.equal(hairline.test("bg-[#0B0F0C]/30"), false);
    assert.equal(hairline.test("border-[#0B0F0C]/12"), true);
    assert.equal(hairline.test("border-[#0B0F0C]/8"), true);
    assert.equal(/Cream/.test('variant="cream-on-dark"'), false);
  });
});

describe("Tanpa serif dan tanpa miring di landing (Requirement 21.4, 21.6, task 18.2)", () => {
  const LANDING_FILES = [
    ...readdirSync(new URL("../src/components/", import.meta.url))
      .filter((name) => /^landing-.*\.tsx$/.test(name))
      .map((name) => `src/components/${name}`),
    ...readdirSync(new URL("../src/lib/landing/", import.meta.url))
      .filter((name) => name.endsWith(".ts"))
      .map((name) => `src/lib/landing/${name}`),
  ];
  // Teks utuh termasuk komentar. Token `italic` sebagai kata utuh, jadi juga
  // mengenai `not-italic` dan `sm:italic`.
  const FORBIDDEN_TEXT = [
    /Instrument_Serif/,
    /--font-landing-serif/,
    /data-accent-word/,
    /accentWord/,
    /<em\b/,
    /(?<![\w-])(?:[\w-]+:)*(?:not-)?italic(?![\w-])/,
  ];

  test("teks Landing_Files tanpa serif, Accent_Word, <em, dan token italic", () => {
    assert.ok(LANDING_FILES.includes("src/components/landing-headline.tsx"));
    assert.ok(LANDING_FILES.includes("src/lib/landing/fonts.ts"));
    const hits = [];
    for (const file of LANDING_FILES) {
      const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
      for (const pattern of FORBIDDEN_TEXT) {
        if (pattern.test(text)) hits.push(`${file}: ${pattern}`);
      }
    }
    assert.deepEqual(hits, []);
  });

  test("pola italic mengenai kelas miring dan tidak mengenai kata lain", () => {
    const italic = FORBIDDEN_TEXT.at(-1);
    for (const sample of ['className="italic"', "font-normal italic tracking", "sm:italic", "not-italic"]) {
      assert.equal(italic.test(sample), true, sample);
    }
    for (const sample of ["italicize", "font_italic_x", "Italic"]) {
      assert.equal(italic.test(sample), false, sample);
    }
    assert.equal(FORBIDDEN_TEXT[4].test("<em data-x>"), true);
    assert.equal(FORBIDDEN_TEXT[4].test("<emoji>"), false);
  });

  test("LANDING_UI tanpa accentWord dan token headline tanpa italic", () => {
    assert.equal(Object.hasOwn(LANDING_UI, "accentWord"), false);
    for (const key of ["display", "displayLeadDark", "displayTrailDark", "h2", "h3"]) {
      assert.equal(typeof LANDING_UI[key], "string", `token ${key} ada`);
      assert.equal(/\bitalic\b/.test(LANDING_UI[key]), false, `token ${key} tanpa italic`);
    }
  });
});

describe("CTA dan copy sesudah rilis (Requirement 29, task 18.3)", () => {
  const LANDING_FILES = [
    ...readdirSync(new URL("../src/components/", import.meta.url))
      .filter((name) => /^landing-.*\.tsx$/.test(name))
      .map((name) => `src/components/${name}`),
    ...readdirSync(new URL("../src/lib/landing/", import.meta.url))
      .filter((name) => name.endsWith(".ts"))
      .map((name) => `src/lib/landing/${name}`),
  ];
  // Komponen yang dirender di `/` (design bagian uji unit, Launch_Wait_Word).
  const RENDERED_COMPONENTS = [
    "landing-page",
    "landing-hero-figma",
    "landing-hero-video",
    "landing-section-two",
    "landing-bento-visuals",
    "landing-headline",
    "landing-preview-slot",
    "landing-proof-band",
    "landing-comparison",
    "landing-sections",
    "landing-pricing",
    "landing-pricing-cta",
    "landing-closing",
    "landing-signup-popup",
    "landing-signup-form",
  ].map((name) => `src/components/${name}.tsx`);
  const COPY_SOURCES = {
    LANDING_CONTENT,
    HERO_COPY,
    SECTION_TWO_COPY,
    LANDING_REDESIGN_COPY,
    MOCKUP_DASHBOARD_DATA,
    BENTO_MOCK_DATA,
    CLOSING_STATUS_PILLS,
    JSON_LD: buildLandingJsonLd(),
  };
  const MINTA_AKSES = /minta akses/i;
  const LAUNCH_WAIT_WORDS = [
    "dikabari",
    "kabari",
    "meluncur",
    "daftar peminat",
    "peminat",
    "daftar tunggu",
    "sebelum rilis",
    "saat siap",
    "sedang disiapkan",
    "nanti",
  ];
  const LAUNCH_WAIT_PATTERN = new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:${LAUNCH_WAIT_WORDS.map((word) => word.split(" ").join("\\s+")).join("|")})(?![\\p{L}\\p{N}_])`,
    "iu"
  );
  // Kunci dan nilai internal tidak dihitung (Requirement 29.8).
  const INTERNAL_PATH = /\.(?:interest|value|id|agentId|channelId|fromAgentId|status|href)$/;
  const readSource = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const stripComments = (text) =>
    text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const findPlan = (id) => {
    const plan = LANDING_CONTENT.pricing.plans.find((item) => item.id === id);
    assert.ok(plan, `paket ${id} harus ada`);
    return plan;
  };

  test("pola Launch_Wait_Word kata utuh dengan kontrol", () => {
    for (const sample of ["Kabari saya", "Daftar Tunggu", "dikabari lewat WhatsApp", "saat\n siap", "NANTI"]) {
      assert.equal(LAUNCH_WAIT_PATTERN.test(sample), true, sample);
    }
    for (const sample of ["kabari_versi_pro", "mengabari peluncuran", "Kabar langsung", "menanti"]) {
      assert.equal(LAUNCH_WAIT_PATTERN.test(sample), false, sample);
    }
    assert.equal(INTERNAL_PATH.test("LANDING_CONTENT.pricing.plans[2].interest"), true);
    assert.equal(INTERNAL_PATH.test("LANDING_CONTENT.pricing.plans[2].ctaLabel"), false);
  });

  test("tanpa \"minta akses\" di objek copy, JSON-LD, dan teks utuh Landing_Files", () => {
    assert.equal(MINTA_AKSES.test("Minta Akses"), true);
    const copyHits = Object.entries(COPY_SOURCES)
      .flatMap(([name, source]) => collectStrings(source, name))
      .filter(({ text }) => MINTA_AKSES.test(text))
      .map(({ path }) => path);
    assert.deepEqual(copyHits, []);
    assert.equal(MINTA_AKSES.test(JSON.stringify(buildLandingJsonLd())), false);

    assert.ok(LANDING_FILES.includes("src/components/landing-pricing-cta.tsx"));
    const fileHits = LANDING_FILES.filter((file) => MINTA_AKSES.test(readSource(file)));
    assert.deepEqual(fileHits, []);
  });

  test("tanpa Launch_Wait_Word di objek copy, JSON-LD, dan teks komponen yang dirender", () => {
    const copyHits = Object.entries(COPY_SOURCES)
      .flatMap(([name, source]) => collectStrings(source, name))
      .filter(({ path, text }) => !INTERNAL_PATH.test(path) && LAUNCH_WAIT_PATTERN.test(text))
      .map(({ path, text }) => `${path}: ${text}`);
    assert.deepEqual(copyHits, []);

    const fileHits = [];
    for (const file of RENDERED_COMPONENTS) {
      const match = LAUNCH_WAIT_PATTERN.exec(stripComments(readSource(file)));
      if (match) fileHits.push(`${file}: ${match[0]}`);
    }
    assert.deepEqual(fileHits, []);
  });

  test("label, ctaHref, dan minat CTA kartu harga sesuai keputusan Owner", () => {
    assert.equal(LANDING_CONTENT.repoUrl, HERO_REPO_URL);
    assert.equal(HERO_COPY.navCtaHref, LANDING_CONTENT.repoUrl);
    assert.equal(HERO_COPY.primaryCtaHref, LANDING_CONTENT.repoUrl);

    const expected = {
      "starter-pack": { ctaLabel: "Beli Starter Pack", interest: "starter_pack", ctaHref: undefined },
      "versi-pro": {
        ctaLabel: "Dapatkan akses Pro gratis 3 bulan",
        interest: "kabari_versi_pro",
        ctaHref: undefined,
      },
      mandiri: { ctaLabel: "Download gratis", interest: "coba_gratis", ctaHref: LANDING_CONTENT.repoUrl },
      "dibantu-pasang": { ctaLabel: "Saya mau jasa pasang", interest: "dibantu_pasang", ctaHref: undefined },
    };
    for (const [id, cta] of Object.entries(expected)) {
      const plan = findPlan(id);
      assert.deepEqual(
        { ctaLabel: plan.ctaLabel, interest: plan.interest, ctaHref: plan.ctaHref },
        cta,
        `CTA ${id}`
      );
    }
    assert.equal(HERO_COPY.secondaryCtaLabel, findPlan("versi-pro").ctaLabel);
  });

  test("Signup_Popup tepat tiga jalur dan Closing_CTA membaca Draft_Copy closing", () => {
    assert.deepEqual(
      LANDING_CONTENT.signupForm.interestOptions.map((option) => option.value),
      ["starter_pack", "kabari_versi_pro", "dibantu_pasang"]
    );
    assert.equal(LANDING_CONTENT.signupForm.submittingLabel, "Mengirim\u2026");

    const { closing } = LANDING_REDESIGN_COPY;
    assert.equal(closing.label, "Mulai sekarang");
    assert.deepEqual(closing.headline, {
      lead: "MuseOS sudah bisa kamu pasang",
      trail: "gratis dari repo publik.",
    });
    assert.equal(
      closing.description,
      "Self-host dengan lisensi PolyForm Noncommercial, data tetap di Supabase dan Cloudflare milikmu. Mau versi hosted? Ajukan diri jadi tester Versi Pro."
    );

    const closingSource = readSource("src/components/landing-closing.tsx");
    for (const part of ["closing.label", "closing.headline", "closing.description", "data-signup-interest"]) {
      assert.equal(closingSource.includes(part), true, `landing-closing.tsx memakai ${part}`);
    }
    assert.equal(/signupForm\.(?:heading|description|eyebrow)/.test(closingSource), false);
  });

  test("Signup_Form: teks persetujuan ACC Owner, placeholder berelipsis, dan fokus focus-visible (12.4, 12.6)", () => {
    const formSource = readSource("src/components/landing-signup-form.tsx");
    const flat = formSource.replace(/\s+/g, " ");
    assert.equal(
      flat.includes(
        "Saya setuju data ini dipakai pemilik MuseOS untuk menghubungi saya soal jalur yang saya pilih dan penawaran terkait MuseOS."
      ),
      true
    );
    assert.equal(/mengabari\s+peluncuran/.test(formSource), false);
    assert.equal(flat.includes('name="consent"'), true);

    const { fields } = LANDING_CONTENT.signupForm;
    for (const key of ["namePlaceholder", "whatsappPlaceholder", "agentsPlaceholder", "problemPlaceholder"]) {
      assert.equal(fields[key].endsWith("\u2026"), true, key);
      assert.equal(fields[key].includes("..."), false, key);
    }

    // Placeholder gelap #7A7A7A di latar field #0A0A0A (slate-950 dipetakan ke neutral di globals.css).
    assert.equal(formSource.includes("dark:placeholder:text-[#7A7A7A]"), true);
    assert.equal(formSource.includes("dark:placeholder:text-slate-500"), false);
    assert.ok(contrastRatio(hexToRgb("#7A7A7A"), hexToRgb("#0A0A0A")) >= 4.5);
    assert.ok(contrastRatio(hexToRgb("#737373"), hexToRgb("#0A0A0A")) < 4.5);

    // Token fokus field hanya lewat focus-visible, tanpa varian `focus:` polos.
    assert.equal(/(?:^|[\s"'`:])focus:/m.test(formSource.replace(/^\s*\/\/.*$/gm, "")), false);
    assert.equal(formSource.includes("dark:focus-visible:border-slate-300"), true);
  });
});
