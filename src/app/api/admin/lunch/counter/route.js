// src/app/api/admin/lunch/counter/route.js
// GET ?q= -> { dayYMD, items, awaitingReturn }
// หน้า Counter: ค้นหาออเดอร์วันนี้ (ชื่อ / ชื่อเล่น / รหัสคูปอง) + รายการรอรับคูปองคืน
import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongoose";

import CouponStockCode from "@/models/CouponStockCode";
import { requirePerm } from "@/lib/adminAuth.server";
import { PERM } from "@/lib/acl";
import { computeStatus } from "@/lib/lunchOrders.server";
import {
  searchCounterOrders,
  listAwaitingReturn,
  lunchAdminErrorBody,
} from "@/lib/lunchAdmin.server";
import { lunchNow } from "@/lib/lunchClock.server";
import { getOrderCouponSource } from "@/lib/lunchCouponSource";
import { isStockCodeExpired } from "@/lib/couponStockCode";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(req) {
  try {
    await requirePerm(PERM.FOOD_READ);
    await dbConnect();

    const { searchParams } = new URL(req.url);
    const now = lunchNow();
    const [{ dayYMD, orders }, awaitingReturn] = await Promise.all([
      searchCounterOrders({ q: searchParams.get("q"), now }),
      listAwaitingReturn(),
    ]);

    const stockIds = orders.map((o) => o.stockCodeId).filter(Boolean);
    const stockDocs = stockIds.length
      ? await CouponStockCode.find({ _id: { $in: stockIds } }).select("status expiresYMD").lean()
      : [];
    const stockById = new Map(stockDocs.map((d) => [String(d._id), d]));

    const items = orders.map((o) => {
      const code = o.stockCodeId ? stockById.get(String(o.stockCodeId)) : null;
      return {
        orderId: String(o._id),
        classId: String(o.classId),
        studentId: String(o.studentId),
        dayYMD: o.dayYMD,
        name: o.holderName || "",
        nickname: o.nickname || "",
        className: o.courseName || "",
        room: o.roomName || "",
        restaurantName: o.restaurantName || "",
        status: computeStatus(o, now),
        couponCode: o.couponCode || "",
        // ยังไม่ยืนยัน = "" · ยืนยันแล้วตัดสินจากออเดอร์ (ร้าน stock ออก e-coupon แทนได้)
        couponSource: o.couponCode ? getOrderCouponSource(o) : "",
        couponVoided: !!o.couponVoidedAt,
        stockStatus: code?.status || "",
        // R3: เตือนเท่านั้น ไม่กันการส่งมอบ
        stockCodeExpired: code?.status === "assigned" && isStockCodeExpired(code, now),
        handedOutAt: o.handedOutAt || null,
        handedOutBy: o.handedOutBy || "",
        deadlineAt: o.deadlineAt || null,
      };
    });

    return NextResponse.json({ dayYMD, items, awaitingReturn }, { headers: NO_STORE });
  } catch (err) {
    const { status, body } = lunchAdminErrorBody(err);
    return NextResponse.json(body, { status, headers: NO_STORE });
  }
}
