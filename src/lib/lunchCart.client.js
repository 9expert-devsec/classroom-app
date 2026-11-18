"use client";

import { useSyncExternalStore } from "react";
import { selectionCountError } from "@/lib/optionGroupRules";

// src/lib/lunchCart.client.js
//
// ตะกร้าของผู้เรียน เก็บใน localStorage ต่อ 1 token
//
// กติกาสำคัญ: ห้ามเก็บ "ราคา" ลง storage เด็ดขาด
// ราคาคิดใหม่จากเมนู DTO ปัจจุบันเสมอ (price + priceDelta) × qty
// เพราะแอดมินแก้ราคาได้ตลอด และ server คิดราคาเองอยู่แล้วตอน submit

const VERSION = "lunch:v1";

export function storageKey(token) {
  return `${VERSION}:${token}`;
}

function emptyState() {
  return {
    nickname: "",
    nicknameConfirmed: false,
    restaurantId: "",
    lines: [],
    // requestId ของการ submit ครั้งนี้ — กดซ้ำ / reload / เน็ตหลุดแล้วลองใหม่
    // ใช้ id เดิม ส่วนการแก้เนื้อหาตะกร้าทุกครั้งจะล้างทิ้ง (ดู withContent)
    requestId: "",
  };
}

export const MIN_QTY = 1;
export const MAX_QTY = 20;
export const MAX_NOTE = 200;

const clampQty = (q) =>
  Math.min(MAX_QTY, Math.max(MIN_QTY, Math.round(Number(q) || MIN_QTY)));

/* ---------------- request id ---------------- */

/**
 * UUID สำหรับ requestId ของการ submit
 * crypto.randomUUID มีเฉพาะ secure context (HTTPS / localhost) เท่านั้น
 * เปิดผ่าน http://192.168.x.x บนมือถือจะไม่มี -> สร้าง v4 เองจาก
 * crypto.getRandomValues ซึ่งใช้ได้ทุก context
 */
export function newRequestId() {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();

  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // variant 10xx
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/* ---------------- read / write (ทุกอันกัน throw) ---------------- */

export function readCart(token) {
  if (typeof window === "undefined") return emptyState();
  return parseCart(readRaw(token));
}

function readRaw(token) {
  try {
    return window.localStorage.getItem(storageKey(token)) || "";
  } catch {
    return "";
  }
}

/** แปลงข้อความใน storage เป็นตะกร้า — พัง/ว่าง = ตะกร้าว่าง */
export function parseCart(raw) {
  if (!raw) return emptyState();
  try {
    const parsed = JSON.parse(raw);
    return {
      nickname: String(parsed?.nickname || ""),
      nicknameConfirmed: !!parsed?.nicknameConfirmed,
      restaurantId: String(parsed?.restaurantId || ""),
      lines: Array.isArray(parsed?.lines) ? parsed.lines : [],
      requestId: String(parsed?.requestId || ""),
    };
  } catch {
    // storage เต็ม / ปิดอยู่ / JSON เสีย -> เริ่มใหม่แบบว่าง ๆ ดีกว่าพัง
    return emptyState();
  }
}

const listeners = new Set();

export function writeCart(token, state) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(token), JSON.stringify(state));
  } catch {
    // เขียนไม่ได้ก็ปล่อยไป หน้าจอยังทำงานต่อได้จาก state ใน memory
  }
  listeners.forEach((fn) => fn());
}

function subscribeCart(fn) {
  listeners.add(fn);
  window.addEventListener("storage", fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", fn);
  };
}

/**
 * ข้อความดิบของตะกร้าใน storage แบบ external store
 * คืน null ตอน render ฝั่ง server / hydration (ยังไม่รู้ค่า) แล้วค่อยเป็นค่าจริง
 * ใช้คู่กับ parseCart — ไม่ต้อง setState ใน effect
 */
export function useCartRaw(token) {
  return useSyncExternalStore(
    subscribeCart,
    () => readRaw(token),
    () => null,
  );
}

