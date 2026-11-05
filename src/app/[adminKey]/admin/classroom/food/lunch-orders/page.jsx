"use client";

// หน้า "ติดตามการสั่งอาหาร" — ออเดอร์อาหารกลางวันของวันหนึ่ง แยกตามคลาส
// C1: ไม่มี "เปิดพิเศษ" แล้ว
// R3b: หน้าตาใหม่ (การ์ดสถานะ / การ์ดคลาสพับได้ / drawer รายละเอียด)
// R2a-2: ปุ่มของแต่ละแถวมาจาก server (row.actions) — ดู QR / Regenerate QR / ยกเลิกคูปอง /
//        ยกเลิกเพื่อแก้ไขออเดอร์ / ออก QR ใหม่ / ส่งมอบ / รับคืน ผ่าน /api/admin/lunch/*
// R3: โยกไปร้านอื่น — เมนู ⋯ ของแถว หรือเลือกหลายคน (checkbox เฉพาะแถวที่ server บอกว่าโยกได้)
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, CalendarDays, RefreshCw, Search, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { LUNCH_STATUS_LABELS } from "@/components/shared/LunchStatusBadge";
import CouponCode from "@/app/lunch/[token]/_components/CouponCode";
import { ConfirmModal } from "@/components/admin/lunch/LunchModals";
import { safeJson, postLunchAdmin } from "@/components/admin/lunch/lunchApi";
import { FINAL_CLOSE_HHMM } from "@/lib/lunchConfig";

import { STATUS_KEYS, STATUS_META, canReassign } from "./_components/lunchOrdersUi";
import ClassSection from "./_components/ClassSection";
import OrderDrawer from "./_components/OrderDrawer";
import QrLinkModal from "./_components/QrLinkModal";
import { AwaitingReturnPanel, CodeSearchResult } from "./_components/CrossDayPanels";
import ReassignDialog from "./_components/ReassignDialog";

const POLL_MS = 30_000;
// R3-1: "รอรับคืน" = แถวที่มีคูปองกระดาษรอรับคืน (กรองที่ server)
const STATUS_FILTERS = ["all", ...STATUS_KEYS, "awaiting_return"];
const FILTER_LABELS = { all: "ทั้งหมด", awaiting_return: "รอรับคืน" };

const FIELD =
  "mt-1.5 h-10 w-full rounded-xl border border-admin-border bg-white px-3 text-sm text-admin-text outline-none focus:border-brand-primary";

function todayBkk() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** ผลของการยกเลิกต่อคูปอง (บรรทัดเพิ่มในโมดัลยืนยัน) — "" = ไม่มีคูปองให้จัดการ */
function couponEffectLine(row) {
  if (row.stockStatus === "handed_out") {
    return "คูปองกระดาษถูกส่งมอบแล้ว ต้องรับคืนจากผู้เรียน (รอรับคืน)";
  }
  if (row.stockStatus === "assigned") return "รหัสคูปองกระดาษจะคืนเข้าคลัง";
  if (row.couponSource === "ecoupon" && row.couponCode) {
    return "e-coupon นี้จะถูกยกเลิก (void) ร้านรับไม่ได้";
  }
  return "";
}

/* ---------------- confirm dialogs ---------------- */

