// src/app/lunch/[token]/_components/Shell.jsx
//
// เปลือกจอมือถือของหน้าสั่งอาหาร + หน้า error/ปิดรับ
// mobile-first: เต็มความกว้าง เนื้อหาอยู่กลางที่ max-w-[480px]
//
// app shell ทุกหน้า: เปลือกสูงเท่าจอพอดี ตัวเอกสารไม่เลื่อน
//   [แถบบน flex-none: แถบใกล้ปิดรับ -> หัว/ปุ่มกลับ -> แถบงบ]
//   [ShellScroll — ตัวเลื่อนแนวตั้งตัวเดียว]
//   [StickyBottom flex-none]
// scrollbar จึงเริ่มใต้แถบบนและชิดขอบขวาจริง ไม่วิ่งทับหัวหน้า
import Image from "next/image";

import ShellScroll from "./ShellScroll";

// โลโก้ 2026 (แนวนอน 900×295 พื้นโปร่ง) — ใช้สูงเท่าเดิม ความกว้างตามสัดส่วน
export const LOGO = "/signature_logo_9expert2026_01-ninebule.png";
export const LOGO_W = 900;
export const LOGO_H = 295;

// กรอบนี้ต้องไม่เลื่อนเลย (แม้โดนสั่งจากโค้ด/focus):
//   relative = เป็น containing block ของลูก position:absolute ที่หลุดมา -> ไม่ล้นออกไปขยายตัวเอกสาร
//   overflow: clip = ตัดเหมือน hidden แต่ไม่เป็น scroll container (scrollTop ขยับไม่ได้)
//   เบราว์เซอร์เก่าที่ไม่รู้จัก clip จะทิ้งค่า inline แล้วใช้ overflow-hidden จาก class แทน
export function Shell({ children }) {
  return (
    <div
      className="lunch-app-shell relative flex h-dvh flex-col overflow-hidden bg-[#f8fafd] text-[#0d1b2a]"
      style={{ overflow: "clip" }}
    >
      <div
        className="mx-auto flex min-h-0 w-full max-w-[480px] flex-1 flex-col"
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        {children}
      </div>
    </div>
  );
}

/** แถบปุ่มล่าง — ลูกตัวสุดท้ายของ Shell ต่อจาก ShellScroll (ไม่เลื่อน) */
export function StickyBottom({ children, className = "" }) {
  return (
    <div
      data-testid="sticky-bottom"
      className={`z-10 flex-none border-t border-black/5 bg-white px-4 pt-3 ${className}`}
      style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom, 0px))" }}
    >
      {children}
    </div>
  );
}

/**
 * หน้า error / ปิดรับ — ไอคอนกลาง หัวข้อ เนื้อความ แล้วโลโก้จาง ๆ
 * icon = component ของ lucide-react (เช่น X, Clock) ไม่ใช่ emoji
 */
export function NoticeScreen({ icon: Icon, tone = "red", title, body }) {
  const ring =
    tone === "red"
      ? "bg-[#c2453e]/10 text-[#c2453e]"
      : tone === "amber"
        ? "bg-[#d98a13]/10 text-[#d98a13]"
        : "bg-slate-200/60 text-slate-500";

  return (
    <Shell>
      <ShellScroll>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 py-16 text-center">
          <div
            data-testid="notice-icon"
            className={`flex h-16 w-16 items-center justify-center rounded-full ${ring}`}
          >
            {Icon ? <Icon aria-hidden="true" className="h-8 w-8" /> : null}
          </div>
          <h1 className="text-[19px] font-bold text-[#0d1b2a]">{title}</h1>
          {body ? (
            <p className="text-[14px] leading-relaxed text-slate-500">{body}</p>
          ) : null}
          <Image
            src={LOGO}
            alt="9Expert"
            width={LOGO_W}
            height={LOGO_H}
            className="mt-4 h-6 w-auto opacity-60"
          />
        </div>
      </ShellScroll>
    </Shell>
  );
}

// โลโก้ร้าน: รูปเต็มกรอบ (object-cover, ไม่มี padding) ตัดด้วยมุมโค้งของกรอบเดียว + ring บาง ๆ
// (แก้ "กรอบซ้อน" แบบเดียวกับ ShopLogo ฝั่ง Merchant) — ขนาดเล็ก (≤ 24px) ใช้มุม rounded
export function LogoTile({ src, alt, size = 56 }) {
  const small = size <= 24;
  return (
    <div
      className={
        small
          ? "flex shrink-0 items-center justify-center overflow-hidden rounded bg-white ring-1 ring-black/5"
          : "flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white ring-1 ring-black/5"
      }
      style={{ width: size, height: size }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} className="h-full w-full object-cover" />
      ) : small ? null : (
        <span className="text-2xl text-slate-300">?</span>
      )}
    </div>
  );
}
