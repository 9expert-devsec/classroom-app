// src/app/api/admin/food/restaurants/[id]/stock/route.js
//
// MS-1: จำนวนเมนูต่อวันของร้านคูปอง (MenuDailyStock) — แอดมินจัดการเองทั้งหมด
//   GET ?day=YYYY-MM-DD (ไม่ส่ง = วันนี้ เวลาไทย)
//     -> { ok, day, today, readOnly, rows: [{ menuId, limit, used, name, imageUrl, categoryIds, isActive }],
//          orderedByMenu: { [menuId]: qty } }   (orderedByMenu = ออเดอร์ "ordered" ของวันนั้น ทุกเมนูของร้าน)
//   PUT { day, upserts: [{ menuId, limit }], removals: [menuId] }
//     ใน transaction เดียว: upsert / ลบ แล้ว recompute used ของเมนูที่แตะ (เพิ่มใหม่ = เริ่มจากที่สั่งไปแล้ว)
//     ตั้ง limit ต่ำกว่าที่สั่งไปแล้วได้ (ออเดอร์เดิมไม่ถูกยกเลิก) · วันที่ผ่านมาแล้ว = 422
//     ตอบกลับด้วย payload เดียวกับ GET
// โฟลเดอร์ชื่อ [id] ตาม route เดิมของร้าน (Next ไม่ยอมให้ slug ระดับเดียวกันชื่อต่างกัน)
import { NextResponse } from "next/server";
import mongoose from "mongoose";

import dbConnect from "@/lib/mongoose";
import Restaurant from "@/models/Restaurant";
import FoodMenu from "@/models/FoodMenu";
import MenuDailyStock from "@/models/MenuDailyStock";

import { requirePerm } from "@/lib/adminAuth.server";
import { PERM } from "@/lib/acl";
import { writeAuditLog } from "@/lib/auditLog.server";
import { toBkkYMD } from "@/lib/lunchConfig";
import { lunchNow } from "@/lib/lunchClock.server";
import { isYMD } from "@/lib/classDates";
import { loadDayStock, orderedQtyByMenu, recomputeMenuStock } from "@/lib/menuStock.server";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const MAX_LIMIT = 9999;

function jsonError(message, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status, headers: NO_STORE });
}

class StockRouteError extends Error {
  constructor(message, status = 422) {
    super(message);
    this.status = status;
  }
}

function idStr(x) {
  return x ? String(x._id || x) : "";
}

function todayYMD() {
  return toBkkYMD(lunchNow());
}

async function loadRestaurant(id) {
  if (!mongoose.Types.ObjectId.isValid(String(id || ""))) return null;
  return Restaurant.findById(id).select("name couponEnabled").lean();
}

async function buildPayload(restaurantId, day) {
  const today = todayYMD();
  const [stock, ordered, menus] = await Promise.all([
    loadDayStock(restaurantId, day),
    orderedQtyByMenu(restaurantId, day),
    FoodMenu.find({ restaurant: restaurantId })
      .select("name imageUrl categoryIds isActive sortOrder")
      .sort({ sortOrder: 1, name: 1 })
      .lean(),
  ]);

  const menuById = new Map(menus.map((m) => [idStr(m), m]));
  const rows = [];
  for (const m of menus) {
    const s = stock.get(idStr(m));
    if (!s) continue;
    rows.push({
      menuId: idStr(m),
      limit: s.limit,
      used: s.used,
      name: m.name || "",
      imageUrl: m.imageUrl || "",
      categoryIds: (m.categoryIds || []).map(idStr),
      isActive: m.isActive !== false,
    });
  }
  // แถวของเมนูที่ถูกลบไปแล้ว (ไม่มีใน FoodMenu) — ยังแสดงให้เอาออกได้
  for (const [menuId, s] of stock) {
    if (menuById.has(menuId)) continue;
    rows.push({
      menuId,
      limit: s.limit,
      used: s.used,
      name: "(เมนูถูกลบแล้ว)",
      imageUrl: "",
      categoryIds: [],
      isActive: false,
    });
  }

  return {
    ok: true,
    day,
    today,
    readOnly: day < today,
    rows,
    orderedByMenu: Object.fromEntries(ordered),
  };
}

export async function GET(req, { params }) {
  try {
    await requirePerm(PERM.FOOD_READ);
    await dbConnect();

    const restaurant = await loadRestaurant(params?.id);
    if (!restaurant) return jsonError("ไม่พบร้านอาหาร", 404);

    const raw = String(new URL(req.url).searchParams.get("day") || "").trim();
    if (raw && !isYMD(raw)) return jsonError("รูปแบบวันที่ไม่ถูกต้อง", 400);
    const day = raw || todayYMD();

    return NextResponse.json(await buildPayload(restaurant._id, day), { headers: NO_STORE });
  } catch (e) {
    console.error("[menu-stock GET]", e);
    return jsonError(e?.message || "Server error", e?.status || 500);
  }
}

