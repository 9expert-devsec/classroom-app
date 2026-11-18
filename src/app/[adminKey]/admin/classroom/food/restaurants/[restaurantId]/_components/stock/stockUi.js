// MS-1: helpers ของแท็บ "Stock วันนี้" + ชิปบนแท็บเมนู (client-side only)
import { safeJson } from "../menuUi";

export const STOCK_INPUT_MAX = 9999;

/** "YYYY-MM-DD" + n วัน (ปฏิทินล้วน ไม่ขึ้นกับ timezone ของเครื่อง) */
export function addDaysYMD(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "พ. 18 พ.ย. 69" */
export function formatDayTH(ymd) {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd || "";
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "2-digit",
  }).format(d);
}

/** ค่าในช่องจำนวน: จำนวนเต็ม 0..STOCK_INPUT_MAX เท่านั้น ("" / อื่น ๆ = null) */
export function parseLimit(v) {
  const s = String(v ?? "").trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n <= STOCK_INPUT_MAX ? n : null;
}

/**
 * สถานะของแถว (ลำดับสำคัญ): ปิดใช้งาน > หมดวันนี้ (limit 0) > เกิน > ครบจำนวนแล้ว > เหลือ N
 *   kind: "inactive" | "sold_out" | "over" | "full" | "left"
 */
export function stockStatus({ limit, used, isActive = true }) {
  const l = Number(limit) || 0;
  const u = Number(used) || 0;
  if (isActive === false) return { kind: "inactive", label: "ปิดใช้งาน" };
  if (l === 0) return { kind: "sold_out", label: "หมดวันนี้" };
  if (u > l) return { kind: "over", label: `เกิน ${u - l}`, n: u - l };
  if (u === l) return { kind: "full", label: "ครบจำนวนแล้ว" };
  return { kind: "left", label: `เหลือ ${l - u}`, n: l - u, ratio: u / l };
}

/** ชิปบนแท็บเมนู (วันนี้เท่านั้น) — null = ไม่จำกัด */
export function todayChip(row) {
  if (!row) return null;
  const l = Number(row.limit) || 0;
  const u = Number(row.used) || 0;
  if (l === 0) return { kind: "sold_out", label: "หมดวันนี้" };
  if (u > l) return { kind: "over", label: "เกิน" };
  if (u === l) return { kind: "full", label: "ครบจำนวนวันนี้" };
  return { kind: "left", label: `วันนี้ ${u}/${l}` };
}

export const CHIP_CLASS = {
  left: "bg-slate-100 text-slate-700",
  full: "bg-red-50 text-red-700 ring-1 ring-red-200",
  over: "bg-orange-100 text-orange-700",
  sold_out: "bg-red-600 text-white",
  inactive: "bg-slate-100 text-slate-500",
};

/** GET / PUT ของ /api/admin/food/restaurants/[id]/stock — โยน Error(ข้อความไทย) เมื่อไม่สำเร็จ */
export async function fetchStock(restaurantId, day) {
  const qs = day ? `?day=${encodeURIComponent(day)}` : "";
  const res = await fetch(`/api/admin/food/restaurants/${encodeURIComponent(restaurantId)}/stock${qs}`, {
    cache: "no-store",
  });
  const data = await safeJson(res);
  if (!res.ok || !data.ok || !Array.isArray(data.rows)) {
    throw new Error(data.error || "โหลดจำนวนเมนูต่อวันไม่สำเร็จ");
  }
  return data;
}

export async function saveStock(restaurantId, body) {
  const res = await fetch(`/api/admin/food/restaurants/${encodeURIComponent(restaurantId)}/stock`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await safeJson(res);
  if (!res.ok || !data.ok || !Array.isArray(data.rows)) {
    throw new Error(data.error || "บันทึกจำนวนเมนูต่อวันไม่สำเร็จ");
  }
  return data;
}