export function clearCartLines(token, state) {
  const next = { ...state, lines: [], requestId: "" };
  writeCart(token, next);
  return next;
}

/** เนื้อหาตะกร้าเปลี่ยน = คำสั่งซื้อใหม่ -> requestId เดิมใช้ไม่ได้แล้ว */
function withContent(state, patch) {
  return { ...state, ...patch, requestId: "" };
}

/**
 * เปลี่ยนร้าน: ล้างรายการ + requestId
 * เรียกได้เฉพาะเมื่อตะกร้าว่าง หรือผู้เรียนกดยืนยันเปลี่ยนร้านแล้วเท่านั้น
 * — การเปิดดูหน้าเฉย ๆ ต้องผ่าน enterRestaurant
 */
export function switchRestaurant(state, restaurantId) {
  return withContent(state, { restaurantId: String(restaurantId || ""), lines: [] });
}

/**
 * กติกาเดียวของ "เข้ามาที่ร้านนี้" (หน้า 1 / หน้าเมนู / หน้ารายละเอียด)
 *   ร้านเดียวกับตะกร้า       -> ไม่แตะอะไร
 *   ตะกร้าว่าง               -> ตั้งร้านใหม่เงียบ ๆ
 *   มีรายการจากร้านอื่นอยู่   -> ไม่แตะตะกร้า คืน conflict ให้หน้าจอถามก่อน
 */
export function enterRestaurant(state, restaurantId) {
  const rid = String(restaurantId || "");
  if (state.restaurantId === rid) return { state, conflict: false };
  if ((state.lines || []).length === 0) {
    return { state: switchRestaurant(state, rid), conflict: false };
  }
  return { state, conflict: true };
}

/** requestId ที่จะใช้ submit — มีอยู่แล้วใช้ของเดิม ไม่มีค่อยสร้าง */
export function ensureRequestId(state) {
  if (state.requestId) return state;
  return { ...state, requestId: newRequestId() };
}

/* ---------------- line identity ---------------- */

function normChoices(choices) {
  return (Array.isArray(choices) ? choices : [])
    .map((c) => ({
      groupId: String(c?.groupId || ""),
      choiceIds: [...(Array.isArray(c?.choiceIds) ? c.choiceIds : [])]
        .map(String)
        .sort(),
    }))
    .filter((c) => c.groupId && c.choiceIds.length > 0)
    .sort((a, b) => a.groupId.localeCompare(b.groupId));
}

/** กุญแจของบรรทัด: เมนูเดียวกัน + ตัวเลือกเดียวกัน + โน้ตเดียวกัน = บรรทัดเดียวกัน */
export function makeLineKey(menuId, choices, note) {
  const c = normChoices(choices)
    .map((g) => `${g.groupId}:${g.choiceIds.join(",")}`)
    .join("|");
  return `${menuId}#${c}#${String(note || "").trim()}`;
}

/* ---------------- mutations ---------------- */

/**
 * เพิ่มลงตะกร้า
 * รวมเข้าบรรทัดเดิมก็ต่อเมื่อ เมนู + ชุดตัวเลือก (ไม่สนลำดับ) + โน้ตที่ trim แล้ว
 * ตรงกันทั้งหมด (= lineKey เดียวกัน) นอกนั้นเป็นบรรทัดใหม่
 * qty ต่อบรรทัดไม่เกิน MAX_QTY เท่ากับที่ server ยอมรับ
 */
export function addLine(state, { menuId, qty = 1, choices = [], note = "" }) {
  const lineKey = makeLineKey(menuId, choices, note);
  const lines = [...(state.lines || [])];
  const idx = lines.findIndex((l) => l.lineKey === lineKey);

  if (idx >= 0) {
    lines[idx] = { ...lines[idx], qty: clampQty((lines[idx].qty || 0) + qty) };
  } else {
    lines.push({
      lineKey,
      menuId: String(menuId),
      qty: clampQty(qty),
      choices: normChoices(choices),
      note: String(note || "").trim(),
    });
  }
  return withContent(state, { lines });
}

