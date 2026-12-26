import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENT_NAME_MAX_LENGTH,
  validateRegisterAgentInput,
  validateRenameAgentInput,
} from "../src/lib/workspace/agent-registration.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const readSrc = (rel) =>
  fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");

describe("Halaman Agent rapi + ganti nama + kolom platform", () => {
  test("validateRegisterAgentInput menerima platform preset, kustom, dan default Muse", () => {
    const base = {
      name: "Raka",
      slug: "raka",
      division: "Operasional",
      description: "Membantu tim",
      brand_color: "#2563EB",
    };

    const withDefault = validateRegisterAgentInput(base);
    assert.equal(withDefault.ok, true);
    if (withDefault.ok) {
      assert.equal(withDefault.data.platform, "Muse");
    }

    const withOpenClaw = validateRegisterAgentInput({
      ...base,
      platform: "openclaw",
    });
    assert.equal(withOpenClaw.ok, true);
    if (withOpenClaw.ok) {
      assert.equal(withOpenClaw.data.platform, "OpenClaw");
    }

    const withCustom = validateRegisterAgentInput({
      ...base,
      platform: "  Claude   Code ",
    });
    assert.equal(withCustom.ok, true);
    if (withCustom.ok) {
      assert.equal(withCustom.data.platform, "Claude Code");
    }

    const emptyPlatform = validateRegisterAgentInput({
      ...base,
      platform: "   ",
    });
    assert.equal(emptyPlatform.ok, false);

    const longPlatform = validateRegisterAgentInput({
      ...base,
      platform: "x".repeat(61),
    });
    assert.equal(longPlatform.ok, false);
  });

  test("validateRenameAgentInput memvalidasi nama baru secara wajar", () => {
    const ok = validateRenameAgentInput({ name: "  Leo   Pratama  " });
    assert.deepEqual(ok, { ok: true, name: "Leo Pratama" });

    assert.equal(validateRenameAgentInput({ name: "" }).ok, false);
    assert.equal(validateRenameAgentInput({ name: "   " }).ok, false);
    assert.equal(validateRenameAgentInput({ name: 123 }).ok, false);
    assert.equal(validateRenameAgentInput(null).ok, false);
    assert.equal(
      validateRenameAgentInput({ name: "a".repeat(AGENT_NAME_MAX_LENGTH + 1) }).ok,
      false
    );
  });

  test("sidebar Agent memiliki label uppercase PUSAT KELOLA AGENT dan DAFTAR AGENT dengan daftar renggang", () => {
    const shell = readSrc("src/components/workspace-shell.tsx");
    const i18n = readSrc("src/lib/i18n.ts");

    assert.ok(i18n.includes('"sidebar.agentCenter": "Pusat Kelola Agent"'));
    assert.ok(i18n.includes('"sidebar.allAgents": "Semua Agent"'));
    assert.ok(i18n.includes('"sidebar.agentList": "Daftar Agent"'));

    assert.match(shell, /sidebar-agent-center-heading[\s\S]*?SIDEBAR_SECTION_LABEL_CLASS/);
    assert.match(shell, /sidebar-agent-list-heading[\s\S]*?SIDEBAR_SECTION_LABEL_CLASS/);
    assert.match(shell, /space-y-2" data-testid="sidebar-agent-nav-list"/);
  });

  test("halaman Semua Agent memakai PageHeader, avatar 56px, dan slug tersembunyi di kartu ringkasan", () => {
    const agentsPage = readSrc("src/app/(workspace)/agents/page.tsx");
    const agentCard = readSrc("src/components/agent-card.tsx");

    assert.ok(agentsPage.includes("PageHeader"));
    assert.ok(agentsPage.includes('title="Semua Agent"'));
    assert.ok(agentsPage.includes("hideSlug"));

    // Avatar 56x56px (h-14 w-14) dan jarak avatar ke teks nama 16px (gap-4)
    assert.ok(agentCard.includes("h-14 w-14"));
    assert.ok(agentCard.includes("gap-4"));
    assert.ok(agentCard.includes("RenameAgentButton"));
  });

  test("halaman detail agent menampilkan slug, tombol Ganti Nama, dan deskripsi Token API menyebut nama tanpa @", () => {
    const detailPage = readSrc("src/app/(workspace)/agents/[slug]/page.tsx");
    const tokensMgr = readSrc("src/components/agent-tokens-manager.tsx");

    assert.ok(detailPage.includes("canRename"));
    assert.equal(detailPage.includes("hideSlug"), false);
    assert.match(
      tokensMgr,
      /Kunci akses terprogram khusus agent \$\{getAgentDisplayParts\(fixedAgent\)\.baseName\} pada endpoint /
    );
  });

  test("PATCH /api/agents/[slug] khusus Owner dan migrasi SQL idempoten tanpa mengubah slug atau platform", () => {
    const route = readSrc("src/app/api/agents/[slug]/route.ts");
    const platformSql = readSrc(
      "supabase/migrations/20261224000100_agents_platform.sql"
    );
    const renameSql = readSrc(
      "supabase/migrations/20261224000200_rename_agent_rpc.sql"
    );

    assert.match(route, /async function handlePATCH/);
    assert.match(route, /profile\.role !== "owner"/);
    assert.match(route, /rename_agent_display_name/);

    assert.match(platformSql, /add column if not exists platform text/i);
    assert.match(platformSql, /like '%hermes%'/i);

    assert.match(renameSql, /create or replace function public\.rename_agent_display_name/i);
    assert.match(renameSql, /public\.is_owner\(\)/i);
    assert.match(renameSql, /'Operator ' \|\| v_clean_name/i);
    assert.match(renameSql, /revoke all on function public\.rename_agent_display_name/i);
  });

  test("tidak ada em dash atau en dash pada file yang diubah atau ditambahkan", () => {
    const files = [
      "src/app/(workspace)/agents/page.tsx",
      "src/app/(workspace)/agents/[slug]/page.tsx",
      "src/components/agent-card.tsx",
      "src/components/rename-agent-button.tsx",
      "src/components/agent-tokens-manager.tsx",
      "src/components/add-agent-modal.tsx",
      "src/lib/workspace/agent-display-name.ts",
      "src/lib/workspace/agent-registration.ts",
      "src/app/api/agents/route.ts",
      "src/app/api/agents/[slug]/route.ts",
      "supabase/migrations/20261224000100_agents_platform.sql",
      "supabase/migrations/20261224000200_rename_agent_rpc.sql",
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
