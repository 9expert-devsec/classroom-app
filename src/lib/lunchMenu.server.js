// src/lib/lunchMenu.server.js
//
// เมนู DTO ของร้านหนึ่งร้านสำหรับวันหนึ่ง — ก้อนเดียวที่หน้าเมนู หน้ารายละเอียดเมนู
// และ GET /api/lunch/[token]/menu ใช้ร่วมกัน ราคาใน DTO เป็นของปัจจุบันเสมอ
import FoodMenu from "@/models/FoodMenu";
import FoodMenuCategory from "@/models/FoodMenuCategory";
import { loadDayStock, menuAvailability } from "@/lib/menuStock.server";

/** daySet entry ของร้านนั้น (อาจเป็น undefined) */
export function entryOf(daySet, restaurantId) {
  return (daySet?.entries || []).find(
    (e) => String(e.restaurant) === String(restaurantId),
  );
}

/**
 * dayYMD = วันของออเดอร์ (order.dayYMD) — จำนวนเมนูต่อวัน (MS-1) อ่านจาก MenuDailyStock ของวันนั้น
 * DTO บอกผู้เรียนแค่ unavailableToday + maxQty (เพดานรวมในตะกร้า) — ไม่มี limit / used / จำนวนที่เหลือ
 */
export async function loadRestaurantMenu({ restaurantId, dayYMD }) {
  const [categories, menus, stock] = await Promise.all([
    FoodMenuCategory.find({ restaurant: restaurantId, isActive: { $ne: false } })
      .sort({ sortOrder: 1, createdAt: 1 })
      .select("name")
      .lean(),
    // a menu without a price (null / missing) is not offered to learners
    FoodMenu.find({
      restaurant: restaurantId,
      isActive: { $ne: false },
      price: { $ne: null },
    })
      .sort({ sortOrder: 1, name: 1 })
      .select("name imageUrl price description categoryIds optionGroups")
      .lean(),
    loadDayStock(restaurantId, dayYMD),
  ]);

  return {
    categories: categories.map((c) => ({ id: String(c._id), name: c.name || "" })),
    menus: menus.map((m) => ({
      id: String(m._id),
      name: m.name || "",
      image: m.imageUrl || "",
      price: m.price ?? null,
      description: m.description || "",
      categoryIds: (m.categoryIds || []).map((x) => String(x)),
      ...menuAvailability(stock.get(String(m._id))),
      optionGroups: (m.optionGroups || []).map((g) => ({
        id: String(g._id),
        name: g.name || "",
        required: !!g.required,
        selectType: g.selectType === "multi" ? "multi" : "single",
        // OS-3: ค่าที่มีผลจริง (null = ไม่จำกัด) — หน้าผู้เรียนใช้กติกาเดียวกับ submit
        minSelect: g.minSelect ?? null,
        maxSelect: g.maxSelect ?? null,
        choices: (g.choices || [])
          .filter((c) => c?.isActive !== false)
          .map((c) => ({
            id: String(c._id),
            name: c.name || "",
            priceDelta: c.priceDelta || 0,
          })),
      })),
    })),
  };
}
