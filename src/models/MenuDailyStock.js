// src/models/MenuDailyStock.js
// MS-1: จำนวนที่ขายได้ของเมนูหนึ่ง ในร้านคูปองหนึ่ง ในวันหนึ่ง (Bangkok "YYYY-MM-DD")
//   ไม่มีเอกสาร = ขายได้ไม่จำกัด · limit = 0 = หมดวันนี้ · ลบเอกสาร = กลับเป็นไม่จำกัด
//   used = จำนวน (qty) ที่ถูกจองโดยออเดอร์ "ordered" ของวันนั้น — ทุกคลาสใช้ร่วมกัน ไม่ยกยอดข้ามวัน
//   การเปลี่ยน used ทำผ่าน src/lib/menuStock.server.js เท่านั้น
import mongoose, { Schema } from "mongoose";

const MenuDailyStockSchema = new Schema(
  {
    restaurant: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
    menu: { type: Schema.Types.ObjectId, ref: "FoodMenu", required: true },
    dayYMD: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    limit: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isInteger, message: "limit ต้องเป็นจำนวนเต็ม" },
    },
    used: {
      type: Number,
      default: 0,
      min: 0,
      validate: { validator: Number.isInteger, message: "used ต้องเป็นจำนวนเต็ม" },
    },
    updatedBy: { type: String, default: "" },
  },
  { timestamps: true, collection: "menudailystocks" },
);

// 1 เมนู 1 แถวต่อร้านต่อวัน — ก่อนเปิดใช้บน production ต้องสร้าง unique index นี้เองให้เรียบร้อย
MenuDailyStockSchema.index({ restaurant: 1, menu: 1, dayYMD: 1 }, { unique: true });

export default mongoose.models.MenuDailyStock ||
  mongoose.model("MenuDailyStock", MenuDailyStockSchema);
