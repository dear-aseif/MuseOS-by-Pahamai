import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const readSrc = (rel) =>
  fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");

describe("Pusat Aktivitas dua menu + aturan padding dan label sidebar", () => {
  test("sidebar Aktivitas tepat dua menu (Persetujuan dan Tugas), tanpa menu Belum Dibaca berdiri sendiri", () => {
    const sidebars = readSrc("src/components/contextual-sidebars.tsx");
    const match = sidebars.match(
      /const ACTIVITY_MENU_ITEMS = \[([\s\S]*?)\] as const;/
    );
    assert.ok(match, "ACTIVITY_MENU_ITEMS harus terdefinisi di contextual-sidebars.tsx");
    const block = match[1];
    const ids = [...block.matchAll(/id:\s*"([^"]+)"/g)].map((m) => m[1]);
    const hrefs = [...block.matchAll(/href:\s*"([^"]+)"/g)].map((m) => m[1]);

    assert.deepEqual(ids, ["persetujuan", "tugas"]);
    assert.deepEqual(hrefs, ["/approvals", "/notifications"]);
    assert.equal(block.includes("belum-dibaca"), false);

    // Pastikan NotificationsCenter tidak punya tab berdiri sendiri belum-dibaca atau persetujuan
    const notifCenter = readSrc("src/components/notifications-center.tsx");
    assert.equal(notifCenter.includes('notifications-tab-belum-dibaca'), false);
    assert.equal(notifCenter.includes('notifications-tab-persetujuan'), false);
  });

  test("Pusat Persetujuan berada di dalam konteks Aktivitas dan mendukung 5 tab status + query ?status=", () => {
    const shell = readSrc("src/components/workspace-shell.tsx");
    assert.match(shell, /if \(pathname === "\/approvals"\) return "activity";/);
    assert.match(shell, /href="\/approvals"[\s\S]*?data-testid="nav-rail-activity-link"/);

    const approvals = readSrc("src/components/approvals-center.tsx");
    assert.match(approvals, /searchParams\.get\("status"\)/);
    for (const tab of [
      '["all", "Semua"]',
      '["pending", "Menunggu"]',
      '["revision_requested", "Revisi"]',
      '["approved", "Disetujui"]',
      '["rejected", "Ditolak"]',
    ]) {
      assert.ok(approvals.includes(tab), `Tab ${tab} harus ada di ApprovalsCenter`);
    }
  });

  test("Pusat Tugas punya tepat 6 tab dan fungsi klik baris tidak diubah", () => {
    const taskList = readSrc("src/components/filtered-task-list.tsx");
    const match = taskList.match(/export const TASK_TABS[\s\S]*?=\s*\[([\s\S]*?)\];/);
    assert.ok(match, "TASK_TABS harus terdefinisi di filtered-task-list.tsx");
    const labels = [...match[1].matchAll(/label:\s*"([^"]+)"/g)].map((m) => m[1]);
    const filters = [...match[1].matchAll(/filter:\s*"([^"]+)"/g)].map((m) => m[1]);

    assert.deepEqual(filters, ["all", "unread", "todo", "running", "review", "done"]);
    assert.deepEqual(labels, [
      "Semua",
      "Belum dibaca",
      "Antrian",
      "Berjalan",
      "Review",
      "Selesai",
    ]);

    // Fungsi klik baris tidak diubah: Selesai (task_completed) ke papan proyek, lainnya ke detail tugas
    const notifLib = readSrc("src/lib/workspace/notifications.ts");
    assert.ok(
      notifLib.includes('kind === "task_completed"') &&
        notifLib.includes("/projects/${row.project_id}/board") &&
        notifLib.includes("/projects/${row.project_id}/tasks/${row.task_id}")
    );
    assert.ok(
      taskList.includes("/projects/${task.project_id}/tasks/${task.id}?from=aktivitas&filter=${filter}")
    );
  });

  test("lonceng top bar mengarah ke Pusat Persetujuan tab Menunggu dan Pusat Tugas tab Belum dibaca", () => {
    const shell = readSrc("src/components/workspace-shell.tsx");
    assert.ok(
      shell.includes(
        'labelKey: "header.approvalsWaiting", count: a.pending_approvals, href: "/approvals?status=pending"'
      ),
      "Baris persetujuan menunggu di lonceng harus ke /approvals?status=pending"
    );
    assert.ok(
      shell.includes(
        'labelKey: "header.unreadNotifications", count: a.unread_notifications, href: "/notifications?filter=unread"'
      ),
      "Baris notifikasi belum dibaca di lonceng harus ke /notifications?filter=unread"
    );
  });

  test("aturan padding 32px/40px/12px dan label bagian sidebar uppercase 12px terpasang di komponen bersama", () => {
    const shell = readSrc("src/components/workspace-shell.tsx");
    const sidebars = readSrc("src/components/contextual-sidebars.tsx");
    const pageHeader = readSrc("src/components/ui/page-header.tsx");

    // 1. Jarak judul paling atas main content ke top bar minimal 32px (pt-8 = 32px)
    assert.match(shell, /<main[\s\S]*?pt-8[\s\S]*?lg:pt-8/);

    // 2. Jarak antara blok judul+deskripsi dengan tombol/chip kanan minimal 40px (gap-x-10 = 40px)
    assert.match(pageHeader, /sm:gap-x-10/);
    assert.match(pageHeader, /<h1/);

    // 3. Sidebar padding 12px kiri, kanan, atas, bawah (p-3 = 12px)
    assert.match(
      shell,
      /data-testid="sidebar-scroll-area"[\s\S]*?className="[^"]*\bp-3\b[^"]*"/
    );

    // 4. Label bagian sidebar uppercase 12px di komponen bersama
    const labelConstMatch = sidebars.match(
      /export const SIDEBAR_SECTION_LABEL_CLASS =\s*"([^"]+)";/
    );
    assert.ok(labelConstMatch, "SIDEBAR_SECTION_LABEL_CLASS harus diekspor");
    const labelClasses = labelConstMatch[1];
    assert.match(labelClasses, /(?:^|\s)text-\[12px\](?:\s|$)/);
    assert.match(labelClasses, /\buppercase\b/);

    // Dipakai di semua sidebar rail (accordion, activity, search, status, general, agent list)
    assert.ok(sidebars.includes("SIDEBAR_SECTION_LABEL_CLASS"));
    assert.ok(shell.includes("SIDEBAR_SECTION_LABEL_CLASS"));
  });

  test("tidak ada em dash atau en dash pada permukaan yang diubah", () => {
    const files = [
      "src/components/ui/page-header.tsx",
      "src/components/notifications-center.tsx",
      "src/components/filtered-task-list.tsx",
      "src/app/(workspace)/notifications/page.tsx",
    ];
    for (const rel of files) {
      const content = readSrc(rel);
      assert.equal(
        /[\u2013\u2014]/.test(content),
        false,
        `${rel} tidak boleh mengandung em dash atau en dash`
      );
    }
  });
});
