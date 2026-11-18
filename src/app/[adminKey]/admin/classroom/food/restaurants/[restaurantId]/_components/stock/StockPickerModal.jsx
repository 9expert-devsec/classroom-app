"use client";

// MS-1: "เพิ่มเมนูที่จำกัด" — เลือกเมนูที่เปิดใช้งานและยังไม่อยู่ในรายการของวันนั้น
//   ติ๊กแล้วใส่จำนวน หรือกด "หมด" (= 0) · เพิ่มแล้วเข้าไปรอในรายการ (ยังต้องกดบันทึก)

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { MenuImage } from "../MenuBits";
import { menuCategoryIds, sortCategories } from "../menuUi";
import { STOCK_INPUT_MAX, parseLimit } from "./stockUi";

function cx(...a) {
  return a.filter(Boolean).join(" ");
}

export default function StockPickerModal({
  restaurantName,
  dayLabel,
  isToday,
  menus,
  categories,
  excludeIds,
  orderedByMenu,
  onClose,
  onAdd,
}) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  // menuId -> { qty: string, soldOut: bool }
  const [picked, setPicked] = useState({});

  const ordered = useMemo(() => sortCategories(categories), [categories]);

  const candidates = useMemo(
    () =>
      (menus || [])
        .filter((m) => m.isActive !== false && !excludeIds.has(String(m._id)))
        .sort(
          (a, b) =>
            (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
            String(a.name || "").localeCompare(String(b.name || ""), "th"),
        ),
    [menus, excludeIds],
  );

  const kw = q.trim().toLowerCase();
  const shown = candidates
    .filter((m) => !cat || menuCategoryIds(m).includes(cat))
    .filter((m) => !kw || String(m.name || "").toLowerCase().includes(kw));

  const pickedIds = Object.keys(picked);
  const ready =
    pickedIds.length > 0 &&
    pickedIds.every((id) => picked[id].soldOut || parseLimit(picked[id].qty) !== null);

  function toggle(id) {
    setPicked((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id];
      else next[id] = { qty: "", soldOut: false };
      return next;
    });
  }

  function patch(id, p) {
    setPicked((prev) => ({ ...prev, [id]: { ...prev[id], ...p } }));
  }

  function add() {
    if (!ready) return;
    onAdd(
      pickedIds.map((menuId) => ({
        menuId,
        limit: picked[menuId].soldOut ? 0 : parseLimit(picked[menuId].qty),
      })),
    );
  }

  const orderedLabel = isToday ? "สั่งแล้ววันนี้" : "สั่งแล้ว";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[calc(100svh-1rem)] w-[calc(100vw-1rem)] max-w-[640px] flex-col gap-0 rounded-2xl bg-white p-0">
        <div className="border-b border-admin-border px-5 py-4 pr-12">
          <DialogTitle className="text-lg">เพิ่มเมนูที่จำกัด</DialogTitle>
          <DialogDescription className="mt-1 text-xs text-admin-textMuted">
            {restaurantName} · {dayLabel}
          </DialogDescription>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 px-5 py-4">
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-[160px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-admin-textMuted" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="ค้นหาเมนูอาหาร..."
                aria-label="ค้นหาเมนูอาหาร"
                className="w-full rounded-lg border border-admin-border bg-white py-2 pl-8 pr-2 text-sm outline-none focus:border-brand-primary"
              />
            </div>
            {ordered.length > 0 && (
              <label className="flex items-center gap-1 rounded-lg border border-admin-border pl-2 text-xs text-admin-textMuted">
                หมวดหมู่
                <select
                  value={cat}
                  onChange={(e) => setCat(e.target.value)}
                  className="max-w-[10rem] bg-transparent py-2 pr-1 text-sm text-admin-text outline-none"
                >
                  <option value="">ทั้งหมด</option>
                  {ordered.map((c) => (
                    <option key={String(c._id)} value={String(c._id)}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="min-h-[10rem] flex-1 overflow-y-auto rounded-xl border border-admin-border">
            {shown.map((m) => {
              const id = String(m._id);
              const p = picked[id];
              const n = Number(orderedByMenu?.[id]) || 0;
              return (
                <div key={id} className={cx("border-b border-admin-border/60 last:border-b-0", p && "bg-brand-primary/5")}>
                  <label className="flex min-h-[44px] cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-admin-surfaceMuted/70">
                    <input
                      type="checkbox"
                      checked={!!p}
                      onChange={() => toggle(id)}
                      className="h-4 w-4 flex-shrink-0 accent-[#0099CC]"
                    />
                    <MenuImage menu={m} sizes="32px" className="h-8 w-8 flex-shrink-0" />
                    <span className="min-w-0 flex-1 truncate text-sm" title={m.name}>
                      {m.name}
                    </span>
                    <span className="flex-shrink-0 text-xs text-admin-textMuted">
                      {orderedLabel} <span className="tabular-nums">{n}</span>
                    </span>
                  </label>
                  {p && (
                    <div className="flex flex-wrap items-center gap-2 px-3 pb-2 pl-[4.25rem]">
                      <span className="text-xs text-admin-textMuted">จำนวน</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={p.soldOut || (parseLimit(p.qty) ?? 0) <= 0}
                          onClick={() => patch(id, { qty: String(Math.max(0, (parseLimit(p.qty) ?? 0) - 1)) })}
                          aria-label={`ลดจำนวน ${m.name}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-admin-border bg-white disabled:opacity-40"
                        >
                          −
                        </button>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={p.soldOut ? "0" : p.qty}
                          disabled={p.soldOut}
                          onChange={(e) => patch(id, { qty: e.target.value.replace(/[^\d]/g, "").slice(0, 4) })}
                          aria-label={`จำนวนของ ${m.name}`}
                          placeholder="-"
                          className="h-9 w-16 rounded-lg border border-admin-border bg-white text-center text-sm tabular-nums outline-none focus:border-brand-primary disabled:bg-admin-surfaceMuted"
                        />
                        <button
                          type="button"
                          disabled={p.soldOut || (parseLimit(p.qty) ?? 0) >= STOCK_INPUT_MAX}
                          onClick={() => patch(id, { qty: String((parseLimit(p.qty) ?? 0) + 1) })}
                          aria-label={`เพิ่มจำนวน ${m.name}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-admin-border bg-white disabled:opacity-40"
                        >
                          +
                        </button>
                      </div>
                      <button
                        type="button"
                        aria-pressed={p.soldOut}
                        onClick={() => patch(id, { soldOut: !p.soldOut })}
                        className={cx(
                          "h-9 rounded-lg border px-3 text-xs font-semibold",
                          p.soldOut
                            ? "border-red-600 bg-red-600 text-white"
                            : "border-red-200 bg-white text-red-700 hover:bg-red-50",
                        )}
                      >
                        หมด
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {shown.length === 0 && (
              <p className="px-3 py-6 text-center text-xs text-admin-textMuted">
                {candidates.length === 0 ? "ทุกเมนูที่เปิดใช้งานอยู่ในรายการแล้ว" : "ไม่พบเมนู"}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-admin-border px-5 py-4">
          <span className="text-sm text-admin-textMuted">เลือกแล้ว {pickedIds.length} เมนู</span>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-admin-border bg-white px-5 py-2.5 text-sm font-medium hover:bg-admin-surfaceMuted"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={add}
              disabled={!ready}
              className="rounded-xl bg-brand-primaryDark px-5 py-2.5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50"
            >
              เพิ่ม {pickedIds.length} เมนู
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