function parseBody(body) {
  const day = String(body?.day || "").trim();
  if (!isYMD(day)) throw new StockRouteError("รูปแบบวันที่ไม่ถูกต้อง", 400);

  const upserts = Array.isArray(body?.upserts) ? body.upserts : [];
  const removals = Array.isArray(body?.removals) ? body.removals : [];
  const seen = new Set();

  const ups = upserts.map((u) => {
    const menuId = String(u?.menuId || "").trim();
    if (!mongoose.Types.ObjectId.isValid(menuId)) throw new StockRouteError("ข้อมูลเมนูไม่ถูกต้อง");
    const limit = Number(u?.limit);
    if (!Number.isInteger(limit) || limit < 0 || limit > MAX_LIMIT) {
      throw new StockRouteError(`จำนวนต้องเป็นจำนวนเต็ม 0 ถึง ${MAX_LIMIT}`);
    }
    if (seen.has(menuId)) throw new StockRouteError("มีเมนูซ้ำในรายการที่บันทึก");
    seen.add(menuId);
    return { menuId, limit };
  });

  const rems = removals.map((x) => {
    const menuId = String(x || "").trim();
    if (!mongoose.Types.ObjectId.isValid(menuId)) throw new StockRouteError("ข้อมูลเมนูไม่ถูกต้อง");
    if (seen.has(menuId)) throw new StockRouteError("มีเมนูซ้ำในรายการที่บันทึก");
    seen.add(menuId);
    return menuId;
  });

  if (ups.length + rems.length === 0) throw new StockRouteError("ไม่มีการเปลี่ยนแปลง");
  return { day, ups, rems };
}

export async function PUT(req, { params }) {
  try {
    const ctx = await requirePerm(PERM.FOOD_WRITE);
    await dbConnect();

    const restaurant = await loadRestaurant(params?.id);
    if (!restaurant) return jsonError("ไม่พบร้านอาหาร", 404);
    if (!restaurant.couponEnabled) {
      return jsonError("ร้านนี้ไม่ได้เปิดใช้ระบบคูปอง จึงตั้งจำนวนเมนูต่อวันไม่ได้", 422);
    }

    const { day, ups, rems } = parseBody(await req.json().catch(() => ({})));
    if (day < todayYMD()) return jsonError("วันที่ผ่านมาแล้ว แก้ไขไม่ได้", 422);

    // เมนูที่ตั้ง limit ต้องเป็นของร้านนี้ (เอาออกได้แม้เมนูถูกลบไปแล้ว)
    const upIds = ups.map((u) => u.menuId);
    const owned = await FoodMenu.find({ _id: { $in: upIds }, restaurant: restaurant._id })
      .select("_id name")
      .lean();
    if (owned.length !== upIds.length) {
      return jsonError("มีเมนูที่ไม่ได้อยู่ในร้านนี้", 422);
    }
    const nameById = new Map(owned.map((m) => [idStr(m), m.name || ""]));

    // คอลเลกชัน + unique index ต้องมีก่อนเข้า transaction (dev สร้างให้ตาม autoIndex)
    await MenuDailyStock.init();

    const by = String(ctx?.user?.name || ctx?.user?.username || "").trim();
    const touched = [...upIds, ...rems];
    let before = new Map();
    let after = new Map();

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        before = await loadDayStock(restaurant._id, day, { session, menuIds: touched });

        for (const u of ups) {
          await MenuDailyStock.updateOne(
            { restaurant: restaurant._id, menu: u.menuId, dayYMD: day },
            {
              $set: { limit: u.limit, updatedBy: by },
              $setOnInsert: { used: 0 },
            },
            { upsert: true, session },
          );
        }
        if (rems.length) {
          await MenuDailyStock.deleteMany(
            { restaurant: restaurant._id, menu: { $in: rems }, dayYMD: day },
            { session },
          );
        }
        // เพิ่มใหม่ต้องเริ่มที่จำนวนที่สั่งไปแล้ว · แก้ limit = ถือโอกาสซ่อม used ไปด้วย
        if (upIds.length) {
          await recomputeMenuStock({ restaurantId: restaurant._id, dayYMD: day, menuIds: upIds, session });
        }
        after = await loadDayStock(restaurant._id, day, { session, menuIds: touched });
      });
    } finally {
      await session.endSession();
    }

    const pick = (s) => (s ? { limit: s.limit, used: s.used } : null);
    const changes = touched.map((menuId) => ({
      menuId,
      name: nameById.get(menuId) || "",
      before: pick(before.get(menuId)),
      after: pick(after.get(menuId)),
    }));
    try {
      await writeAuditLog({
        ctx,
        req,
        action: "update",
        entityType: "MenuDailyStock",
        entityId: String(restaurant._id),
        entityLabel: `${restaurant.name || "-"} • ${day}`,
        before: Object.fromEntries(changes.map((c) => [c.menuId, c.before])),
        after: Object.fromEntries(changes.map((c) => [c.menuId, c.after])),
        meta: {
          restaurantId: String(restaurant._id),
          dayYMD: day,
          upserts: ups.length,
          removals: rems.length,
          changes,
        },
      });
    } catch (e) {
      console.warn("[menu-stock] writeAuditLog failed:", e?.message || e);
    }

    return NextResponse.json(await buildPayload(restaurant._id, day), { headers: NO_STORE });
  } catch (e) {
    if (e instanceof StockRouteError) return jsonError(e.message, e.status);
    console.error("[menu-stock PUT]", e);
    return jsonError(e?.message || "Server error", e?.status || 500);
  }
}
