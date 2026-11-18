"use client";

import { Boxes, CupSoda, LayoutGrid, ListChecks, PackagePlus, UtensilsCrossed } from "lucide-react";

const TAB_DEFS = [
  { key: "menus", label: "เมนูอาหาร", icon: UtensilsCrossed },
  { key: "sets", label: "ชุดอาหาร", icon: LayoutGrid },
  { key: "addons", label: "Add-on", icon: PackagePlus },
  { key: "drinks", label: "Drink", icon: CupSoda },
  // OS-2: FoodOptionSet
  { key: "optionsets", label: "ชุดตัวเลือก", icon: ListChecks },
  // MS-1: จำนวนเมนูต่อวัน — เฉพาะร้านที่เปิดคูปอง (showStock)
  { key: "stock", label: "Stock วันนี้", icon: Boxes },
];

export default function RestaurantTabs({ tab, counts, onChange, showStock = false }) {
  const defs = showStock ? TAB_DEFS : TAB_DEFS.filter((d) => d.key !== "stock");
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <div role="tablist" className="flex min-w-max gap-1 border-b border-admin-border">
        {defs.map(({ key, label, icon: Icon }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(key)}
              className={[
                "-mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm transition",
                active
                  ? "border-brand-primaryDark font-semibold text-brand-primaryDark"
                  : "border-transparent text-admin-textMuted hover:text-admin-text",
              ].join(" ")}
            >
              <Icon className="h-4 w-4" />
              {label} ({counts[key] ?? 0})
            </button>
          );
        })}
      </div>
    </div>
  );
}
