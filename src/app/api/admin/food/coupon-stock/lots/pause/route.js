// src/app/api/admin/food/coupon-stock/lots/pause/route.js
// ปิดล็อตชั่วคราว (active -> paused) — รหัสว่างของล็อตนี้จะไม่ถูกหยิบให้ออเดอร์ใหม่
import { handleLotPause } from "../pauseHandler";

export const dynamic = "force-dynamic";

// POST { lotId }
export async function POST(req) {
  return handleLotPause(req, true);
}
