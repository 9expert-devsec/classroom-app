import { Clock } from "lucide-react";

/**
 * C1: แจ้งว่าเลยเส้นตายสั่งอาหารแล้ว (สั่งแบบย่อ — รับคูปองแล้วไปสั่งที่ร้านเอง)
 * ใช้ทั้งหน้าเลือกร้าน (ShopStep) และหน้าสรุปแบบย่อ
 * finalLabel มาจาก server (lunchTimes) เสมอ — ห้ามฮาร์ดโค้ดเวลา
 */
export default function ShortFlowNotice({ finalLabel }) {
  return (
    <div
      data-testid="short-flow-note"
      className="rounded-[20px] bg-[#fdecea] p-4"
    >
      <p className="flex items-center gap-2 text-[17px] font-bold leading-tight text-[#c2453e]">
        <Clock aria-hidden="true" className="h-5 w-5 shrink-0" />
        หมดเวลาสั่งอาหารล่วงหน้าแล้ว
      </p>
      <p className="mt-1.5 text-[14px] leading-relaxed text-[color:var(--navy)]">
        ยังรับคูปองได้ถึง {finalLabel} น. · เลือกร้าน แล้วนำคูปองไปสั่งที่ร้านเอง
      </p>
    </div>
  );
}