// ทุก action ที่เปลี่ยนสถานะต้องยืนยันก่อน และบอกผลที่จะเกิดขึ้น
// R3x-3: lines(row, final) — final = เวลาปิดที่ใช้จริงจาก server (data.closeTimes.final)
const CONFIRM = {
  cancelCoupon: {
    title: (r) => `ยกเลิกคูปองของ ${r.name}?`,
    confirmLabel: "ยืนยันยกเลิกคูปอง",
    lines: (r) => [
      "ผู้เรียนจะเปลี่ยนเป็น ไม่รับอาหาร และจะขึ้นใน Food Report เป็นไม่รับอาหาร",
      couponEffectLine(r),
    ],
    path: "/api/admin/lunch/cancel-coupon",
    body: (r) => ({ orderId: r.orderId }),
    qrTitle: null,
  },
  cancelForEdit: {
    title: (r) => `ยกเลิกเพื่อแก้ไขออเดอร์ของ ${r.name}?`,
    confirmLabel: "ยกเลิกและออก QR ใหม่",
    lines: (r, final) => [
      `ออเดอร์เดิมจะถูกยกเลิก และออก QR ใหม่ให้สั่งได้ภายใน 10 นาที (ไม่เกิน ${final})`,
      couponEffectLine(r),
    ],
    path: "/api/admin/lunch/cancel-for-edit",
    body: (r) => ({ orderId: r.orderId }),
    qrTitle: "ออก QR ใหม่เพื่อแก้ไขออเดอร์",
  },
  regenerate: {
    title: (r) => `Regenerate QR ของ ${r.name}?`,
    confirmLabel: "ยืนยัน Regenerate QR",
    lines: (r) => [
      "QR เดิมจะใช้ไม่ได้ทันที ถ้าผู้เรียนเปิดหน้าสั่งค้างไว้ รายการที่เลือกไว้จะหายไป เวลาปิดรับเท่าเดิม",
      r.deadlineHM ? `ส่งก่อน ${r.deadlineHM} น. (เท่าเดิม)` : "",
    ],
    path: "/api/admin/lunch/regenerate",
    body: (r) => ({ orderId: r.orderId }),
    qrTitle: "Regenerate QR แล้ว",
  },
  issue: {
    title: (r) => `ออก QR ใหม่ให้ ${r.name}?`,
    confirmLabel: "ออก QR ใหม่",
    lines: (r, final) => [
      r.latestCancelReason === "admin_cancel_for_edit" ||
      (!r.latestCancelReason && r.cancelledByAdmin)
        ? `สั่งได้ภายใน 10 นาที (ไม่เกิน ${final})`
        : "สั่งได้ถึงเวลาปิดรับปกติของวันนี้",
    ],
    path: "/api/admin/lunch/issue",
    body: (r) => ({ classId: r.classId, studentId: r.studentId }),
    qrTitle: "ออก QR ใหม่แล้ว",
  },
};

/* ---------------- header bits ---------------- */

