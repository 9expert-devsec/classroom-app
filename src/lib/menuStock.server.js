// src/lib/menuStock.server.js
//
// MS-1: จำนวนเมนูต่อวันของร้านคูปอง (MenuDailyStock) — ทุกการเปลี่ยน used ต้องผ่านที่นี่
//
//   ไม่มีเอกสาร  = ขายได้ไม่จำกัด
//   limit = 0   = หมดวันนี้
//   used        = sum(lines.qty) ของออเดอร์ "ordered" ของร้าน+วันนั้น (เมนูเดียวกันอยู่ได้หลายบรรทัด)
//
// แบบเดียวกับ couponStock.server.js: ไม่อ่านแล้วค่อยเขียนโดยไม่มี filter กันไว้
// ทุกฟังก์ชันรับ { session } เพื่ออยู่ใน transaction เดียวกับออเดอร์
//   จอง  : submitLunchOrder (mode "order") — conditional $inc, ไม่พอ = ทั้ง transaction ถูกยกเลิก
//   คืน  : cancelLunchOrder (ใบที่เป็น "ordered") — ครอบทั้ง admin cancel / cancelCoupon / cancelForEdit / reassign
//   ซ่อม : recomputeMenuStock — คำนวณ used ใหม่จากออเดอร์จริง (ใช้ตอนแอดมินเพิ่ม/แก้ limit ด้วย)

import mongoose from "mongoose";

import MenuDailyStock from "@/models/MenuDailyStock";
import LunchOrder from "@/models/LunchOrder";
import { LUNCH_LINE_MAX_QTY } from "@/lib/lunchConfig";

const MAX_QTY = LUNCH_LINE_MAX_QTY;

function idStr(x) {
  return x ? String(x._id || x) : "";
}

function toObjectId(x) {
  const s = idStr(x);
  return mongoose.Types.ObjectId.isValid(s) ? new mongoose.Types.ObjectId(s) : null;
}

function withSession(query, session) {
  return session ? query.session(session) : query;
}

/** Map menuId -> qty รวมทุกบรรทัด (บรรทัดที่ไม่มี menuId / qty ไม่ใช่จำนวนบวก ไม่นับ) */
export function sumQtyByMenu(lines) {
  const map = new Map();
  for (const l of Array.isArray(lines) ? lines : []) {
    const id = idStr(l?.menuId);
    const qty = Number(l?.qty);
    if (!id || !Number.isFinite(qty) || qty <= 0) continue;
    map.set(id, (map.get(id) || 0) + Math.floor(qty));
  }
  return map;
}

/** Map menuId -> { _id, limit, used } ของร้าน+วันนั้น (menuIds = จำกัดเฉพาะเมนูเหล่านี้) */
export async function loadDayStock(restaurantId, dayYMD, { session = null, menuIds = null } = {}) {
  const restaurant = toObjectId(restaurantId);
  const ymd = String(dayYMD || "").slice(0, 10);
  if (!restaurant || !ymd) return new Map();

  const filter = { restaurant, dayYMD: ymd };
  if (Array.isArray(menuIds)) {
    filter.menu = { $in: menuIds.map(toObjectId).filter(Boolean) };
  }

  const docs = await withSession(
    MenuDailyStock.find(filter).select("_id menu limit used").lean(),
    session,
  );
  return new Map(
    docs.map((d) => [
      idStr(d.menu),
      { _id: d._id, limit: Number(d.limit) || 0, used: Number(d.used) || 0 },
    ]),
  );
}

/**
 * จองจำนวนของทุกเมนูในออเดอร์ — เรียกใน transaction ของ submit เท่านั้น
 * เฉพาะเมนูที่มีเอกสาร (เรียงตาม menuId เพื่อให้ลำดับการเขียนเหมือนกันทุกคำขอ)
 * คืน { ok: true } หรือ { ok: false, menuId } (เมนูแรกที่เหลือไม่พอ — ผู้เรียกต้อง abort ทั้ง transaction)
 * ชนกันพร้อมกัน = WriteConflict -> withTransaction ลองใหม่เอง แล้ว filter ด้านล่างตัดสินใหม่
 */
