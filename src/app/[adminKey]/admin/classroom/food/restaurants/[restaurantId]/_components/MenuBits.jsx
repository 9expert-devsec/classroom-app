"use client";

import Image from "next/image";
import { Check, ImageOff, MoreVertical } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { channelSummary, formatPrice, hasPrice, isRecommendedCategory, menuCategoryIds } from "./menuUi";

/** TG-1: แท็กช่องทางในฟอร์มเมนู — ฟ้า = คูปองมือถือ */
export function CouponChannelTag() {
  return (
    <span className="inline-flex flex-shrink-0 items-center rounded-md bg-blue-50 px-1.5 py-0.5 align-middle text-[11px] font-medium leading-none text-blue-700">
      ใช้กับคูปองมือถือ
    </span>
  );
}

/** TG-1: แท็กช่องทางในฟอร์มเมนู — เทาขอบบาง = Kiosk (Set menu) เท่านั้น */
export function KioskOnlyTag() {
  return (
    <span className="inline-flex flex-shrink-0 items-center rounded-md border border-admin-border bg-white px-1.5 py-0.5 align-middle text-[11px] font-medium leading-none text-admin-textMuted">
      ใช้กับ Kiosk (Set menu) เท่านั้น
    </span>
  );
}

/** TG-1: แท็ก "Kiosk" ขอบบาง (ช่องทาง set menu) */
export function KioskTag() {
  return (
    <span className="inline-flex flex-shrink-0 items-center rounded border border-admin-border px-1 text-[10px] font-medium leading-4 text-admin-textMuted">
      Kiosk
    </span>
  );
}

/**
 * TG-1: บรรทัดตัวเลือก (คูปองมือถือ) + บรรทัด Kiosk (เฉพาะเมื่อมี Add-on/Drink)
 *   inline = มุมมองรายการ: ต่อกันบรรทัดเดียว "ตัวเลือก 2 กลุ่ม · [Kiosk] Add-on 2"
 */
export function MenuChannelLines({ menu, inline = false }) {
  const { groups, kiosk } = channelSummary(menu);
  const coupon =
    groups > 0 ? (
      <span>ตัวเลือก {groups} กลุ่ม</span>
    ) : (
      <span className="text-admin-textMuted/70">ไม่มีตัวเลือก</span>
    );
  const kioskPart = kiosk ? (
    <span className="inline-flex items-center gap-1">
      <KioskTag />
      {kiosk}
    </span>
  ) : null;

  if (inline) {
    return (
      <span className="inline-flex items-center gap-1">
        {coupon}
        {kioskPart && <span aria-hidden="true">·</span>}
        {kioskPart}
      </span>
    );
  }
  return (
    <div className="space-y-0.5 text-[11px] text-admin-textMuted">
      <div>{coupon}</div>
      {kioskPart && <div>{kioskPart}</div>}
    </div>
  );
}

export function MenuImage({ menu, sizes, className = "" }) {
  return (
    <div className={`relative overflow-hidden rounded-xl bg-admin-surfaceMuted ${className}`}>
      {menu.imageUrl ? (
        <Image
          src={menu.imageUrl}
          alt={menu.name || "menu"}
          fill
          sizes={sizes}
          className="object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-admin-textMuted">
          <ImageOff className="h-5 w-5" />
        </div>
      )}
    </div>
  );
}

/** category chips in category order; "แนะนำ" orange, disabled grey */
export function CategoryChips({ menu, categoryById, orderedCategoryIds }) {
  const mine = new Set(menuCategoryIds(menu));
  const chips = orderedCategoryIds
    .filter((id) => mine.has(id))
    .map((id) => categoryById.get(id))
    .filter(Boolean);

  if (chips.length === 0) {
    return <span className="text-[11px] text-admin-textMuted">ไม่มีหมวดหมู่</span>;
  }

  return (
    <div className="flex flex-wrap gap-1">
      {chips.map((c) => {
        const off = c.isActive === false;
        const cls = off
          ? "bg-slate-100 text-slate-500 line-through"
          : isRecommendedCategory(c)
            ? "bg-orange-100 text-orange-700"
            : "bg-brand-primary/15 text-brand-primaryDark";
        return (
          <span
            key={String(c._id)}
            title={off ? "หมวดหมู่นี้ปิดใช้งานอยู่" : undefined}
            className={`inline-flex max-w-full truncate rounded-md px-2 py-0.5 text-[11px] font-medium ${cls}`}
          >
            {c.name}
          </span>
        );
      })}
    </div>
  );
}

/** price, or the amber "ยังไม่มีราคา" chip (learners never see unpriced menus) */
export function PriceOrMissing({ price }) {
  return hasPrice(price) ? (
    <span>{formatPrice(price)}</span>
  ) : (
    <span className="whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
      ยังไม่มีราคา
    </span>
  );
}

/** "✓ เปิดใช้งาน" (green) / "ปิดใช้งาน" (muted), next to the active toggle */
export function StatusLabel({ active }) {
  return active ? (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-green-700">
      <Check className="h-3.5 w-3.5" />
      เปิดใช้งาน
    </span>
  ) : (
    <span className="whitespace-nowrap text-xs text-admin-textMuted">ปิดใช้งาน</span>
  );
}

/** ⋮ menu with the actions that exist today: edit, delete */
export function MenuActions({ menu, onEdit, onDelete }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          aria-label="เมนูการจัดการ"
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-admin-textMuted hover:bg-admin-surfaceMuted"
        >
          <MoreVertical className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        onClick={(e) => e.stopPropagation()}
        className="w-32 rounded-xl bg-white py-1 text-xs shadow-lg ring-1 ring-black/5"
      >
        <DropdownMenuItem onSelect={() => onEdit(menu)}>แก้ไข</DropdownMenuItem>
        <DropdownMenuItem
          className="text-red-600 focus:text-red-600"
          onSelect={() => onDelete(menu)}
        >
          ลบ
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