/** ปรับจำนวน — ขั้นต่ำ 1 เสมอ การลบบรรทัดทำได้ทาง removeLine เท่านั้น */
export function setLineQty(state, lineKey, qty) {
  const lines = (state.lines || []).map((l) =>
    l.lineKey === lineKey ? { ...l, qty: clampQty(qty) } : l,
  );
  return withContent(state, { lines });
}

/**
 * แก้บรรทัดเดิม (หน้ารายละเอียดโหมดแก้ไข) — แทนที่ตำแหน่งเดิม ไม่สร้างบรรทัดใหม่
 * แก้แล้วตรงกับอีกบรรทัดของเมนูเดียวกัน (ตัวเลือก + โน้ตเดียวกัน = lineKey เดียวกัน)
 * -> รวมจำนวนเข้าบรรทัดนี้ แล้วลบบรรทัดซ้ำทิ้ง ไม่ให้มีสองบรรทัดที่เหมือนกัน
 */
export function replaceLine(state, lineKey, { menuId, qty, choices = [], note = "" }) {
  const lines = [...(state.lines || [])];
  const idx = lines.findIndex((l) => l.lineKey === lineKey);
  if (idx < 0) return state;

  const nextKey = makeLineKey(menuId, choices, note);
  const dup = lines.findIndex((l, i) => i !== idx && l.lineKey === nextKey);
  const total = (Number(qty) || 0) + (dup >= 0 ? lines[dup].qty || 0 : 0);

  lines[idx] = {
    lineKey: nextKey,
    menuId: String(menuId),
    qty: clampQty(total),
    choices: normChoices(choices),
    note: String(note || "").trim(),
  };
  if (dup >= 0) lines.splice(dup, 1);
  return withContent(state, { lines });
}

export function removeLine(state, lineKey) {
  return withContent(state, {
    lines: (state.lines || []).filter((l) => l.lineKey !== lineKey),
  });
}

/* ---------------- reconcile + totals ---------------- */

/**
 * ตัดบรรทัดที่ใช้ไม่ได้แล้วออก:
 *   - เมนูหายไปจาก DTO
 *   - เมนูหมดวันนี้
 *   - เมนูเป็นของร้านอื่น (เพราะ menus ที่ส่งมาเป็นของร้านเดียว)
 * คืน { state, removed } เพื่อให้หน้าจอขึ้นข้อความแจ้งได้
 */
export function reconcile(state, menus) {
  const byId = new Map((menus || []).map((m) => [String(m.id), m]));
  const kept = [];
  let removed = 0;

  for (const l of state.lines || []) {
    const m = byId.get(String(l.menuId));
    if (!m || m.unavailableToday || m.price === null || m.price === undefined) {
      removed += 1;
      continue;
    }
    kept.push(l);
  }

  if (removed === 0) return { state, removed };
  return { state: withContent(state, { lines: kept }), removed };
}

/** ชื่อตัวเลือกที่เลือกไว้ เรียงตามกลุ่มและตัวเลือกใน DTO */
export function choiceNamesOf(line, menu) {
  if (!menu) return [];
  const picked = new Map(
    (line.choices || []).map((g) => [String(g.groupId), new Set((g.choiceIds || []).map(String))]),
  );
  const names = [];
  for (const group of menu.optionGroups || []) {
    const ids = picked.get(String(group.id));
    if (!ids) continue;
    for (const c of group.choices || []) {
      if (ids.has(String(c.id))) names.push(c.name);
    }
  }
  return names;
}

/** ราคาต่อหน่วยของบรรทัด = ราคาเมนู + priceDelta ของตัวเลือกที่เลือก */
export function unitPriceOf(line, menu) {
  if (!menu) return 0;
  let price = Number(menu.price) || 0;

  for (const g of line.choices || []) {
    const group = (menu.optionGroups || []).find(
      (x) => String(x.id) === String(g.groupId),
    );
    if (!group) continue;
    for (const cid of g.choiceIds || []) {
      const choice = (group.choices || []).find(
        (c) => String(c.id) === String(cid),
      );
      if (choice) price += Number(choice.priceDelta) || 0;
    }
  }
  return price;
}

