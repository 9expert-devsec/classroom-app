// src/lib/couponStockCode.js
// กติกาของรหัสคูปอง stock ที่ต้องเหมือนกันทั้ง client (ตัวนับสด) และ server (import)
// ไฟล์นี้ใช้ได้ทั้ง client และ server — ห้าม import อะไรที่เป็น Node-only / model
import { toBkkYMD } from "@/lib/lunchConfig";

// ตัดช่องว่างทั้งหมด (รวมที่แปะมาจาก Excel) แล้วทำเป็นตัวใหญ่
export function normalizeStockCode(raw) {
  return String(raw ?? "")
    .replace(/\s+/g, "")
    .trim()
    .toUpperCase();
}

export const STOCK_CODE_REGEX = /^[A-Z0-9-]{4,40}$/;

export function isValidStockCode(raw) {
  return STOCK_CODE_REGEX.test(normalizeStockCode(raw));
}

/* ---------------- expiry (คำนวณตอนอ่าน ไม่เขียนลง DB) ---------------- */

// ใช้ได้ถึงสิ้นวันหมดอายุ: หมดอายุเมื่อ expiresYMD < วันนี้ เทียบเป็นวันที่ตามเวลาไทย ไม่ใช่ instant UTC
// ทุกที่ที่ตัดสินวันหมดอายุของรหัส stock ต้องผ่านชุดนี้ — แก้วันหมดอายุล็อตแล้วรหัสจึงกลับมาใช้ได้เอง

export function isStockCodeExpired(code, now = new Date()) {
  const ymd = code?.expiresYMD;
  return !!ymd && ymd < toBkkYMD(now);
}

/** Mongo filter: รหัสที่หมดอายุแล้ว */
export function stockExpiredFilter(now = new Date()) {
  return { expiresYMD: { $lt: toBkkYMD(now) } };
}

/** Mongo filter: รหัสที่ยังไม่หมดอายุ · dayYMD = ต้องใช้ได้ถึงวันนั้นด้วย (วันอบรมของออเดอร์) */
export function stockNotExpiredFilter(now = new Date(), dayYMD = "") {
  const today = toBkkYMD(now);
  const day = String(dayYMD || "").slice(0, 10);
  return { expiresYMD: { $gte: day > today ? day : today } };
}

/** aggregate expression: รหัสที่หมดอายุแล้ว */
export function stockExpiredExpr(now = new Date()) {
  return { $lt: ["$expiresYMD", toBkkYMD(now)] };
}

/**
 * สถานะหมดอายุของรหัสที่ยังไม่ได้ส่งมอบ (R3)
 *   "expired" : available / ไม่มารับ (staleAssigned) ที่เลยวันหมดอายุ -> แสดง "หมดอายุ"
 *   "warning" : รอส่งมอบ ที่เลยวันหมดอายุ -> คงสถานะเดิม + ป้ายเตือน
 *   ""        : ไม่เกี่ยว — ส่งมอบแล้ว / รอคืน / ยกเลิก ไม่ถูกเปลี่ยนป้ายตามวันหมดอายุ
 */
export function stockExpiryState(code, { staleAssigned = false, now = new Date() } = {}) {
  if (!isStockCodeExpired(code, now)) return "";
  if (code.status === "available") return "expired";
  if (code.status === "assigned") return staleAssigned ? "expired" : "warning";
  return "";
}

// มุมมองของล็อต (ลำดับตามแถบเลือก) — คำนวณตอนอ่าน ไม่มีการเก็บลง DB
export const STOCK_LOT_VIEWS = ["active", "expired", "closed"];

/**
 * ล็อตนี้อยู่มุมมองไหน — ตัวตัดสินเดียว ตามลำดับ:
 *   ล็อตถูกยกเลิก                                      -> closed  (ไม่ว่าจะเหลือรหัสอะไร)
 *   มีรหัสที่ยังต้องดูแล: พร้อมใช้ / รอส่งมอบ / ไม่มารับ / รอคืน  -> active
 *   เหลือรหัสที่หมดอายุ                                  -> expired
 *   นอกนั้น (ทุกใบจบแล้ว)                                -> closed
 *
 * counts = ตัวเลขของการ์ดล็อตจาก summary ซึ่งแยกหมดอายุด้วย stockExpiryState มาแล้ว:
 *   available = ยังไม่หมดอายุ · assigned = รอส่งมอบ (รวมที่เลยวันหมดอายุ) + ไม่มารับที่ยังไม่หมดอายุ
 *   expired   = พร้อมใช้ / ไม่มารับ ที่เลยวันหมดอายุ
 * จึงไม่ต้องเทียบวันที่ที่นี่อีก
 */
export function classifyLotView(lot, counts = lot) {
  if (lot?.lotStatus === "cancelled") return "closed";
  // ปิดชั่วคราว = แอดมินยังต้องตัดสินใจ (เปิดใช้งาน / ยกเลิก) -> อยู่ ใช้งานอยู่ เสมอ
  if (lot?.lotStatus === "paused") return "active";
  const live = (counts?.available || 0) + (counts?.assigned || 0) + (counts?.awaitingReturn || 0);
  if (live > 0) return "active";
  return (counts?.expired || 0) > 0 ? "expired" : "closed";
}

// จำนวนรหัสสูงสุดต่อการนำเข้า 1 ครั้ง
export const MAX_IMPORT_CODES = 2000;

export const MAX_IMPORT_NOTE = 500;

// แยกข้อความที่วางมาเป็นบรรทัด (ตัดบรรทัดว่างทิ้ง)
export function splitStockCodeLines(text) {
  return String(text || "")
    .split(/[\r\n,;\t]+/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/**
 * จัดกลุ่มทีละบรรทัดตามลำดับที่วางมา (ไม่แตะ DB)
 *   ok        : รูปแบบผ่าน และเป็นครั้งแรกที่เจอ
 *   duplicate : ซ้ำกันเองในข้อความที่วาง (ครั้งแรกนับเป็น ok)
 *   invalid   : รูปแบบไม่ผ่าน
 */
export function classifyLinesLocal(text) {
  const lines = splitStockCodeLines(text);
  const seen = new Set();
  const rows = lines.map((raw) => {
    const code = normalizeStockCode(raw);
    if (!STOCK_CODE_REGEX.test(code)) return { raw, code, result: "invalid" };
    if (seen.has(code)) return { raw, code, result: "duplicate" };
    seen.add(code);
    return { raw, code, result: "ok" };
  });
  return { lines, rows };
}
