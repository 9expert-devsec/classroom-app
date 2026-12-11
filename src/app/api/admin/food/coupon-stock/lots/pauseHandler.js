// src/app/api/admin/food/coupon-stock/lots/pauseHandler.js
// ตัวจัดการร่วมของ /lots/pause และ /lots/resume (ไฟล์นี้ไม่ใช่ route)
// ปิดชั่วคราว / เปิดใช้งานล็อต — ไม่แตะรหัส แค่สถานะล็อต · audit 1 รายการต่อครั้ง
import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongoose";

import { requirePerm } from "@/lib/adminAuth.server";
import { PERM } from "@/lib/acl";
import { writeAuditLog } from "@/lib/auditLog.server";
import { setLotPaused, lotErrorResponse } from "@/lib/couponStockLots.server";

async function safeAudit(payload) {
  try {
    await writeAuditLog(payload);
  } catch (e) {
    console.error("writeAuditLog failed:", e);
  }
}

// POST { lotId } -> { ok, lot, status, available, availableNotExpired }
export async function handleLotPause(req, paused) {
  try {
    const ctx = await requirePerm(PERM.FOOD_WRITE);
    await dbConnect();

    const body = await req.json().catch(() => ({}));
    const by = ctx?.user?.name || ctx?.user?.username || "";
    const out = await setLotPaused({ lotId: String(body?.lotId || "").trim(), paused, by });

    await safeAudit({
      ctx,
      req,
      action: "update",
      entityType: "coupon_stock_lot",
      entityId: out.lot._id,
      entityLabel: out.lot.name || "(ไม่ระบุล็อต)",
      before: out.before,
      after: out.after,
      meta: {
        stockAction: paused ? "lot_pause" : "lot_resume",
        restaurantId: out.lot.restaurant,
        // pause = จำนวนรหัสว่างที่ถูกระงับ · resume = จำนวนที่ปล่อยกลับมาหยิบได้
        [paused ? "blockedAvailable" : "releasedAvailable"]: out.available,
        [paused ? "blockedAvailableNotExpired" : "releasedAvailableNotExpired"]: out.availableNotExpired,
      },
    });

    return NextResponse.json({
      ok: true,
      lot: out.lot,
      status: out.after.status,
      available: out.available,
      availableNotExpired: out.availableNotExpired,
    });
  } catch (e) {
    return lotErrorResponse(e);
  }
}
