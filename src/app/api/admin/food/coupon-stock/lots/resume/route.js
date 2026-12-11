// src/app/api/admin/food/coupon-stock/lots/resume/route.js
// เปิดใช้งานล็อตที่ปิดชั่วคราว (paused -> active) — รหัสว่างกลับมาหยิบได้
import { handleLotPause } from "../pauseHandler";

export const dynamic = "force-dynamic";

// POST { lotId }
export async function POST(req) {
  return handleLotPause(req, false);
}