function StatusCards({ counts, active, onPick }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" data-testid="status-chips">
      {STATUS_KEYS.map((s) => {
        const m = STATUS_META[s];
        const on = active === s;
        return (
          <button
            key={s}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(on ? "all" : s)}
            className={`flex min-w-0 items-center gap-3 rounded-2xl border p-3 text-left transition sm:p-4 ${m.card} ${
              on ? `ring-2 ${m.ring}` : "hover:brightness-[0.98]"
            }`}
          >
            <span
              className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${m.icon}`}
            >
              <m.Icon className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className={`block truncate text-sm font-semibold ${m.text}`}>
                {LUNCH_STATUS_LABELS[s]}
              </span>
              <span className="block text-admin-text">
                <span className="text-2xl font-semibold tabular-nums">{counts[s] ?? 0}</span>{" "}
                <span className="text-sm">คน</span>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- page ---------------- */

export default function LunchOrdersPage() {
  const [date, setDate] = useState(todayBkk);
  const [classId, setClassId] = useState("");
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [qDebounced, setQDebounced] = useState("");

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [updatedAt, setUpdatedAt] = useState(null);

  const [confirm, setConfirm] = useState(null); // { kind: keyof CONFIRM, row }
  const [confirmError, setConfirmError] = useState("");
  const [qr, setQr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [stockAction, setStockAction] = useState(null); // { kind: "handout" | "return", row }
  const [stockError, setStockError] = useState("");

  const [collapsed, setCollapsed] = useState(() => new Set());
  const [selectedId, setSelectedId] = useState("");
  // R2a-2: เพิ่มทุกครั้งหลังทำรายการ -> drawer โหลดประวัติใหม่
  const [timelineKey, setTimelineKey] = useState(0);
  // R3: แถวที่เลือกไว้โยก (orderId) + แถวที่กำลังโยกในโมดัล
  const [checkedIds, setCheckedIds] = useState(() => new Set());
  const [reassignRows, setReassignRows] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  // R2b: ผลค้นหารหัสคูปองข้ามวัน + รายการรอรับคืนทุกวัน (โหลดพร้อมรายการหลัก)
  const [codeHit, setCodeHit] = useState(null); // { found, code, primary, history }
  const [awaiting, setAwaiting] = useState([]);
  const [showAwaiting, setShowAwaiting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ date, status });
      if (classId) p.set("classId", classId);
      if (qDebounced) p.set("q", qDebounced);
      const [res, codeRes, awaitRes] = await Promise.all([
        fetch(`/api/admin/lunch/orders?${p}`, { cache: "no-store" }),
        // คำค้นที่ตรงกับรหัสคูปอง (ตรงตัว) ค้นทุกวัน — ชื่อ / อื่น ๆ ยังค้นแบบเดิมในรายการหลัก
        qDebounced
          ? fetch(`/api/admin/lunch/code-search?${new URLSearchParams({ code: qDebounced })}`, {
              cache: "no-store",
            })
          : null,
        fetch("/api/admin/lunch/awaiting-return", { cache: "no-store" }),
      ]);
      const json = await safeJson(res);
      if (!res.ok) {
        setLoadError(json.error || "โหลดข้อมูลไม่สำเร็จ");
        return;
      }
      setData(json);
      setLoadError("");
      setUpdatedAt(new Date());

      const codeJson = codeRes && codeRes.ok ? await safeJson(codeRes) : null;
      setCodeHit(codeJson?.found ? codeJson : null);
      if (awaitRes.ok) setAwaiting((await safeJson(awaitRes)).items || []);
    } catch {
      setLoadError("เชื่อมต่อไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, [date, status, classId, qDebounced]);

  // โหลดทันทีเมื่อเปลี่ยนตัวกรอง + ทุก 30 วินาที
  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const groups = useMemo(() => {
    if (!data) return [];
    const byClass = new Map();
    for (const it of data.items || []) {
      if (!byClass.has(it.classId)) byClass.set(it.classId, []);
      byClass.get(it.classId).push(it);
    }
    return (data.classes || [])
      .filter((c) => byClass.has(c.id))
      .map((c) => ({
        ...c,
        rows: byClass.get(c.id).sort((a, b) => a.name.localeCompare(b.name)),
      }));
  }, [data]);

  // แถวที่เลือก = ข้อมูลล่าสุดหลังรีเฟรช; หายจากรายการ (เช่นถูกกรองออก) -> drawer ปิด
  // R2b: แถวหลักของผลค้นหารหัสคูปอง (อาจเป็นวันอื่น) เปิด drawer ได้เหมือนแถวปกติ
  const selected = useMemo(() => {
    if (!selectedId) return null;
    const fromList = (data?.items || []).find((it) => it.orderId === selectedId);
    if (fromList) return fromList;
    return codeHit?.primary?.orderId === selectedId ? codeHit.primary : null;
  }, [data, codeHit, selectedId]);
  const closeDrawer = useCallback(() => setSelectedId(""), []);

  // R3: แถวที่เลือก = ข้อมูลล่าสุดหลังรีเฟรช และยังโยกได้อยู่ (แถวที่โยกไม่ได้แล้วหลุดออกเอง)
  const checkedRows = useMemo(
    () => (data?.items || []).filter((it) => checkedIds.has(it.orderId) && canReassign(it)),
    [data, checkedIds],
  );
  const checkedSet = useMemo(() => new Set(checkedRows.map((r) => r.orderId)), [checkedRows]);
  const onCheck = useCallback((rows, on) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      for (const r of rows) {
        if (on && canReassign(r)) next.add(r.orderId);
        else next.delete(r.orderId);
      }
      return next;
    });
  }, []);

  async function onReassignDone(res) {
    const n = res?.moved?.length || 0;
    setReassignRows(null);
    setCheckedIds(new Set());
    toast.success(`โยกไปร้าน ${res?.target?.name || ""} แล้ว ${n} คน`);
    setTimelineKey((k) => k + 1);
    await load();
  }

  const post = postLunchAdmin;

  // P4b: ส่งมอบ / รับคืน (ยืนยันก่อนทุกครั้ง)
  async function confirmStockAction() {
    const { kind, row } = stockAction;
    setBusy(true);
    setStockError("");
    try {
      if (kind === "handout") {
        await post("/api/admin/lunch/handout", { orderId: row.orderId });
      } else {
        await post("/api/admin/lunch/return", { codeId: row.stockCodeId });
      }
      setStockAction(null);
      setTimelineKey((k) => k + 1);
      await load();
    } catch (e) {
      setStockError(e.message);
    } finally {
      setBusy(false);
    }
  }

  // R2a-2: QR modal — คลาส/ห้องจากรายชื่อคลาสของวันนั้น
  const classById = useMemo(
    () => new Map((data?.classes || []).map((c) => [c.id, c])),
    [data],
  );
  function openQr(title, row, res) {
    const c = classById.get(row.classId);
    setQr({
      title,
      url: res.qrUrl,
      name: row.name,
      nickname: row.nickname,
      // แถวจากผลค้นหาข้ามวันไม่มีในรายชื่อคลาสของวันที่เลือก -> ใช้ชื่อคลาสของแถวเอง
      className: c?.name || row.className || "",
      room: c?.room || row.room || "",
      status: res.status || "pending",
      deadlineAt: res.deadlineAt || null,
      finalLabel: data?.closeTimes?.final || FINAL_CLOSE_HHMM,
    });
  }

  // ดู QR: ไม่เปลี่ยนสถานะ จึงไม่ต้องยืนยัน (server ลง audit ทุกครั้ง)
  async function viewQr(row) {
    setBusy(true);
    setActionError("");
    try {
      const r = await post("/api/admin/lunch/qr", { orderId: row.orderId });
      openQr("QR สั่งอาหาร", row, r);
    } catch (e) {
      setActionError(`${row.name}: ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function runConfirm() {
    const { kind, row } = confirm;
    const def = CONFIRM[kind];
    setBusy(true);
    setConfirmError("");
    try {
      const r = await post(def.path, def.body(row));
      setConfirm(null);
      // Regenerate / ยกเลิกเพื่อแก้ไข / ออก QR ใหม่ -> เปิด QR ของใบใหม่ทันที
      if (def.qrTitle && r?.qrUrl) openQr(def.qrTitle, row, { ...r, status: "pending" });
      setTimelineKey((k) => k + 1);
      await load();
    } catch (e) {
      // ข้อความไทยจาก server แสดงในโมดัลยืนยัน
      setConfirmError(e.message);
    } finally {
      setBusy(false);
    }
  }

  // ปุ่มในตารางและใน drawer ใช้ dispatcher ตัวเดียวกัน
  function onAction(key, row) {
    if (key === "viewQr") return viewQr(row);
    if (key === "reassign") return setReassignRows([row]);
    if (key === "handout" || key === "return") {
      setStockError("");
      return setStockAction({ kind: key, row });
    }
    if (CONFIRM[key]) {
      setConfirmError("");
      return setConfirm({ kind: key, row });
    }
    return undefined;
  }

  const actionProps = { busy, onAction };

  function toggleClass(id) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const counts = data?.counts || {};
  // R3x-3: เวลาปิดจาก server (ยังโหลดไม่เสร็จ = ค่าปกติ)
  const finalClose = data?.closeTimes?.final || FINAL_CLOSE_HHMM;
  const modalOpen = !!(confirm || qr || stockAction || reassignRows);

  return (
    // layout แม่ (<main>) เป็น overflow-hidden — หน้านี้ scroll เอง
    <div className="flex h-full min-w-0 flex-col overflow-y-auto overflow-x-hidden overscroll-contain pr-1">
      <div className="flex w-full flex-col gap-4 pb-6">
        {/* header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold text-admin-text">
              ติดตามการสั่งอาหาร
              {/* C2d: preview/dev ที่เลื่อนเวลาปิดไว้ */}
              {data?.testTimes ? (
                <span
                  data-testid="lunch-test-times"
                  className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-amber-800"
                >
                  {data.testTimes}
                </span>
              ) : null}
            </h1>
            <p className="mt-0.5 text-sm text-admin-textMuted">
              อัปเดตข้อมูลการสั่งอาหารของผู้เรียนอัตโนมัติทุก 30 วินาที
              {updatedAt ? (
                <span className="ml-1 tabular-nums">
                  · ล่าสุด {updatedAt.toLocaleTimeString("th-TH", { hour12: false })}
                </span>
              ) : null}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {/* R2b: คูปองกระดาษรอรับคืน ทุกวัน */}
            <button
              type="button"
              data-testid="awaiting-toggle"
              aria-pressed={showAwaiting}
              onClick={() => setShowAwaiting((v) => !v)}
              className={`inline-flex h-12 items-center gap-2 rounded-xl border px-4 text-sm font-semibold shadow-sm ${
                showAwaiting
                  ? "border-amber-300 bg-amber-100 text-amber-800"
                  : "border-admin-border bg-white text-amber-800 hover:bg-amber-50"
              }`}
            >
              <Undo2 className="h-4 w-4" />
              รอรับคืน
              <span className="rounded-full bg-amber-200 px-2 py-0.5 text-xs tabular-nums text-amber-900">
                {awaiting.length}
              </span>
            </button>
            <button
              type="button"
              onClick={load}
              disabled={loading}
              className="inline-flex h-12 items-center gap-2 rounded-xl border border-admin-border bg-white px-4 text-sm font-semibold text-brand-primaryDark shadow-sm hover:bg-admin-surfaceMuted disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              รีเฟรช
            </button>
          </div>
        </div>

        {/* filters */}
        <div className="grid gap-3 rounded-2xl border border-admin-border bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-medium text-admin-text">
            วันที่
            <span className="relative block">
              <CalendarDays className="pointer-events-none absolute left-3 top-1/2 mt-[3px] h-4 w-4 -translate-y-1/2 text-admin-textMuted" />
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value || todayBkk())}
                className={`${FIELD} pl-9`}
              />
            </span>
          </label>
          <label className="text-xs font-medium text-admin-text">
            คลาส
            <select value={classId} onChange={(e) => setClassId(e.target.value)} className={FIELD}>
              <option value="">ทุกคลาส</option>
              {(data?.classes || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.room ? ` · ห้อง ${c.room}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-admin-text">
            สถานะ
            <select value={status} onChange={(e) => setStatus(e.target.value)} className={FIELD}>
              {STATUS_FILTERS.map((s) => (
                <option key={s} value={s}>
                  {FILTER_LABELS[s] || LUNCH_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-admin-text">
            ค้นหา
            <span className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 mt-[3px] h-4 w-4 -translate-y-1/2 text-admin-textMuted" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                // R6-1: ค้นรหัสคูปองบนแถวได้ด้วย (server: /api/admin/lunch/orders)
                placeholder="ชื่อ / ชื่อเล่น / รหัสคูปอง"
                className={`${FIELD} pl-9`}
              />
            </span>
          </label>
        </div>

        {/* status cards — กดเพื่อกรอง, กดซ้ำเพื่อล้าง */}
        <StatusCards counts={counts} active={status} onPick={setStatus} />

        {loadError ? (
          <p className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">
            {loadError}
          </p>
        ) : null}
        {actionError ? (
          <p className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">
            {actionError}
          </p>
        ) : null}

        {/* R2b: รอรับคืนทุกวัน (เปิดจากปุ่มบนหัว) */}
        {showAwaiting ? (
          <AwaitingReturnPanel items={awaiting} busy={busy} onAction={onAction} />
        ) : null}

        {/* R2b: คำค้นตรงกับรหัสคูปอง -> ผู้ถือปัจจุบัน (แถวปกติ) + ผู้ถือก่อนหน้า */}
        {codeHit ? (
          <CodeSearchResult
            hit={codeHit}
            selectedId={selected ? selectedId : ""}
            onSelect={setSelectedId}
            actionProps={actionProps}
          />
        ) : null}

        {/* class sections */}
        {!data && loading ? (
          <p className="rounded-2xl border border-admin-border bg-white p-6 text-center text-sm text-admin-textMuted">
            กำลังโหลด…
          </p>
        ) : null}
        {data && groups.length === 0 && !codeHit ? (
          <p className="rounded-2xl border border-admin-border bg-white p-6 text-center text-sm text-admin-textMuted">
            ไม่มีออเดอร์ตามตัวกรองนี้
          </p>
        ) : null}

        {/* R3: แถบเลือกหลายคน */}
        {checkedRows.length ? (
          <div
            data-testid="reassign-bulk-bar"
            className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-2.5 shadow-sm"
          >
            <span className="text-sm text-sky-800">เลือกไว้ {checkedRows.length} คน</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCheckedIds(new Set())}
                className="h-9 rounded-xl border border-admin-border bg-white px-3 text-sm text-admin-text hover:bg-admin-surfaceMuted"
              >
                ล้าง
              </button>
              <button
                type="button"
                data-testid="reassign-bulk"
                disabled={busy}
                onClick={() => setReassignRows(checkedRows)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                <ArrowRightLeft className="h-4 w-4" />
                โยกไปร้านอื่น ({checkedRows.length} คน)
              </button>
            </div>
          </div>
        ) : null}

        {groups.map((g) => (
          <ClassSection
            key={g.id}
            group={g}
            open={!collapsed.has(g.id)}
            onToggle={() => toggleClass(g.id)}
            selectedId={selected ? selectedId : ""}
            onSelect={setSelectedId}
            actionProps={actionProps}
            checked={checkedSet}
            onCheck={onCheck}
          />
        ))}
      </div>

      {selected ? (
        <OrderDrawer
          row={selected}
          error={actionError}
          actionProps={actionProps}
          timelineKey={timelineKey}
          blockEsc={modalOpen}
          onClose={closeDrawer}
        />
      ) : null}

      {confirm ? (
        <ConfirmModal
          testId={`confirm-${confirm.kind}`}
          title={CONFIRM[confirm.kind].title(confirm.row)}
          confirmLabel={CONFIRM[confirm.kind].confirmLabel}
          busyLabel="กำลังทำรายการ…"
          busy={busy}
          error={confirmError}
          onClose={() => setConfirm(null)}
          onConfirm={runConfirm}
        >
          <ul className="flex flex-col gap-2">
            {CONFIRM[confirm.kind]
              .lines(confirm.row, finalClose)
              .filter(Boolean)
              .map((line) => (
                <li
                  key={line}
                  className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800"
                >
                  {line}
                </li>
              ))}
          </ul>
        </ConfirmModal>
      ) : null}
      {qr ? <QrLinkModal qr={qr} onClose={() => setQr(null)} /> : null}
      {reassignRows ? (
        <ReassignDialog
          rows={reassignRows}
          onClose={() => setReassignRows(null)}
          onDone={onReassignDone}
          onRefresh={load}
        />
      ) : null}
      {stockAction ? (
        <ConfirmModal
          title={
            stockAction.kind === "handout"
              ? "ยืนยันส่งมอบคูปองกระดาษ?"
              : "ยืนยันได้รับคูปองคืนแล้ว?"
          }
          confirmLabel={stockAction.kind === "handout" ? "ส่งมอบแล้ว" : "ได้รับคืนแล้ว"}
          busy={busy}
          error={stockError}
          onClose={() => setStockAction(null)}
          onConfirm={confirmStockAction}
        >
          <p className="text-base font-semibold text-admin-text">
            {stockAction.row.name}
            {stockAction.row.nickname ? ` (${stockAction.row.nickname})` : ""}
          </p>
          <div className="mt-2">
            <CouponCode code={stockAction.row.couponCode} size="table" />
          </div>
          {stockAction.kind === "handout" && stockAction.row.stockCodeExpired ? (
            <p className="mt-2 text-sm font-semibold text-red-600">
              คูปองนี้เลยวันหมดอายุแล้ว — ตรวจสอบก่อนส่งมอบ
            </p>
          ) : null}
        </ConfirmModal>
      ) : null}
    </div>
  );
}