export function cartTotals(state, menus) {
  const byId = new Map((menus || []).map((m) => [String(m.id), m]));
  let count = 0;
  let total = 0;

  for (const l of state.lines || []) {
    const m = byId.get(String(l.menuId));
    if (!m) continue;
    count += l.qty || 0;
    total += unitPriceOf(l, m) * (l.qty || 0);
  }
  return { count, total };
}

/**
 * OS-3: ตัวเลือกของบรรทัดยังใช้กับเมนู DTO ปัจจุบันได้ไหม (กติกาเดียวกับ submit)
 * คืนข้อความ error ของกลุ่มแรกที่ไม่ผ่าน หรือ "" ถ้าผ่าน
 *   ตัวเลือกที่หายไป/ถูกซ่อน · บังคับแต่ไม่ได้เลือก · เลือกข้อเดียวแต่มีหลายข้อ · min/max
 */
export function lineOptionError(line, menu) {
  if (!menu) return "";
  const picked = new Map(
    (line?.choices || []).map((g) => [String(g.groupId), (g.choiceIds || []).map(String)]),
  );
  for (const group of menu.optionGroups || []) {
    const ids = picked.get(String(group.id)) || [];
    const known = new Set((group.choices || []).map((c) => String(c.id)));
    if (ids.some((id) => !known.has(id))) return `ตัวเลือกใน "${group.name}" มีการเปลี่ยนแปลง กรุณาเลือกใหม่`;
    if (group.required && ids.length < 1) return `กรุณาเลือก "${group.name}"`;
    if (group.selectType !== "multi" && ids.length > 1) return `"${group.name}" เลือกได้ข้อเดียว`;
    const err = selectionCountError(group, ids.length);
    if (err) return err.message;
  }
  return "";
}

/* ---------------- MS-1: เพดานจำนวนต่อเมนู ---------------- */

// ข้อความเดียวเมื่อกด "+" ตอนถึงเพดาน — ไม่บอกจำนวนที่เหลือ
export const MENU_CAP_MESSAGE = "เมนูนี้สั่งเพิ่มได้ไม่เกินจำนวนนี้แล้ว";

/** เพดานจำนวนรวมของเมนูนี้ในตะกร้า (ทุกบรรทัด) จาก DTO — ไม่มีค่า = MAX_QTY */
export function menuCap(menu) {
  const n = Number(menu?.maxQty);
  return Number.isInteger(n) && n >= 0 ? Math.min(n, MAX_QTY) : MAX_QTY;
}

/** จำนวนรวมของเมนูนี้ในตะกร้า (ทุกบรรทัด) — exceptLineKey = ไม่นับบรรทัดที่กำลังแก้ */
export function menuQtyInCart(state, menuId, exceptLineKey = "") {
  return (state?.lines || []).reduce(
    (s, l) =>
      String(l.menuId) === String(menuId) && l.lineKey !== exceptLineKey ? s + (l.qty || 0) : s,
    0,
  );
}

/** ยังเพิ่มเมนูนี้ได้อีกกี่ชิ้น (ไม่ติดลบ) */
export function menuRoom(state, menu, exceptLineKey = "") {
  if (!menu) return 0;
  return Math.max(0, menuCap(menu) - menuQtyInCart(state, menu.id, exceptLineKey));
}

/** เมนูนี้กด "+" เพิ่มเลยได้ไหม (ไม่มีกลุ่มตัวเลือกที่บังคับ และยังไม่ถึงเพดาน) */
export function canQuickAdd(menu, inCartQty = 0) {
  if (!menu) return false;
  if (menu.unavailableToday) return false;
  if ((Number(inCartQty) || 0) >= menuCap(menu)) return false;
  return !(menu.optionGroups || []).some((g) => g.required);
}
