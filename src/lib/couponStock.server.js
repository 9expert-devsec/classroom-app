// src/lib/couponStock.server.js
//
// วงจรชีวิตของคูปองกระดาษ (stock) ทุกการเปลี่ยนสถานะต้องผ่านที่นี่
//
//   available --assign--> assigned --handOut--> handed_out
//        ^                    |                      |
//        |                    | release              | release
//        +--------------------+                      v
//        +------------ confirmReturn ---------- awaiting_return
//
// ทุกฟังก์ชันเป็น conditional atomic update (ใส่สถานะเดิมไว้ใน filter)
// ห้ามอ่านมาก่อนแล้วค่อยเขียน เพราะสองคนกดพร้อมกันจะได้ใบเดียวกัน

import CouponStockCode from "@/models/CouponStockCode";
import { returnCodeToStock, pausedLotIds } from "@/lib/couponStockLots.server";
import { stockNotExpiredFilter } from "@/lib/couponStockCode";
import { lunchNow } from "@/lib/lunchClock.server";

/* ---------------- code normalisation ---------------- */

// ย้ายไป couponStockCode.js เพื่อให้หน้า import ฝั่ง client ใช้กติกาเดียวกัน
export {
  normalizeStockCode,
  STOCK_CODE_REGEX,
  isValidStockCode,
} from "@/lib/couponStockCode";

/* ---------------- errors ---------------- */

export class CouponStockError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.name = "CouponStockError";
    this.status = status;
  }
}

/* ---------------- read ---------------- */

// เงื่อนไขเดียวของ "ใบที่หยิบได้" — countAvailable กับ assignCode ต้องตรงกันเสมอ
//   available + ยังไม่หมดอายุถึงวันนั้น + ไม่อยู่ในล็อตที่ "ปิดชั่วคราว" (pausedLotIds)
//   รหัสที่ไม่มี lotId ไม่ถือว่าปิด ($nin ผ่าน null)
// session: อ่านรายการล็อตที่ปิดด้วย snapshot เดียวกับ transaction ของ assignCode
async function pickableFilter(restaurantId, dayYMD, { session = null } = {}) {
  const paused = await pausedLotIds(restaurantId, { session });
  return {
    restaurant: restaurantId,
    status: "available",
    ...stockNotExpiredFilter(lunchNow(), dayYMD),
    ...(paused.length ? { lotId: { $nin: paused } } : {}),
  };
}

/** จำนวนคูปองที่ยังใช้ได้จริงของร้านนั้น ณ วันนั้น (ยังไม่หมดอายุ · ไม่นับล็อตที่ปิดชั่วคราว) */
export async function countAvailable(restaurantId, dayYMD) {
  if (!restaurantId) return 0;
  return CouponStockCode.countDocuments(await pickableFilter(restaurantId, dayYMD));
}

/* ---------------- lifecycle ---------------- */

/**
 * จองคูปอง 1 ใบให้ออเดอร์ — atomic ครั้งเดียว
 * เรียงตามวันหมดอายุก่อน (ใบที่ใกล้หมดอายุถูกใช้ก่อน) แล้วค่อยตามลำดับที่ import
 * คืน null = ของหมด (ไม่ throw เพราะเป็นเคสปกติที่ caller ต้องจัดการ)
 */
export async function assignCode({ restaurantId, dayYMD, orderId, session }) {
  if (!restaurantId) return null;

  const opts = {
    sort: { expiresYMD: 1, createdAt: 1 },
    returnDocument: "after",
    new: true,
  };
  if (session) opts.session = session;

  return CouponStockCode.findOneAndUpdate(
    await pickableFilter(restaurantId, dayYMD, { session }),
    {
      $set: {
        status: "assigned",
        orderId: orderId || null,
        assignedAt: new Date(),
      },
    },
    opts,
  ).lean();
}

/**
 * assigned -> handed_out (Counter ยื่นคูปองให้ผู้เรียนแล้ว)
 * P4b: รับ session/at เพิ่ม (optional) เพื่อให้อยู่ใน transaction เดียวกับออเดอร์
 */
