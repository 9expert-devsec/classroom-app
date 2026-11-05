// src/app/api/admin/food/coupon-stock/route.js
// GET รายการคูปอง stock แบบแบ่งหน้า
import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongoose";
import mongoose from "mongoose";
import CouponStockCode from "@/models/CouponStockCode";
import CouponStockLot, { lotNameKey } from "@/models/CouponStockLot";
import { classifyStockCodes, findExpiredStaleIds, notCollectedHistory } from "@/lib/couponStockLots.server";
import {
  isStockCodeExpired,
  stockExpiredFilter,
  stockExpiryState,
  stockNotExpiredFilter,
} from "@/lib/couponStockCode";

import { requirePerm } from "@/lib/adminAuth.server";
import { PERM } from "@/lib/acl";
import { normalizeStockCode } from "@/lib/couponStock.server";
import { toBkkYMD } from "@/lib/lunchConfig";
import { addDaysYMD_BKK } from "@/lib/classDates";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;
const PAGE_SIZE_OPTIONS = [10, 20, 50];
const NO_BATCH = "__none__";

function jsonError(message, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

// escape ก่อนยัดเข้า regex กัน input แปลก ๆ ทำ query พัง
function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// GET /api/admin/food/coupon-stock?restaurantId=&status=&lotId=&batch=&expiresYMD=&expiry=&q=&sort=&page=1&pageSize=50
//   lotId              : R5-2 ทุกใบในล็อต (batch+expiresYMD ที่ตรงกับล็อตก็แปลงเป็น lotId ให้)
//   batch=__none__     : เฉพาะใบที่ไม่ระบุล็อต
//   expiry=soon        : พร้อมใช้และหมดอายุภายใน 7 วัน
//   expiry=expired     : หมดอายุแล้ว (เหมือน status=expired เมื่อไม่ระบุ status)
//   status=expired     : สถานะคำนวณตอนอ่าน (R3) — พร้อมใช้ / ไม่มารับ ที่เลยวันหมดอายุ
//                        status=available / assigned จึงไม่รวมรหัสกลุ่มนี้
//   sort=expires_asc | expires_desc (ไม่ส่ง = นำเข้าล่าสุดก่อน)
export async function GET(req) {
  try {
    await requirePerm(PERM.FOOD_READ);
    await dbConnect();

    const { searchParams } = new URL(req.url);
    const restaurantId = String(searchParams.get("restaurantId") || "").trim();
    if (!restaurantId) return jsonError("กรุณาระบุร้านอาหาร", 400);

    const status = String(searchParams.get("status") || "").trim();
    const batch = String(searchParams.get("batch") || "").trim();
    const lotExpiresYMD = String(searchParams.get("expiresYMD") || "").trim();
    const expiry = String(searchParams.get("expiry") || "").trim();
    const sort = String(searchParams.get("sort") || "").trim();
    const q = String(searchParams.get("q") || "").trim();
    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const askedSize = Number(searchParams.get("pageSize") || PAGE_SIZE);
    const pageSize = PAGE_SIZE_OPTIONS.includes(askedSize) ? askedSize : PAGE_SIZE;

    const now = new Date();
    const filter = { restaurant: restaurantId };
    const and = [];
    const listExpired = status === "expired" || (expiry === "expired" && !status);
    if (status && !listExpired) filter.status = status;
    if (status === "available") and.push(stockNotExpiredFilter(now));
    if (listExpired || status === "assigned") {
      const expiredStaleIds = await findExpiredStaleIds({ restaurant: restaurantId }, now);
      and.push(
        listExpired
          ? { $or: [{ status: "available", ...stockExpiredFilter(now) }, { _id: { $in: expiredStaleIds } }] }
          : { _id: { $nin: expiredStaleIds } },
      );
    }

    // R5-2: เลือกล็อตด้วย lotId — หรือ batch+expiresYMD (การ์ดล็อตเดิม) ที่ตรงกับเอกสารล็อต
    // รหัสในล็อตเดียวกันอาจมีวันหมดอายุต่างกันหลังแก้ล็อต (ใบที่ใช้แล้วคงค่าเดิม) จึงต้องกรองด้วย lotId
    let lot = null;
    const lotIdParam = String(searchParams.get("lotId") || "").trim();
    if (lotIdParam && mongoose.isValidObjectId(lotIdParam)) {
      lot = await CouponStockLot.findOne({ _id: lotIdParam, restaurant: restaurantId }).select("_id").lean();
      if (!lot) return jsonError("ไม่พบล็อต", 404);
    } else if (batch && lotExpiresYMD && mongoose.isValidObjectId(restaurantId)) {
      const nameKey = batch === NO_BATCH ? "" : lotNameKey(batch);
      lot = await CouponStockLot.findOne({ restaurant: restaurantId, nameKey, expiresYMD: lotExpiresYMD })
        .select("_id")
        .lean();
    }

    // R5-3d: ?lotId=…&stale=1 (หรือ &codeId=…) — รายการค้างจองของล็อตสำหรับหน้าต่าง "รับคืนคูปองค้างจอง"
    //        ไม่แบ่งหน้า (ล็อตเล็ก) · มีวันเรียน + ข้อมูลผู้เรียนจากออเดอร์
    if (searchParams.get("stale") === "1") {
      if (!lot) return jsonError("กรุณาระบุล็อต", 400);
      const codeIdParam = String(searchParams.get("codeId") || "").trim();
      const codeFilter = { lotId: lot._id, status: "assigned" };
      if (codeIdParam && mongoose.isValidObjectId(codeIdParam)) codeFilter._id = codeIdParam;
      const codes = await CouponStockCode.find(codeFilter).select("_id code status orderId expiresYMD").sort({ code: 1 }).lean();
      const info = await classifyStockCodes(codes, toBkkYMD(new Date()));
      const items = codes
        .map((c) => ({ c, i: info.get(String(c._id)) }))
        // เลยวันหมดอายุแล้วรับคืนเข้าคลังไม่ได้ (R3)
        .filter(({ c, i }) => i?.staleAssigned && !isStockCodeExpired(c))
        .map(({ c, i }) => ({
          _id: String(c._id),
          code: c.code,
          expiresYMD: c.expiresYMD,
          dayYMD: i.dayYMD,
          orderId: i.orderId,
          holderName: i.learner?.holderName || "",
          nickname: i.learner?.nickname || "",
          courseName: i.learner?.courseName || "",
          roomName: i.learner?.roomName || "",
        }))
        .sort((a, b) => a.dayYMD.localeCompare(b.dayYMD) || a.code.localeCompare(b.code));
      return NextResponse.json({ ok: true, items, total: items.length });
    }

    // ระบุ lotId แล้วจะไม่กรองด้วยวันหมดอายุของล็อตอีก (expiry=soon/expired ยังกรองได้)
    let lotExpiryFilter = lotExpiresYMD;
    if (lot) {
      filter.lotId = lot._id;
      lotExpiryFilter = "";
    } else {
      if (batch === NO_BATCH) filter.importBatch = { $in: ["", null] };
      else if (batch) filter.importBatch = batch;
      if (lotExpiresYMD) filter.expiresYMD = lotExpiresYMD;
    }

    if (expiry === "soon" || expiry === "expired") {
      const today = toBkkYMD(new Date());
      // หมดอายุ / ใกล้หมดอายุ มีความหมายเฉพาะใบที่ยังไม่ได้ใช้
      if (!status && !listExpired) filter.status = "available";
      const range =
        expiry === "expired"
          ? { $lt: today }
          : { $gte: today, $lte: addDaysYMD_BKK(today, 7) };
      filter.expiresYMD = lotExpiryFilter
        ? { $eq: lotExpiryFilter, ...range }
        : range;
    }

    if (q) {
      // รหัส: ผู้ใช้อาจพิมพ์มาแบบมีช่องว่าง/ตัวเล็ก — ล็อต/หมายเหตุ: ค้นแบบไม่สนตัวพิมพ์
      const loose = { $regex: escapeRegex(q), $options: "i" };
      const or = [{ importBatch: loose }, { note: loose }];
      const code = normalizeStockCode(q);
      if (code) or.unshift({ code: { $regex: escapeRegex(code) } });
      filter.$or = or;
    }

    if (and.length) filter.$and = and;

    const sortSpec =
      sort === "expires_asc"
        ? { expiresYMD: 1, code: 1, _id: 1 }
        : sort === "expires_desc"
          ? { expiresYMD: -1, code: 1, _id: 1 }
          : { createdAt: -1, _id: -1 };

    const [items, total] = await Promise.all([
      CouponStockCode.find(filter)
        .sort(sortSpec)
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      CouponStockCode.countDocuments(filter),
    ]);

    // R5-2: สถานะล็อตของแต่ละใบ (เพิ่ม field — ของเดิมไม่เปลี่ยน)
    const lotIds = [...new Set(items.map((it) => String(it.lotId || "")).filter(Boolean))];
    const lotStatus = new Map(
      (lotIds.length
        ? await CouponStockLot.find({ _id: { $in: lotIds } }).select("_id status").lean()
        : []
      ).map((l) => [String(l._id), l.status]),
    );
    for (const it of items) it.lotStatus = lotStatus.get(String(it.lotId || "")) || "";

    // R5-3d: ใบจองที่วันเรียนผ่านไปแล้ว (ค้างจอง) — ให้ตารางแสดงป้าย + ปุ่มรับคืน
    const assignedItems = items.filter((it) => it.status === "assigned");
    const info = assignedItems.length ? await classifyStockCodes(assignedItems, toBkkYMD(now)) : new Map();

    // R3: expired = แสดงเป็น "หมดอายุ" (ไม่ใช่ "ไม่มารับ" จึงรับคืนไม่ได้) · expiryWarning = รอส่งมอบ + ป้ายเตือน
    const released = await notCollectedHistory(
      items.filter((it) => it.status === "available" && isStockCodeExpired(it, now)).map((it) => it._id),
    );
    for (const it of items) {
      const i = info.get(String(it._id));
      const state = stockExpiryState(it, { staleAssigned: !!i?.staleAssigned, now });
      it.expired = state === "expired";
      it.expiryWarning = state === "warning";
      if (it.status === "assigned") it.staleAssigned = !!i?.staleAssigned && !it.expired;
      if (it.expired) {
        it.bookingHistory =
          released.get(String(it._id)) ||
          (i?.staleAssigned
            ? { name: i.learner?.holderName || i.learner?.nickname || "", dayYMD: i.dayYMD }
            : null);
      }
    }

    return NextResponse.json({
      ok: true,
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (e) {
    return jsonError(e?.message || "Server error", e?.status || 500);
  }
}
