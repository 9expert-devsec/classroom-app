"use client";

// MS-1: แท็บ "Stock วันนี้" — จำนวนเมนูต่อวันของร้านคูปอง
//   แสดงเฉพาะเมนูที่มีแถวของวันที่เลือก (เมนูอื่น = ขายได้ไม่จำกัด)
//   การแก้ไขทั้งหมดพักไว้ก่อน (staged) แล้วบันทึกครั้งเดียวด้วย PUT · วันที่ผ่านมาแล้วดูได้อย่างเดียว

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Loader2, PackageCheck, Plus } from "lucide-react";
import PrimaryButton from "@/components/ui/PrimaryButton";
import { MenuImage } from "../MenuBits";
import { isRecommendedCategory, menuCategoryIds, sortCategories } from "../menuUi";
import StockPickerModal from "./StockPickerModal";
import {
  CHIP_CLASS,
  STOCK_INPUT_MAX,
  addDaysYMD,
  fetchStock,
  formatDayTH,
  parseLimit,
  saveStock,
  stockStatus,
} from "./stockUi";

function cx(...a) {
  return a.filter(Boolean).join(" ");
}

/* ---------------- small parts ---------------- */

function StatusChip({ status }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span
        className={cx(
          "inline-flex w-fit whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
          status.kind === "left" ? "bg-green-100 text-green-700" : CHIP_CLASS[status.kind],
        )}
      >
        {status.label}
      </span>
      {status.kind === "left" && (
        <span className="block h-1.5 w-20 overflow-hidden rounded-full bg-green-100" aria-hidden="true">
          <span
            className="block h-full rounded-full bg-green-500"
            style={{ width: `${Math.round(Math.min(1, status.ratio) * 100)}%` }}
          />
        </span>
      )}
      {status.kind === "over" && (
        <span className="text-[11px] text-orange-700">ออเดอร์เดิมไม่ถูกยกเลิก</span>
      )}
    </div>
  );
}

function LimitStepper({ value, onChange, disabled, menuName, size = "md" }) {
  const n = parseLimit(value);
  const dim = size === "lg" ? "h-11 w-11" : "h-8 w-8";
  const btn = cx(
    dim,
    "inline-flex flex-shrink-0 items-center justify-center rounded-lg border border-admin-border bg-white text-base text-admin-text hover:bg-admin-surfaceMuted disabled:cursor-not-allowed disabled:opacity-40",
  );
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        className={btn}
        disabled={disabled || n === null || n <= 0}
        onClick={() => onChange(String(Math.max(0, (n ?? 0) - 1)))}
        aria-label={`ลดจำนวน ${menuName}`}
      >
        −
      </button>
      <input
        type="text"
        inputMode="numeric"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, "").slice(0, 4))}
        aria-label={`จำนวนวันนี้ของ ${menuName}`}
        className={cx(
          size === "lg" ? "h-11 w-16" : "h-8 w-14",
          "rounded-lg border bg-white text-center text-sm tabular-nums outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20 disabled:bg-admin-surfaceMuted",
          n === null && !disabled ? "border-red-400" : "border-admin-border",
        )}
      />
      <button
        type="button"
        className={btn}
        disabled={disabled || (n !== null && n >= STOCK_INPUT_MAX)}
        onClick={() => onChange(String(Math.min(STOCK_INPUT_MAX, (n ?? 0) + 1)))}
        aria-label={`เพิ่มจำนวน ${menuName}`}
      >
        +
      </button>
    </div>
  );
}

function RowActions({ row, readOnly, onSoldOut, onRemove, size = "md" }) {
  if (readOnly) return null;
  const h = size === "lg" ? "h-11 px-3" : "h-8 px-2.5";
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {row.isActive && parseLimit(row.limitInput) !== 0 && (
        <button
          type="button"
          onClick={onSoldOut}
          className={cx(h, "rounded-lg border border-red-200 bg-white text-xs font-medium text-red-700 hover:bg-red-50")}
        >
          หมดวันนี้
        </button>
      )}
      <button
        type="button"
        onClick={onRemove}
        className={cx(h, "rounded-lg border border-admin-border bg-white text-xs text-admin-textMuted hover:bg-admin-surfaceMuted")}
      >
        เอาออก
      </button>
    </div>
  );
}

