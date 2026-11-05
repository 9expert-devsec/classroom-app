import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongoose";

import { requirePerm } from "@/lib/adminAuth.server";
import { PERM } from "@/lib/acl";
import { writeAuditLog } from "@/lib/auditLog.server";
import { unlinkOptionSetFromMenus } from "@/lib/foodOptionSets.server";

export const dynamic = "force-dynamic";

function jsonError(e) {
  return NextResponse.json(
    { ok: false, error: e?.message || "Server error", ...(e?.details ? { details: e.details } : {}) },
    { status: e?.status || 500 },
  );
}

async function safeAudit(payload) {
  try {
    await writeAuditLog(payload);
  } catch (e) {
    console.error("writeAuditLog failed:", e);
  }
}

// POST /api/admin/food/option-sets/[id]/unlink  body: { menuIds: [], mode: "remove" | "detach" }
// เมนูที่เลิกผูกไม่ได้ข้าม (results[].status = "skipped") · ไม่แตะเมนูอื่นและตัวชุด
export async function POST(req, { params }) {
  try {
    const ctx = await requirePerm(PERM.FOOD_WRITE);
    await dbConnect();
    const body = await req.json().catch(() => ({}));
    const result = await unlinkOptionSetFromMenus(String(params?.id || ""), body?.menuIds, body?.mode);

    const done = result.results.filter((r) => r.status !== "skipped");
    if (done.length) {
      await safeAudit({
        ctx,
        req,
        action: "food.option_set_unlink",
        entityType: "FoodOptionSet",
        entityId: result.set.id,
        entityLabel: result.set.name,
        meta: {
          mode: result.mode,
          menuIds: done.map((r) => r.menuId),
          skipped: result.results.filter((r) => r.status === "skipped"),
        },
      });
    }

    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return jsonError(e);
  }
}
