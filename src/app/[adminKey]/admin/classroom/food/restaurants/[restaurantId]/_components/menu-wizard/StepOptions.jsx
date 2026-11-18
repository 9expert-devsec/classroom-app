"use client";

import { useState } from "react";
import Image from "next/image";
import { Info, Search, X } from "lucide-react";
import OptionGroupsEditor from "../OptionGroupsEditor";
import { CouponChannelTag, KioskOnlyTag } from "../MenuBits";

function Thumb({ item, size = 32 }) {
  return (
    <div
      className="relative flex-shrink-0 overflow-hidden rounded-lg bg-admin-surfaceMuted"
      style={{ width: size, height: size }}
    >
      {item.imageUrl && (
        <Image src={item.imageUrl} alt={item.name || ""} fill sizes={`${size}px`} className="object-cover" />
      )}
    </div>
  );
}

/** left: searchable checklist of the shop's list · right: selected items */
function LinkPicker({ label, items, value, onChange }) {
  const [q, setQ] = useState("");
  const kw = q.trim().toLowerCase();
  const shown = kw ? items.filter((x) => String(x.name || "").toLowerCase().includes(kw)) : items;
  const byId = new Map(items.map((x) => [String(x._id), x]));
  const selected = value.map((id) => byId.get(id)).filter(Boolean);

  const toggle = (id) =>
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="flex min-h-0 flex-col rounded-xl border border-admin-border">
        <div className="relative border-b border-admin-border p-2">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-admin-textMuted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`ค้นหา ${label}...`}
            className="w-full rounded-lg bg-admin-surfaceMuted py-1.5 pl-8 pr-2 text-sm outline-none"
          />
        </div>
        <div className="max-h-64 overflow-y-auto p-1">
          {shown.map((x) => {
            const id = String(x._id);
            return (
              <label
                key={id}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-admin-surfaceMuted/70"
              >
                <input
                  type="checkbox"
                  checked={value.includes(id)}
                  onChange={() => toggle(id)}
                  className="h-4 w-4 accent-[#0099CC]"
                />
                <Thumb item={x} />
                <span className="min-w-0 truncate text-sm">{x.name}</span>
              </label>
            );
          })}
          {shown.length === 0 && (
            <p className="px-2 py-4 text-center text-xs text-admin-textMuted">
              {items.length === 0 ? `ร้านนี้ยังไม่มี ${label} ที่เปิดใช้งาน` : "ไม่พบรายการ"}
            </p>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-col rounded-xl border border-admin-border">
        <div className="border-b border-admin-border px-3 py-2 text-sm font-semibold">
          รายการที่เลือก ({selected.length})
        </div>
        <div className="max-h-64 overflow-y-auto p-1">
          {selected.map((x) => (
            <div key={String(x._id)} className="flex items-center gap-2 rounded-lg px-2 py-1.5">
              <Thumb item={x} />
              <span className="min-w-0 flex-1 truncate text-sm">{x.name}</span>
              <button
                type="button"
                onClick={() => toggle(String(x._id))}
                aria-label={`นำ ${x.name} ออก`}
                className="rounded-full p-1 text-admin-textMuted hover:bg-admin-surfaceMuted hover:text-red-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
          {selected.length === 0 && (
            <p className="px-2 py-4 text-center text-xs text-admin-textMuted">ยังไม่ได้เลือก</p>
          )}
        </div>
      </div>
    </div>
  );
}

// OS-3: groupsProps = option-set props passed straight to OptionGroupsEditor
// TG-2: ตัวเลือกเป็นแท็บแรก (ค่าเริ่มต้น) · showAddons/showDrinks = แท็บ Add-on/Drink (MenuWizard ตัดสิน)
export default function StepOptions({
  form,
  set,
  addons,
  drinks,
  showAddons = true,
  showDrinks = true,
  error,
  groupsProps = {},
}) {
  const [tab, setTab] = useState("options");

  const nameOf = (items, ids) => {
    const byId = new Map(items.map((x) => [String(x._id), x.name]));
    return ids.map((id) => byId.get(id)).filter(Boolean);
  };
  const addonNames = nameOf(addons, form.addonIds);
  const drinkNames = nameOf(drinks, form.drinkIds);

  const tabs = [
    ["options", `ตัวเลือก (${form.optionGroups.length} กลุ่ม)`],
    showAddons && ["addons", `Add-on (${addonNames.length})`],
    showDrinks && ["drinks", `Drink (${drinkNames.length})`],
  ].filter(Boolean);
  const onlyOptions = tabs.length === 1;

  return (
    <div className="space-y-4">
      <p className="text-sm text-admin-textMuted">
        {onlyOptions ? "ตั้งตัวเลือกของเมนูนี้" : "เลือกตัวเลือก, Add-on หรือ Drink ของเมนูนี้"}
      </p>

      {/* ตัวเลือกอย่างเดียว -> ไม่มีแถบแท็บ */}
      {!onlyOptions && (
      <div
        role="tablist"
        className={`grid ${tabs.length === 3 ? "grid-cols-3" : "grid-cols-2"} rounded-xl bg-admin-surfaceMuted p-1 text-sm`}
      >
        {tabs.map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`truncate rounded-lg px-2 py-2 transition ${
              tab === k
                ? "bg-white font-semibold text-brand-primaryDark shadow-sm"
                : "text-admin-textMuted hover:text-admin-text"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      )}

      {/* TG-1: Add-on / Drink = Kiosk (Set menu) เท่านั้น — พื้นเทาอ่อนแยกจากส่วนคูปอง */}
      {((tab === "addons" && showAddons) || (tab === "drinks" && showDrinks)) && (
        <div className="space-y-3 rounded-2xl bg-admin-surfaceMuted/60 p-3">
          <div className="space-y-1">
            <KioskOnlyTag />
            <p className="text-xs text-admin-textMuted">
              ใช้ตอนเลือก set menu ที่ kiosk · ไม่แสดงในการสั่งผ่านมือถือ
            </p>
          </div>
          {tab === "addons" ? (
            <LinkPicker
              label="Add-on"
              items={addons}
              value={form.addonIds}
              onChange={(addonIds) => set({ addonIds })}
            />
          ) : (
            <LinkPicker
              label="Drink"
              items={drinks}
              value={form.drinkIds}
              onChange={(drinkIds) => set({ drinkIds })}
            />
          )}
        </div>
      )}
      {tab === "options" && (
        <>
          {/* TG-1: กลุ่มตัวเลือก = คูปอง */}
          <div className="space-y-1">
            <CouponChannelTag />
            <p className="text-xs text-admin-textMuted">ผู้เรียนเลือกตัวเลือกเหล่านี้ตอนสั่งผ่านมือถือ</p>
          </div>
          {/* OS-3b: "สร้างกลุ่มจากรายการที่เลือก" lives in the editor's create-new area now
              (same makeGroupFromNames path: Add-on = multi, Drink = single, prices start at 0) */}
          <OptionGroupsEditor
            value={form.optionGroups}
            onChange={(optionGroups) => set({ optionGroups })}
            fromNames={[
              { label: "Add-on", names: addonNames, selectType: "multi" },
              { label: "Drink", names: drinkNames, selectType: "single" },
            ]}
            {...groupsProps}
          />
        </>
      )}

      <div className="flex items-center gap-2 rounded-xl bg-blue-50 px-3 py-2 text-xs text-blue-900">
        <Info className="h-4 w-4 flex-shrink-0" />
        ราคาที่ผู้เรียนเห็นมาจาก &quot;ตัวเลือก&quot; เท่านั้น
      </div>

      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    </div>
  );
}
