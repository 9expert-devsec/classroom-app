"use client";

// MS-2: "เพิ่มเมนูที่จำกัด" — ตัวเลือกสองช่อง
//   ซ้าย = เลือกเมนู (ค้นหา + ชิปหมวดหมู่ + รายการแยกตามหมวด, แตะทั้งแถวเพื่อเลือก)
//   ขวา = เมนูที่เลือกแล้ว ใส่จำนวนหรือกด "หมด" (= 0)
//   จอแคบ (< 900px) = ช่องซ้ายเต็มจอ + แถบล่างเปิดช่องขวาเป็น bottom sheet
// ส่งกลับ StockTab เหมือน MS-1: onAdd([{ menuId, limit }])

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { MenuImage } from "../MenuBits";
import { menuCategoryIds, sortCategories } from "../menuUi";
import { STOCK_INPUT_MAX, parseLimit } from "./stockUi";

const DESKTOP_MQ = "(min-width: 900px)";
const CHIP_ALL = "all";
const CHIP_ORDERED = "ordered";
const NO_CATEGORY = "__none__";

function cx(...a) {
  return a.filter(Boolean).join(" ");
}

function isIncomplete(p) {
  return !p.soldOut && parseLimit(p.qty) === null;
}

export default function StockPickerModal({
  restaurantName,
  dayLabel,
  menus,
  categories,
  excludeIds,
  orderedByMenu,
  onClose,
  onAdd,
}) {
  const [q, setQ] = useState("");
  const [chip, setChip] = useState(CHIP_ALL);
  // ลำดับที่เลือก (ใหม่สุดท้ายสุด) + menuId -> { qty: string, soldOut: bool }
  const [order, setOrder] = useState([]);
  const [picked, setPicked] = useState({});
  const [sheetOpen, setSheetOpen] = useState(false);
  const searchRef = useRef(null);
  const cardRefs = useRef({});
  const scrollToId = useRef(null);

  const orderedQty = (id) => Number(orderedByMenu?.[id]) || 0;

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
  const menuById = useMemo(() => new Map((menus || []).map((m) => [String(m._id), m])), [menus]);

  // หมวดตามลำดับ + เมนูที่เลือกได้ในแต่ละหมวด (เมนูหลายหมวดอยู่ได้หลายกลุ่ม), เมนูไม่มีหมวดไปท้ายสุด
  const groups = useMemo(() => {
    const known = sortCategories(categories).map((c) => ({ id: String(c._id), name: c.name, menus: [] }));
    const byId = new Map(known.map((g) => [g.id, g]));
    const none = { id: NO_CATEGORY, name: "ไม่มีหมวดหมู่", menus: [] };
    for (const m of candidates) {
      const hits = menuCategoryIds(m)
        .map((cid) => byId.get(String(cid)))
        .filter(Boolean);
      if (hits.length) hits.forEach((g) => g.menus.push(m));
      else none.menus.push(m);
    }
    return [...known, none].filter((g) => g.menus.length > 0);
  }, [categories, candidates]);

  const orderedCount = candidates.filter((m) => orderedQty(String(m._id)) > 0).length;

  const kw = q.trim().toLowerCase();
  const shownGroups = groups
    .filter((g) => chip === CHIP_ALL || chip === CHIP_ORDERED || g.id === chip)
    .map((g) => ({
      ...g,
      menus: g.menus.filter(
        (m) =>
          (chip !== CHIP_ORDERED || orderedQty(String(m._id)) > 0) &&
          (!kw || String(m.name || "").toLowerCase().includes(kw)),
      ),
    }))
    .filter((g) => g.menus.length > 0);

  const n = order.length;
  const firstIncomplete = order.find((id) => isIncomplete(picked[id]));
  const ready = n > 0 && !firstIncomplete;

  // เลื่อนการ์ดที่เพิ่งเลือกเข้ามาให้เห็น
  useEffect(() => {
    const id = scrollToId.current;
    if (!id) return;
    scrollToId.current = null;
    cardRefs.current[id]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [order]);

  function toggle(id) {
    if (picked[id]) {
      unselect(id);
      return;
    }
    scrollToId.current = id;
    setPicked((prev) => ({ ...prev, [id]: { qty: "", soldOut: false } }));
    setOrder((prev) => [...prev, id]);
  }

  function unselect(id) {
    setPicked((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setOrder((prev) => prev.filter((x) => x !== id));
  }

  function clearAll() {
    setPicked({});
    setOrder([]);
  }

  function patch(id, p) {
    setPicked((prev) => ({ ...prev, [id]: { ...prev[id], ...p } }));
  }

  function add() {
    if (!n) return;
    if (firstIncomplete) {
      cardRefs.current[firstIncomplete]?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    onAdd(
      order.map((menuId) => ({
        menuId,
        limit: picked[menuId].soldOut ? 0 : parseLimit(picked[menuId].qty),
      })),
    );
  }

  function requestClose() {
    if (n > 0 && !window.confirm(`ยกเลิกการเลือก ${n} เมนู?`)) return;
    onClose();
  }

  function onEscape(e) {
    // จอแคบ: Esc ปิด bottom sheet ก่อน
    if (sheetOpen && !window.matchMedia(DESKTOP_MQ).matches) {
      e.preventDefault();
      setSheetOpen(false);
    }
  }

  const chips = [
    { id: CHIP_ALL, label: "ทั้งหมด" },
    ...groups.filter((g) => g.id !== NO_CATEGORY).map((g) => ({ id: g.id, label: g.name, count: g.menus.length })),
    { id: CHIP_ORDERED, label: "มีคนสั่งวันนี้", count: orderedCount },
  ];

  return (
    <Dialog open onOpenChange={(o) => !o && requestClose()}>
      <DialogContent
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          searchRef.current?.focus();
        }}
        onEscapeKeyDown={onEscape}
        className={cx(
          "flex max-w-none flex-col gap-0 overflow-hidden bg-white p-0",
          "h-[100svh] w-screen rounded-none",
          "min-[900px]:h-[min(780px,calc(100svh-2rem))] min-[900px]:w-[min(1040px,calc(100vw-2rem))] min-[900px]:rounded-2xl",
        )}
      >
        <div className="flex-shrink-0 border-b border-admin-border px-5 py-4 pr-12">
          <DialogTitle className="text-lg">เพิ่มเมนูที่จำกัด</DialogTitle>
          <DialogDescription className="mt-1 text-xs text-admin-textMuted">
            {restaurantName} · {dayLabel}
          </DialogDescription>
        </div>

        <div className="relative flex min-h-0 flex-1">
          {/* ───── ซ้าย: เลือกเมนู ───── */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex-shrink-0 space-y-3 px-5 pb-3 pt-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-admin-textMuted" />
                <input
                  ref={searchRef}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="ค้นหาเมนูอาหาร..."
                  aria-label="ค้นหาเมนูอาหาร"
                  className="h-11 w-full rounded-lg border border-admin-border bg-white pl-9 pr-3 text-sm outline-none focus:border-brand-primary"
                />
              </div>
              <div role="group" aria-label="กรองตามหมวดหมู่" className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
                {chips.map((c) => {
                  const on = chip === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setChip(c.id)}
                      className={cx(
                        "inline-flex min-h-[36px] flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] transition",
                        on
                          ? "bg-brand-primaryDark font-semibold text-white"
                          : "border border-admin-border bg-white text-admin-text hover:bg-admin-surfaceMuted",
                      )}
                    >
                      {c.label}
                      {c.count != null && (
                        <span className={cx("tabular-nums", on ? "text-white/80" : "text-admin-textMuted")}>
                          {c.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={cx("min-h-0 flex-1 overflow-y-auto border-t border-admin-border", n > 0 && "max-[899px]:pb-20")}>
              {shownGroups.map((g) => (
                <section key={g.id} aria-label={g.name}>
                  <h4 className="sticky top-0 z-[1] bg-admin-surfaceMuted px-5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-admin-textMuted">
                    {g.name}
                  </h4>
                  <ul>
                    {g.menus.map((m) => {
                      const id = String(m._id);
                      const on = !!picked[id];
                      const cnt = orderedQty(id);
                      return (
                        <li key={`${g.id}:${id}`} className="border-b border-admin-border/60 last:border-b-0">
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() => toggle(id)}
                            className={cx(
                              "flex min-h-[44px] w-full items-center gap-3 px-5 py-1.5 text-left transition",
                              on ? "bg-brand-primary/10" : "hover:bg-admin-surfaceMuted/70",
                            )}
                          >
                            <span
                              aria-hidden="true"
                              className={cx(
                                "flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border",
                                on ? "border-brand-primaryDark bg-brand-primaryDark text-white" : "border-admin-border bg-white",
                              )}
                            >
                              {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                            </span>
                            <MenuImage menu={m} sizes="36px" className="h-9 w-9 flex-shrink-0" />
                            <span className="min-w-0 flex-1 truncate text-sm" title={m.name}>
                              {m.name}
                            </span>
                            {cnt > 0 && (
                              <span className="flex-shrink-0 rounded-full bg-brand-primary/15 px-2 py-0.5 text-xs text-brand-primaryDark">
                                สั่งแล้ว <span className="tabular-nums">{cnt}</span>
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
              {shownGroups.length === 0 && (
                <p className="px-5 py-10 text-center text-sm text-admin-textMuted">
                  {candidates.length === 0 ? "ทุกเมนูที่เปิดใช้งานอยู่ในรายการแล้ว" : "ไม่พบเมนูที่ค้นหา"}
                </p>
              )}
            </div>

            {/* จอแคบ: แถบล่างเปิดรายการที่เลือก */}
            {n > 0 && (
              <div className="absolute inset-x-0 bottom-0 z-[2] border-t border-admin-border bg-white p-3 min-[900px]:hidden">
                <button
                  type="button"
                  onClick={() => setSheetOpen(true)}
                  className="h-12 w-full rounded-xl bg-brand-primaryDark text-sm font-semibold text-white hover:brightness-110"
                >
                  เลือกแล้ว {n} · ตั้งจำนวน
                </button>
              </div>
            )}
          </div>

          {/* จอแคบ: scrim ของ bottom sheet */}
          {sheetOpen && (
            <div
              aria-hidden="true"
              onClick={() => setSheetOpen(false)}
              className="absolute inset-0 z-[3] bg-black/40 min-[900px]:hidden"
            />
          )}

          {/* ───── ขวา: เลือกแล้ว (จอแคบ = bottom sheet) ───── */}
          <div
            className={cx(
              "min-h-0 flex-col bg-admin-surfaceMuted",
              "min-[900px]:flex min-[900px]:w-[380px] min-[900px]:flex-shrink-0 min-[900px]:border-l min-[900px]:border-admin-border",
              "max-[899px]:absolute max-[899px]:inset-x-0 max-[899px]:bottom-0 max-[899px]:z-[4] max-[899px]:max-h-[85%] max-[899px]:rounded-t-2xl max-[899px]:shadow-2xl",
              sheetOpen ? "flex" : "hidden",
            )}
          >
            <div className="flex flex-shrink-0 items-center justify-between gap-2 px-5 pb-2 pt-4">
              <h4 className="text-[15px] font-bold text-admin-text">เลือกแล้ว {n} เมนู</h4>
              <div className="flex items-center gap-1">
                {n > 0 && (
                  <button
                    type="button"
                    onClick={clearAll}
                    className="min-h-[36px] rounded-lg px-2 text-[13px] text-brand-primaryDark hover:underline"
                  >
                    ล้างทั้งหมด
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  aria-label="ปิดรายการที่เลือก"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-admin-textMuted hover:bg-white min-[900px]:hidden"
                >
                  <ChevronDown className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-4">
              {n === 0 && (
                <p className="rounded-xl border border-dashed border-admin-border bg-white/60 px-4 py-8 text-center text-sm text-admin-textMuted">
                  เลือกเมนูจากด้านซ้าย แล้วใส่จำนวนที่ร้านมีวันนี้
                </p>
              )}
              {order.map((id) => (
                <PickedCard
                  key={id}
                  cardRef={(el) => {
                    if (el) cardRefs.current[id] = el;
                    else delete cardRefs.current[id];
                  }}
                  menu={menuById.get(id)}
                  p={picked[id]}
                  ordered={orderedQty(id)}
                  onPatch={(p) => patch(id, p)}
                  onRemove={() => unselect(id)}
                />
              ))}
            </div>

            <div className="flex flex-shrink-0 gap-3 border-t border-admin-border bg-white px-5 py-4">
              <button
                type="button"
                onClick={requestClose}
                className="min-h-[44px] flex-1 rounded-xl border border-admin-border bg-white px-4 text-sm font-medium hover:bg-admin-surfaceMuted"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={add}
                disabled={!ready}
                className="min-h-[44px] flex-[2] rounded-xl bg-brand-primaryDark px-4 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50"
              >
                เพิ่ม {n} เมนู
              </button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PickedCard({ cardRef, menu, p, ordered, onPatch, onRemove }) {
  const name = menu?.name || "เมนู";
  const qty = p.soldOut ? 0 : parseLimit(p.qty);
  const incomplete = isIncomplete(p);
  const diff = qty === null ? null : qty - ordered;

  let hint = null;
  if (diff !== null && !(p.soldOut && ordered === 0)) {
    if (diff > 0) hint = <span className="text-xs text-green-700">เหลือ {diff}</span>;
    else if (diff < 0) hint = <span className="text-xs font-semibold text-orange-700">เกิน {-diff}</span>;
    else hint = <span className="text-xs text-admin-textMuted">ครบจำนวนแล้ว</span>;
  }

  const cur = parseLimit(p.qty) ?? 0;
  const stepBtn =
    "inline-flex h-11 w-11 items-center justify-center rounded-lg border border-admin-border bg-white text-lg disabled:opacity-40 min-[900px]:h-[38px] min-[900px]:w-[38px]";

  return (
    <div ref={cardRef}>
      <div
        className={cx(
          "rounded-xl border bg-white p-3",
          incomplete ? "border-orange-400 ring-1 ring-orange-300" : "border-admin-border",
        )}
      >
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-semibold" title={name}>
            {name}
          </span>
          <span className="flex-shrink-0 text-xs text-admin-textMuted">
            สั่งแล้ว <span className="tabular-nums">{ordered}</span>
          </span>
          <button
            type="button"
            onClick={onRemove}
            aria-label="เอาออกจากรายการที่เลือก"
            className="-mr-1 inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg text-admin-textMuted hover:bg-admin-surfaceMuted min-[900px]:h-8 min-[900px]:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className={cx("flex items-center gap-1", p.soldOut && "opacity-50")}>
            <button
              type="button"
              disabled={p.soldOut || cur <= 0}
              onClick={() => onPatch({ qty: String(Math.max(0, cur - 1)) })}
              aria-label={`ลดจำนวน ${name}`}
              className={stepBtn}
            >
              −
            </button>
            <input
              type="text"
              inputMode="numeric"
              value={p.soldOut ? "0" : p.qty}
              disabled={p.soldOut}
              onChange={(e) => onPatch({ qty: e.target.value.replace(/[^\d]/g, "").slice(0, 4) })}
              aria-label={`จำนวนของ ${name}`}
              placeholder="-"
              className="h-11 w-16 rounded-lg border border-admin-border bg-white text-center text-sm tabular-nums outline-none focus:border-brand-primary disabled:bg-admin-surfaceMuted min-[900px]:h-[38px]"
            />
            <button
              type="button"
              disabled={p.soldOut || cur >= STOCK_INPUT_MAX}
              onClick={() => onPatch({ qty: String(cur + 1) })}
              aria-label={`เพิ่มจำนวน ${name}`}
              className={stepBtn}
            >
              +
            </button>
          </div>
          {hint}
          <button
            type="button"
            aria-pressed={p.soldOut}
            onClick={() => onPatch(p.soldOut ? { soldOut: false, qty: "" } : { soldOut: true })}
            className={cx(
              "ml-auto min-h-[44px] rounded-lg px-3 text-[13px] min-[900px]:min-h-[38px]",
              p.soldOut
                ? "bg-red-600 font-semibold text-white"
                : "border border-red-200 bg-white text-red-700 hover:bg-red-50",
            )}
          >
            {p.soldOut ? "หมดวันนี้" : "หมด"}
          </button>
        </div>
      </div>
      {incomplete && <p className="mt-1 px-1 text-xs text-orange-700">ใส่จำนวน หรือกด &quot;หมด&quot;</p>}
    </div>
  );
}