export async function markHandedOut(codeId, { session, at } = {}) {
  const doc = await CouponStockCode.findOneAndUpdate(
    { _id: codeId, status: "assigned" },
    { $set: { status: "handed_out", handedOutAt: at ? new Date(at) : new Date() } },
    session ? { new: true, session } : { new: true },
  ).lean();

  if (!doc) {
    throw new CouponStockError(
      "เปลี่ยนสถานะไม่ได้ (คูปองนี้ไม่ได้อยู่ในสถานะ 'รอส่งมอบ')",
    );
  }
  return doc;
}

/**
 * ยกเลิกออเดอร์:
 *   assigned   -> available      (ยังไม่ได้ยื่น คืนเข้าคลังได้เลย · ล็อตถูกยกเลิก -> void)
 *   handed_out -> awaiting_return (ยื่นไปแล้ว ต้องตามเก็บกระดาษคืน)
 * P4a: รับ session เพิ่ม (optional) เพื่อให้อยู่ใน transaction เดียวกับการยกเลิกออเดอร์
 */
export async function releaseCode(codeId, { session } = {}) {
  const opts = session ? { new: true, session } : { new: true };

  // R5-2: กลับเข้าคลังผ่าน returnCodeToStock — ล็อตถูกยกเลิก = void, ไม่งั้นได้ค่าล็อตล่าสุด
  const back = await returnCodeToStock(codeId, {
    fromStatus: "assigned",
    set: { orderId: null, assignedAt: null },
    session,
  });
  if (back) return back;

  const pending = await CouponStockCode.findOneAndUpdate(
    { _id: codeId, status: "handed_out" },
    { $set: { status: "awaiting_return" } }, // คง orderId ไว้เพื่อตามของ
    opts,
  ).lean();
  if (pending) return pending;

  throw new CouponStockError(
    "คืนคูปองไม่ได้ (สถานะปัจจุบันไม่ใช่ 'รอส่งมอบ' หรือ 'ส่งมอบแล้ว')",
  );
}

/** awaiting_return -> available (ได้กระดาษคืนมาแล้ว) · ล็อตถูกยกเลิก -> void */
export async function confirmReturn(codeId, { session } = {}) {
  // R5-2: ผ่าน returnCodeToStock เหมือน releaseCode (ไม่ส่ง session = เปิด transaction เอง)
  const doc = await returnCodeToStock(codeId, {
    fromStatus: "awaiting_return",
    set: { orderId: null, assignedAt: null, returnedAt: new Date() },
    session,
  });

  if (!doc) {
    throw new CouponStockError(
      "ยืนยันรับคืนไม่ได้ (คูปองนี้ไม่ได้อยู่ในสถานะ 'รอคืน')",
    );
  }
  return doc;
}

/** available -> void (ตัดออกจากคลัง) */
export async function voidCode(codeId, reason) {
  const r = String(reason || "").trim();
  if (!r) throw new CouponStockError("กรุณาระบุเหตุผลในการยกเลิก", 400);

  const doc = await CouponStockCode.findOneAndUpdate(
    { _id: codeId, status: "available" },
    { $set: { status: "void", voidedAt: new Date(), voidReason: r } },
    { new: true },
  ).lean();

  if (!doc) {
    throw new CouponStockError(
      "ยกเลิกได้เฉพาะคูปองที่สถานะ 'พร้อมใช้' เท่านั้น",
    );
  }
  return doc;
}

/** void -> available */
export async function unvoidCode(codeId) {
  const doc = await CouponStockCode.findOneAndUpdate(
    { _id: codeId, status: "void" },
    { $set: { status: "available", voidedAt: null, voidReason: "" } },
    { new: true },
  ).lean();

  if (!doc) {
    throw new CouponStockError("คูปองนี้ไม่ได้อยู่ในสถานะ 'ยกเลิก'");
  }
  return doc;
}
