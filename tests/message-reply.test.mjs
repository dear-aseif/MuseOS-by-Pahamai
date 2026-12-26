import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  clampMessageMenuPosition,
  longPressMovedBeyond,
  normalizeReplyTo,
  shouldSuppressMenuClose,
  truncateQuote,
} from "../src/lib/workspace/message-reply.ts";

describe("balas berkutip", () => {
  test("kutipan dipotong pendek dan spasi dirapikan", () => {
    const long = "halo   dunia\n".repeat(40);
    const q = truncateQuote(long);
    assert.ok(q.length <= 160);
    assert.ok(q.endsWith("…"));
    assert.equal(truncateQuote("  pendek  "), "pendek");
  });

  test("normalize membawa ringkasan reply_to", () => {
    const reply = normalizeReplyTo({
      id: "m1",
      content: "pesan asli Sam",
      sender_user: null,
      sender_agent: { slug: "sam", name: "Sam" },
    });
    assert.deepEqual(reply, {
      id: "m1",
      sender_name: "Sam • Agent Muse",
      content: "pesan asli Sam",
    });

    const hermesReply = normalizeReplyTo({
      id: "m2",
      content: "pesan Hermes",
      sender_user: { full_name: "Operator Hermes Agent", role: "operator" },
      sender_agent: { slug: "hermes-agent", name: "Hermes Agent" },
    });
    assert.deepEqual(hermesReply, {
      id: "m2",
      sender_name: "Hermes • Agent Hermes",
      content: "pesan Hermes",
    });

    const ownerReply = normalizeReplyTo({
      id: "m3",
      content: "pesan Owner",
      sender_user: { full_name: "Owner Utama", role: "owner" },
      sender_agent: null,
    });
    assert.deepEqual(ownerReply, {
      id: "m3",
      sender_name: "Owner Utama",
      content: "pesan Owner",
    });
  });

  test("geseran kecil tidak membatalkan tekan lama, geseran besar membatalkan", () => {
    assert.equal(longPressMovedBeyond({ x: 100, y: 100 }, { x: 104, y: 103 }), false);
    assert.equal(longPressMovedBeyond({ x: 100, y: 100 }, { x: 100, y: 125 }), true);
  });

  test("menu dijepit di viewport dan dibalik ke atas dekat tepi bawah", () => {
    const base = { menuWidth: 192, menuHeight: 104, viewportWidth: 390, viewportHeight: 800 };
    assert.deepEqual(clampMessageMenuPosition({ ...base, x: 50, y: 100 }), { x: 50, y: 100 });
    assert.deepEqual(clampMessageMenuPosition({ ...base, x: 380, y: 100 }), { x: 190, y: 100 });
    assert.deepEqual(clampMessageMenuPosition({ ...base, x: 50, y: 760 }), { x: 50, y: 648 });
  });

  test("klik susulan tekan lama ditahan, klik luar sesudahnya menutup", () => {
    assert.equal(shouldSuppressMenuClose(1700, 1200), true);
    assert.equal(shouldSuppressMenuClose(1700, 2000), false);
  });

  test("pesan biasa tanpa balasan tetap null", () => {
    assert.equal(normalizeReplyTo(null), null);
    assert.equal(normalizeReplyTo(undefined), null);
  });
});