function CategoryChip({ menuCats }) {
  const c = menuCats[0];
  if (!c) return null;
  return (
    <span
      className={cx(
        "inline-flex max-w-full truncate rounded-md px-2 py-0.5 text-[11px] font-medium",
        isRecommendedCategory(c) ? "bg-orange-100 text-orange-700" : "bg-brand-primary/15 text-brand-primaryDark",
      )}
    >
      {c.name}
    </span>
  );
}

function DraftNote({ row }) {
  if (row.isNew) return <span className="text-[11px] font-medium text-brand-primaryDark">เพิ่มใหม่ · ยังไม่บันทึก</span>;
  if (row.changed) return <span className="text-[11px] font-medium text-brand-primaryDark">แก้ไขแล้ว · ยังไม่บันทึก</span>;
  return null;
}

/* ---------------- tab ---------------- */

export default function StockTab({ restaurantId, restaurantName, menus, categories, onTodayChanged }) {
  const [data, setData] = useState(null);
  const [day, setDay] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  // menuId -> { limit: string, isNew: bool }
  const [draft, setDraft] = useState({});
  const [removed, setRemoved] = useState(() => new Set());
  const [saving, setSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const reqId = useRef(0);

  const load = useCallback(
    async (nextDay) => {
      const id = ++reqId.current;
      setLoading(true);
      setLoadError("");
      try {
        const payload = await fetchStock(restaurantId, nextDay);
        if (id !== reqId.current) return;
        setData(payload);
        setDay(payload.day);
        setDraft({});
        setRemoved(new Set());
        if (payload.day === payload.today) onTodayChanged?.(payload);
      } catch (err) {
        if (id !== reqId.current) return;
        setLoadError(err?.message || "โหลดจำนวนเมนูต่อวันไม่สำเร็จ");
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [restaurantId, onTodayChanged],
  );

  useEffect(() => {
    load("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId]);

  const today = data?.today || "";
  const readOnly = !!data?.readOnly;
  const isToday = !!day && day === today;
  const ordered = useMemo(() => data?.orderedByMenu || {}, [data]);

  const orderedCats = useMemo(() => sortCategories(categories), [categories]);
  const catById = useMemo(() => new Map(orderedCats.map((c) => [String(c._id), c])), [orderedCats]);
  const menuById = useMemo(() => new Map((menus || []).map((m) => [String(m._id), m])), [menus]);

  const catsOf = useCallback(
    (ids) => {
      const mine = new Set(ids || []);
      return orderedCats.filter((c) => mine.has(String(c._id)) && c.isActive !== false);
    },
    [orderedCats],
  );

  // แถวที่แสดง = แถวจาก server (ไม่ถูกเอาออก) + แถวที่เพิ่มใหม่ — ค่าที่ยังไม่บันทึกทับค่าจาก server
  const rows = useMemo(() => {
    const out = [];
    for (const r of data?.rows || []) {
      if (removed.has(r.menuId)) continue;
      const d = draft[r.menuId];
      const limitInput = d ? d.limit : String(r.limit);
      const n = parseLimit(limitInput);
      out.push({
        ...r,
        menuCats: catsOf(r.categoryIds),
        limitInput,
        isNew: false,
        changed: !!d && n !== r.limit,
        valid: n !== null,
      });
    }
    for (const [menuId, d] of Object.entries(draft)) {
      if (!d.isNew) continue;
      const m = menuById.get(menuId);
      const n = parseLimit(d.limit);
      out.push({
        menuId,
        limit: n ?? 0,
        used: Number(ordered[menuId]) || 0,
        name: m?.name || "",
        imageUrl: m?.imageUrl || "",
        categoryIds: menuCategoryIds(m),
        menuCats: catsOf(menuCategoryIds(m)),
        isActive: m?.isActive !== false,
        limitInput: d.limit,
        isNew: true,
        changed: true,
        valid: n !== null,
      });
    }
    return out;
  }, [data, draft, removed, menuById, ordered, catsOf]);

  const changedRows = rows.filter((r) => r.changed);
  const nEdit = changedRows.filter((r) => !r.isNew).length;
  const nNew = changedRows.filter((r) => r.isNew).length;
  const nRemove = removed.size;
  const dirty = nEdit + nNew + nRemove > 0;
  const invalid = changedRows.some((r) => !r.valid);

  function setLimit(menuId, value) {
    setDraft((prev) => {
      const cur = prev[menuId];
      return { ...prev, [menuId]: { limit: value, isNew: !!cur?.isNew } };
    });
  }

  function removeRow(row) {
    setDraft((prev) => {
      const next = { ...prev };
      delete next[row.menuId];
      return next;
    });
    if (!row.isNew) setRemoved((prev) => new Set(prev).add(row.menuId));
  }

  function discard() {
    setDraft({});
    setRemoved(new Set());
  }

  function goDay(next) {
    if (!next || next === day || loading) return;
    if (dirty && !confirm("มีการเปลี่ยนแปลงที่ยังไม่บันทึก ต้องการทิ้งการเปลี่ยนแปลงหรือไม่?")) return;
    load(next);
  }

  function addPicked(picked) {
    setDraft((prev) => {
      const next = { ...prev };
      for (const p of picked) next[p.menuId] = { limit: String(p.limit), isNew: true };
      return next;
    });
    setPickerOpen(false);
  }

  async function save() {
    if (!dirty || invalid || saving || readOnly) return;
    setSaving(true);
    try {
      const payload = await saveStock(restaurantId, {
        day,
        upserts: changedRows.map((r) => ({ menuId: r.menuId, limit: parseLimit(r.limitInput) })),
        removals: [...removed],
      });
      setData(payload);
      setDraft({});
      setRemoved(new Set());
      if (payload.day === payload.today) onTodayChanged?.(payload);
      toast.success(`บันทึกจำนวนเมนูของ ${formatDayTH(payload.day)} แล้ว`);
    } catch (err) {
      console.error(err);
      toast.error(err?.message || "บันทึกจำนวนเมนูต่อวันไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  }

  const excludeIds = useMemo(() => {
    const s = new Set((data?.rows || []).map((r) => r.menuId));
    for (const id of Object.keys(draft)) s.add(id);
    return s;
  }, [data, draft]);

  const summary = [nEdit && `แก้ไข ${nEdit}`, nNew && `เพิ่ม ${nNew}`, nRemove && `เอาออก ${nRemove}`]
    .filter(Boolean)
    .join(" · ");

  /* ---------------- render ---------------- */

  const toolbar = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <div className="flex items-center gap-1 rounded-xl border border-admin-border bg-white p-1">
          <button
            type="button"
            onClick={() => goDay(addDaysYMD(day, -1))}
            disabled={!day || loading}
            aria-label="วันก่อนหน้า"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-admin-text hover:bg-admin-surfaceMuted disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[7.5rem] px-1 text-center text-sm font-semibold text-admin-text">
            {day ? formatDayTH(day) : "…"}
          </span>
          {isToday ? (
            <span className="rounded-full bg-brand-primary/15 px-2 py-0.5 text-[11px] font-semibold text-brand-primaryDark">
              วันนี้
            </span>
          ) : today ? (
            <button
              type="button"
              onClick={() => goDay(today)}
              className="rounded-full border border-admin-border px-2 py-0.5 text-[11px] text-admin-textMuted hover:bg-admin-surfaceMuted"
            >
              ไปวันนี้
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => goDay(addDaysYMD(day, 1))}
            disabled={!day || loading}
            aria-label="วันถัดไป"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-admin-text hover:bg-admin-surfaceMuted disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <p className="min-w-0 text-xs text-admin-textMuted">
          เมนูที่ไม่อยู่ในรายการนี้ = ขายได้ไม่จำกัด · ใช้กับวันที่เลือกเท่านั้น
        </p>
      </div>
      {!readOnly && rows.length > 0 && (
        <PrimaryButton onClick={() => setPickerOpen(true)} disabled={loading || !data}>
          <Plus className="h-4 w-4" />
          เพิ่มเมนูที่จำกัด
        </PrimaryButton>
      )}
    </div>
  );

  let body;
  if (loading && !data) {
    body = <p className="py-10 text-center text-sm text-admin-textMuted">กำลังโหลด...</p>;
  } else if (loadError) {
    body = (
      <div className="flex items-center justify-between gap-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">
        <span>{loadError}</span>
        <button type="button" onClick={() => load(day)} className="font-semibold underline underline-offset-2">
          ลองใหม่
        </button>
      </div>
    );
  } else if (rows.length === 0) {
    body = (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-admin-border bg-white px-4 py-12 text-center">
        <PackageCheck className="h-8 w-8 text-admin-textMuted" />
        <div className="text-sm font-semibold text-admin-text">
          {isToday ? "วันนี้ทุกเมนูขายได้ไม่จำกัด" : "วันนั้นทุกเมนูขายได้ไม่จำกัด"}
        </div>
        {!readOnly && (
          <>
            <div className="max-w-md text-xs text-admin-textMuted">
              ถ้าร้านแจ้งว่าบางเมนูมีจำนวนจำกัดหรือหมด ให้เพิ่มเมนูนั้นเข้ามาที่นี่
            </div>
            <PrimaryButton onClick={() => setPickerOpen(true)} disabled={loading}>
              <Plus className="h-4 w-4" />
              เพิ่มเมนูที่จำกัด
            </PrimaryButton>
          </>
        )}
        {nRemove > 0 && (
          <div className="text-xs text-admin-textMuted">เอาออก {nRemove} เมนู · ยังไม่บันทึก</div>
        )}
      </div>
    );
  } else {
    body = (
      <>
        {/* ≥ md: ตาราง */}
        <div className="hidden overflow-x-auto rounded-2xl border border-admin-border bg-white md:block">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-admin-surfaceMuted text-left text-xs text-admin-textMuted">
              <tr>
                <th className="px-3 py-2 font-medium">เมนู</th>
                <th className="px-3 py-2 text-center font-medium">สั่งแล้ว</th>
                <th className="px-3 py-2 font-medium">จำนวนวันนี้</th>
                <th className="px-3 py-2 font-medium">สถานะ</th>
                <th className="px-3 py-2 text-right font-medium">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const st = stockStatus({ limit: parseLimit(r.limitInput) ?? r.limit, used: r.used, isActive: r.isActive });
                return (
                  <tr
                    key={r.menuId}
                    className={cx(
                      "border-t border-admin-border/60",
                      st.kind === "over" && "bg-orange-50",
                      !r.isActive && "opacity-60",
                    )}
                  >
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-3">
                        <MenuImage menu={r} sizes="40px" className="h-10 w-10 flex-shrink-0" />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-admin-text" title={r.name}>
                            {r.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <CategoryChip menuCats={r.menuCats} />
                            <DraftNote row={r} />
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums">{r.used}</td>
                    <td className="px-3 py-2">
                      {readOnly ? (
                        <span className="tabular-nums">{r.limit}</span>
                      ) : (
                        <LimitStepper
                          value={r.limitInput}
                          disabled={!r.isActive || saving}
                          menuName={r.name}
                          onChange={(v) => setLimit(r.menuId, v)}
                        />
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <StatusChip status={st} />
                    </td>
                    <td className="px-3 py-2">
                      <RowActions
                        row={r}
                        readOnly={readOnly || saving}
                        onSoldOut={() => setLimit(r.menuId, "0")}
                        onRemove={() => removeRow(r)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* < md: การ์ด */}
        <div className="flex flex-col gap-2 md:hidden">
          {rows.map((r) => {
            const st = stockStatus({ limit: parseLimit(r.limitInput) ?? r.limit, used: r.used, isActive: r.isActive });
            return (
              <div
                key={r.menuId}
                className={cx(
                  "rounded-2xl border border-admin-border bg-white p-3",
                  st.kind === "over" && "border-orange-200 bg-orange-50",
                  !r.isActive && "opacity-60",
                )}
              >
                <div className="flex items-start gap-3">
                  <MenuImage menu={r} sizes="48px" className="h-12 w-12 flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-sm font-semibold text-admin-text">{r.name}</div>
                    <div className="mt-0.5 text-xs text-admin-textMuted">
                      สั่งแล้ว <span className="font-semibold tabular-nums text-admin-text">{r.used}</span>
                    </div>
                    <DraftNote row={r} />
                  </div>
                  <StatusChip status={st} />
                </div>
                {readOnly ? (
                  <div className="mt-2 text-xs text-admin-textMuted">
                    จำนวนวันนั้น <span className="font-semibold tabular-nums text-admin-text">{r.limit}</span>
                  </div>
                ) : (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <LimitStepper
                      size="lg"
                      value={r.limitInput}
                      disabled={!r.isActive || saving}
                      menuName={r.name}
                      onChange={(v) => setLimit(r.menuId, v)}
                    />
                    <RowActions
                      size="lg"
                      row={r}
                      readOnly={saving}
                      onSoldOut={() => setLimit(r.menuId, "0")}
                      onRemove={() => removeRow(r)}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <p className="text-xs text-admin-textMuted">
          “เอาออก” = กลับเป็นไม่จำกัด ออเดอร์ที่สั่งไปแล้วไม่กระทบ · วันที่ผ่านมาแล้วดูได้อย่างเดียว
        </p>
      </>
    );
  }

  return (
    <div className="space-y-4">
      {toolbar}
      {readOnly && (
        <p className="rounded-xl bg-admin-surfaceMuted px-3 py-2 text-xs text-admin-textMuted">
          วันที่ผ่านมาแล้ว — ดูได้อย่างเดียว
        </p>
      )}
      {body}

      {/* SB-1: แถบบันทึกเป็นพื้นผิวเดียว (ขอบ + มุม + เงาของตัวเอง) ลอยห่างขอบล่าง 16px
          ไม่ใช้ -mx/-mb ดึงไปทับขอบการ์ด ไม่งั้นขอบล่างการ์ดโผล่ใต้แถบเป็นสองชั้น */}
      {dirty && !readOnly && (
        <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-admin-border bg-white px-4 py-3 shadow-[0_4px_16px_rgba(13,27,42,0.10)]">
          <span className="text-sm text-admin-text">
            {summary} เมนู <span className="text-admin-textMuted">ยังไม่บันทึก</span>
            {invalid && <span className="ml-2 text-xs text-red-600">กรอกจำนวนให้ครบทุกแถว</span>}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={discard}
              disabled={saving}
              className="h-11 rounded-xl border border-admin-border bg-white px-4 text-sm font-medium hover:bg-admin-surfaceMuted disabled:opacity-50 md:h-10"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={save}
              disabled={saving || invalid}
              className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-brand-primaryDark px-4 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50 md:h-10"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              บันทึกการเปลี่ยนแปลง
            </button>
          </div>
        </div>
      )}

      {pickerOpen && data && (
        <StockPickerModal
          restaurantName={restaurantName}
          dayLabel={formatDayTH(day)}
          isToday={isToday}
          menus={menus}
          categories={categories}
          excludeIds={excludeIds}
          orderedByMenu={ordered}
          onClose={() => setPickerOpen(false)}
          onAdd={addPicked}
        />
      )}
    </div>
  );
}
