"use client";

import { Boxes, CupSoda, LayoutGrid, ListChecks, PackagePlus, UtensilsCrossed } from "lucide-react";

// TG-1: แท็บแบ่งตามช่องทาง (ค่า ?tab= เดิมทุกตัว)
//   กลุ่มหลัก = เมนูอาหาร (ใช้ร่วม) + ชุดตัวเลือก / Stock วันนี้ (คูปองมือถือ)
//   กลุ่ม Kiosk = ชุดอาหาร / Add-on / Drink (set menu ที่ kiosk เท่านั้น) — เล็กลง/จางลง
const MAIN_TABS = [
  { key: "menus", label: "เมนูอาหาร", icon: UtensilsCrossed },
  // OS-2: FoodOptionSet
  { key: "optionsets", label: "ชุดตัวเลือก", icon: ListChecks },
  // MS-1: จำนวนเมนูต่อวัน — เฉพาะร้านที่เปิดคูปอง (showStock)
  { key: "stock", label: "Stock วันนี้", icon: Boxes },
];
const KIOSK_TABS = [
  { key: "sets", label: "ชุดอาหาร", icon: LayoutGrid },
  { key: "addons", label: "Add-on", icon: PackagePlus },
  { key: "drinks", label: "Drink", icon: CupSoda },
];

function TabButton({ def, active, small, count, onChange }) {
  const { key, label, icon: Icon } = def;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={() => onChange(key)}
      className={[
        "-mb-px inline-flex items-center whitespace-nowrap border-b-2 transition",
        small ? "gap-1.5 px-3 py-2 text-[13px]" : "gap-2 px-4 py-2.5 text-sm",
        active
          ? "border-brand-primaryDark font-semibold text-brand-primaryDark"
          : small
            ? "border-transparent text-admin-textMuted/80 hover:text-admin-text"
            : "border-transparent text-admin-textMuted hover:text-admin-text",
      ].join(" ")}
    >
      <Icon className={small ? "h-3.5 w-3.5" : "h-4 w-4"} />
      {label} ({count ?? 0})
    </button>
  );
}

export default function RestaurantTabs({ tab, counts, onChange, showStock = false }) {
  const main = showStock ? MAIN_TABS : MAIN_TABS.filter((d) => d.key !== "stock");
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <div role="tablist" className="flex min-w-max items-end gap-1 border-b border-admin-border">
        {main.map((d) => (
          <TabButton key={d.key} def={d} active={tab === d.key} count={counts[d.key]} onChange={onChange} />
        ))}

        <span aria-hidden="true" className="mx-2 mb-2 h-6 w-px self-end bg-admin-border" />

        <div role="group" aria-label="สำหรับ Kiosk (Set menu)" className="flex flex-col">
          <span aria-hidden="true" className="px-3 pt-1 text-[10px] font-medium leading-none text-admin-textMuted">
            สำหรับ Kiosk (Set menu)
          </span>
          <div className="flex gap-0.5">
            {KIOSK_TABS.map((d) => (
              <TabButton
                key={d.key}
                def={d}
                small
                active={tab === d.key}
                count={counts[d.key]}
                onChange={onChange}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
