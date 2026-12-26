import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const readSrc = (rel) =>
  fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");

describe("Format judul, ikon, padding, dan lebar konten tiga halaman Kelola", () => {
  const pageFiles = [
    {
      name: "Kelola Divisi",
      rel: "src/components/divisions-manager.tsx",
      pageTestId: "divisions-page",
      headerTestId: "divisions-page-header",
    },
    {
      name: "Rutinitas",
      rel: "src/app/(workspace)/rutinitas/page.tsx",
      pageTestId: "rutinitas-page",
      headerTestId: "rutinitas-page-header",
    },
    {
      name: "Proyek",
      rel: "src/components/projects-manager.tsx",
      pageTestId: "projects-page",
      headerTestId: "projects-page-header",
    },
  ];

  test("ketiga halaman memakai PageHeader dengan ikon dan jarak minimal 32px ke top bar serta 40px ke blok kanan", () => {
    const pageHeader = readSrc("src/components/ui/page-header.tsx");
    const shell = readSrc("src/components/workspace-shell.tsx");

    // Jarak top bar ke judul minimal 32px (pt-8) dan jarak judul+deskripsi ke tombol/chip kanan minimal 40px (sm:gap-x-10)
    assert.match(shell, /<main[\s\S]*?pt-8[\s\S]*?lg:pt-8/);
    assert.match(pageHeader, /sm:gap-x-10/);

    for (const page of pageFiles) {
      const src = readSrc(page.rel);
      assert.ok(
        src.includes('import { PageHeader } from "@/components/ui/page-header";'),
        `${page.name} harus mengimpor PageHeader`
      );
      assert.match(
        src,
        new RegExp(
          `<PageHeader[\\s\\S]*?testId="${page.headerTestId}"[\\s\\S]*?icon=\\{[\\s\\S]*?<svg[\\s\\S]*?strokeWidth=\\{1\\.8\\}[\\s\\S]*?className="h-5 w-5"`
        ),
        `${page.name} harus merender PageHeader dengan ikon outline konsisten`
      );
      // Tidak ada h1 manual yang tertinggal di luar PageHeader
      assert.equal(
        src.includes("<h1"),
        false,
        `${page.name} tidak boleh memiliki elemen <h1> manual di luar PageHeader`
      );
    }
  });

  test("Rutinitas memakai lebar maksimum dan pemusatan konten yang sama persis dengan Divisi dan Proyek", () => {
    const expectedContainerClass = "mx-auto w-full max-w-4xl space-y-6 pb-12";
    for (const page of pageFiles) {
      const src = readSrc(page.rel);
      assert.match(
        src,
        new RegExp(
          `className="${expectedContainerClass}"[\\s\\S]*?data-testid="${page.pageTestId}"`
        ),
        `${page.name} harus memakai kelas kontainer "${expectedContainerClass}"`
      );
    }
  });

  test("fungsi dan tombol aksi di ketiga halaman tetap utuh", () => {
    const divisi = readSrc("src/components/divisions-manager.tsx");
    for (const label of ["Sunting", "Anggota", "Arsipkan", "Pulihkan"]) {
      assert.ok(divisi.includes(label), `Tombol ${label} harus tetap ada di Divisi`);
    }

    const rutinitas = readSrc("src/app/(workspace)/rutinitas/page.tsx");
    const templatesMgr = readSrc("src/components/templates-manager.tsx");
    assert.ok(rutinitas.includes("Tambah Rutinitas"));
    assert.ok(rutinitas.includes('data-testid="rutinitas-add-btn"'));
    assert.ok(rutinitas.includes('data-testid="rutinitas-calendar-btn"'));
    for (const label of ["Jalankan", "Nonaktifkan", "Hapus"]) {
      assert.ok(
        templatesMgr.includes(label),
        `Tombol ${label} harus tetap ada di TemplatesManager`
      );
    }

    const proyek = readSrc("src/components/projects-manager.tsx");
    for (const label of ["Buat Proyek", "Ubah", "Hapus"]) {
      assert.ok(proyek.includes(label), `Tombol ${label} harus tetap ada di Proyek`);
    }
  });

  test("tidak ada em dash atau en dash pada ketiga halaman dan file tes", () => {
    for (const page of pageFiles) {
      const src = readSrc(page.rel);
      assert.equal(
        /[\u2013\u2014]/.test(src),
        false,
        `${page.rel} tidak boleh mengandung em dash atau en dash`
      );
    }
  });
});