export async function reserveMenuStock({ restaurantId, dayYMD, lines, session = null }) {
  const want = sumQtyByMenu(lines);
  if (want.size === 0) return { ok: true };

  const stock = await loadDayStock(restaurantId, dayYMD, { session, menuIds: [...want.keys()] });
  const ids = [...want.keys()].filter((id) => stock.has(id)).sort();

  for (const menuId of ids) {
    const qty = want.get(menuId);
    const res = await MenuDailyStock.updateOne(
      {
        _id: stock.get(menuId)._id,
        $expr: { $lte: [{ $add: ["$used", qty] }, "$limit"] },
      },
      { $inc: { used: qty } },
      session ? { session } : {},
    );
    if (res.matchedCount === 0) return { ok: false, menuId };
  }
  return { ok: true };
}

/**
 * คืนจำนวนเมื่อยกเลิกใบที่ "ordered" — เมนูที่ไม่มีเอกสาร (ไม่จำกัด / ถูกเอาออกแล้ว) ไม่ต้องทำอะไร
 * used ไม่ติดลบ (แอดมินอาจลบแล้วเพิ่มใหม่ระหว่างวัน — recompute ตั้ง used จากออเดอร์จริงแล้ว)
 */
export async function releaseMenuStock({ restaurantId, dayYMD, lines, session = null }) {
  const give = sumQtyByMenu(lines);
  const restaurant = toObjectId(restaurantId);
  const ymd = String(dayYMD || "").slice(0, 10);
  if (give.size === 0 || !restaurant || !ymd) return;

  for (const menuId of [...give.keys()].sort()) {
    const menu = toObjectId(menuId);
    if (!menu) continue;
    await MenuDailyStock.updateOne(
      { restaurant, menu, dayYMD: ymd },
      [{ $set: { used: { $max: [0, { $subtract: ["$used", give.get(menuId)] }] } } }],
      { updatePipeline: true, ...(session ? { session } : {}) },
    );
  }
}

/**
 * Map menuId -> qty ที่สั่งแล้ว (ออเดอร์ "ordered" ของร้าน+วันนั้น) — menuIds = จำกัดเฉพาะเมนูเหล่านี้
 * at_shop ไม่มีรายการอาหาร / cancelled ไม่นับ
 */
export async function orderedQtyByMenu(restaurantId, dayYMD, { session = null, menuIds = null } = {}) {
  const restaurant = toObjectId(restaurantId);
  const ymd = String(dayYMD || "").slice(0, 10);
  if (!restaurant || !ymd) return new Map();

  const pipeline = [
    { $match: { restaurantId: restaurant, dayYMD: ymd, status: "ordered" } },
    { $unwind: "$lines" },
  ];
  if (Array.isArray(menuIds)) {
    pipeline.push({
      $match: { "lines.menuId": { $in: menuIds.map(toObjectId).filter(Boolean) } },
    });
  }
  pipeline.push({ $group: { _id: "$lines.menuId", qty: { $sum: "$lines.qty" } } });

  const agg = LunchOrder.aggregate(pipeline);
  if (session) agg.session(session);
  const rows = await agg;
  return new Map(rows.filter((r) => r._id).map((r) => [idStr(r._id), Number(r.qty) || 0]));
}

/**
 * ซ่อม: used = จำนวนที่สั่งแล้วจริง ของเมนูที่มีเอกสาร (menuIds = เฉพาะเมนูเหล่านี้)
 * คืน Map menuId -> used ใหม่
 */
export async function recomputeMenuStock({ restaurantId, dayYMD, menuIds = null, session = null }) {
  const stock = await loadDayStock(restaurantId, dayYMD, { session, menuIds });
  if (stock.size === 0) return new Map();

  const ids = [...stock.keys()].sort();
  const ordered = await orderedQtyByMenu(restaurantId, dayYMD, { session, menuIds: ids });

  const out = new Map();
  for (const menuId of ids) {
    const used = ordered.get(menuId) || 0;
    out.set(menuId, used);
    if (stock.get(menuId).used === used) continue;
    await MenuDailyStock.updateOne(
      { _id: stock.get(menuId)._id },
      { $set: { used } },
      session ? { session } : {},
    );
  }
  return out;
}

/**
 * สิ่งที่ผู้เรียนเห็น (ห้ามส่ง limit / used / จำนวนที่เหลือออกไป)
 *   maxQty = เพดานจำนวนรวมของเมนูนี้ในตะกร้า (ทุกบรรทัด)
 */
export function menuAvailability(stock) {
  if (!stock) return { unavailableToday: false, maxQty: MAX_QTY };
  const left = (Number(stock.limit) || 0) - (Number(stock.used) || 0);
  return {
    unavailableToday: left <= 0,
    maxQty: Math.min(MAX_QTY, Math.max(0, left)),
  };
}
