"use client";

// C3d: Merchant shop page — English only, mobile-first, no prices anywhere
//   home     : Redemptions Today + Scan card, or enter code + Check Code (not found -> inline error), Recent Redemptions
//              ตัวเลขกับรายการมาจาก report?range=today ครั้งเดียว · รีเฟรชทุก 30 วิ เฉพาะตอนเห็นจอ home
//   scanning : camera (@zxing/browser, same reader as the old ScanClient)
//   result   : unused -> Found + Confirm redemption / used -> already used / cancelled / expired
//   complete : Coupon redeemed + Scan next / View usage summary
// ทุก API ส่ง header x-merchant-key — server เป็นคนตัดสินทั้งหมด (ร้าน วัน เวลาปิด)
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  Ban,
  CalendarDays,
  Check,
  ChevronRight,
  CircleMinus,
  Clock,
  Keyboard,
  Loader2,
  ScanLine,
  ScanQrCode,
  Ticket,
  UtensilsCrossed,
} from "lucide-react";

import { ShopLogo } from "../ShopPickerClient";
import { fmtDayShort, fmtTime } from "./report/reportFormat";
import { optionGroupsOf } from "@/lib/lunchOptionGroups";

const NOT_FOUND_MSG = "Coupon not found. Check the code and try again.";
const RECENT_MAX = 5;
const POLL_MS = 30_000;

// ลวดลายการ์ดสแกน: วงแหวน [รัศมี, ความทึบ] รอบไอคอน + จุดขั้นบันได (แถวบนยาวสุด ชิดขวา)
const SCAN_RINGS = [
  [70, 0.16],
  [105, 0.11],
  [142, 0.04],
  [182, 0.03],
  [226, 0.02],
];
const SCAN_DOTS = [6, 5, 4, 3].flatMap((count, row) =>
  Array.from({ length: count }, (_, i) => ({ cx: 116 - i * 20, cy: 6 + row * 20 })),
);

// ปุ่ม back ของเครื่องบนจอที่ไม่ใช่ Screen 1 -> กลับ Screen 1 (ไม่ออกจากหน้า)
// ออกจาก Screen 1 = push history 1 รายการ (URL เดิม + marker), กลับ Screen 1 ด้วยปุ่มในแอป = history.back() เก็บ marker คืน
// มี marker ได้ไม่เกิน 1 รายการเสมอ · Next 14 restore เก็บ history.state ของเราไว้ (preserveCustomHistoryState)
const HISTORY_MARKER = "merchantScreen";

function isMarked() {
  return !!window.history.state?.[HISTORY_MARKER];
}

function pushMarker() {
  // state เดิมมี __NA ของ Next อยู่แล้ว -> Next ไม่ไปยุ่ง, ไม่ส่ง url = URL เดิม
  window.history.pushState({ ...window.history.state, [HISTORY_MARKER]: true }, "");
}

function hm(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Bangkok",
  });
}

function dmy(date) {
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Bangkok",
  });
}

function dateLabel(ymd) {
  if (!ymd) return "";
  return dmy(new Date(`${ymd}T00:00:00+07:00`)) || ymd;
}

/** "19 Oct 2026 at 10:16" (เวลาไทย) */
function atLabel(iso) {
  if (!iso) return "";
  return `${dmy(new Date(iso))} at ${hm(iso)}`;
}

/* ---------------- shared pieces ---------------- */

/** onBack = กลับ Screen 1 ของร้านนี้ (ไม่มีบน Screen 1 — ห้ามพาไปหน้าเลือกร้าน) */
function Header({ restaurant, onBack, backDisabled }) {
  return (
    <div className="flex items-center gap-3">
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          disabled={backDisabled}
          aria-label="Back to scan"
          data-testid="merchant-header-back"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-black/5 disabled:opacity-40"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
      ) : null}
      <ShopLogo src={restaurant.logo} alt={restaurant.name} size={48} />
      <h1 className="min-w-0 flex-1 truncate text-lg font-bold text-[#0d1b2a]">{restaurant.name}</h1>
    </div>
  );
}

/** หัวจอ home เท่านั้น — จออื่นใช้ Header เดิม */
function HomeHeader({ restaurant }) {
  return (
    <div className="flex items-center gap-3">
      <ShopLogo src={restaurant.logo} alt={restaurant.name} size={52} />
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[19px] font-bold text-merchant-navy">{restaurant.name}</h1>
        <p className="text-[13px] text-merchant-muted">Coupon Redemption System</p>
      </div>
    </div>
  );
}

/** แถวใน Recent Redemptions — r คือแถวของ report (ไม่มีข้อมูลเพิ่ม) */
function RecentRow({ r }) {
  return (
    <li className="flex items-center gap-3 py-3">
      <span
        className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-merchant-successBg text-merchant-success"
        aria-hidden="true"
      >
        <Check className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-merchant-navy">
          <span className="text-sm font-bold">{r.nickname || r.name || "-"}</span>
          {r.nickname && r.name ? (
            <span className="text-[13px] text-merchant-muted"> · {r.name}</span>
          ) : null}
        </p>
        <p className="mt-0.5 font-mono text-[13px] text-merchant-muted">{r.code}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="text-[13px] tabular-nums text-merchant-muted">{fmtTime(r.redeemedAt)}</span>
        <span className="rounded-full bg-merchant-successBg px-2 py-0.5 text-xs font-semibold text-merchant-success">
          Redeemed
        </span>
      </div>
    </li>
  );
}

function Card({ children, className = "", testId }) {
  return (
    <div
      className={`rounded-2xl border border-black/5 bg-white p-4 shadow-sm ${className}`}
      data-testid={testId}
    >
      {children}
    </div>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex justify-between gap-4 py-2.5 text-sm">
      <span className="shrink-0 text-slate-500">{label}</span>
      <span className="min-w-0 break-words text-right font-medium text-[#0d1b2a]">
        {children || "-"}
      </span>
    </div>
  );
}

/** learner info rows + Food items (ไม่มีราคา) — ใช้ในทุกจอผลลัพธ์ */
function LearnerInfo({ c }) {
  return (
    <div data-testid="merchant-customer">
      <div className="divide-y divide-black/5">
        <Row label="Nickname">{c.nickname}</Row>
        <Row label="First name">{c.firstName}</Row>
        <Row label="Last name">{c.lastName}</Row>
        <Row label="Class">{[c.room, c.className].filter(Boolean).join(" · ")}</Row>
        <Row label="Training date">{dateLabel(c.dayYMD)}</Row>
      </div>
      <div className="mt-2 border-t border-black/5 pt-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Food items</p>
        {c.mode === "at_shop" ? (
          <p className="mt-2 text-sm text-[#0d1b2a]">Ordering at the shop (no pre-order)</p>
        ) : (
          // 1 บรรทัดต่อ 1 รายการ: "<qty> × <เมนู>" แล้วตัวเลือก / หมายเหตุใต้ชื่อ
          <ul className="mt-2 flex flex-col gap-2.5">
            {(c.items || []).map((it, i) => (
              <li key={i} className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2486ff]/10 text-[#2486ff]">
                  <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 pt-1.5 text-sm text-[#0d1b2a]">
                  <p className="break-words font-semibold">
                    {it.qty} × {it.name}
                  </p>
                  {optionGroupsOf(it).map((g, k) => (
                    <p key={k} className="text-[13px] text-[#0d1b2a]">
                      {g.group ? <span className="text-slate-500">{g.group}: </span> : null}
                      {g.values.join(", ")}
                    </p>
                  ))}
                  {it.note ? (
                    <p className="text-[13px] text-[#0d1b2a]">
                      <span className="text-slate-500">Note: </span>
                      {it.note}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function PrimaryButton({ onClick, disabled, children, testId }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#2486ff] text-base font-semibold text-white shadow-sm transition hover:bg-[#005cff] active:scale-[0.99] active:bg-[#005cff] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#2486ff]/40 disabled:opacity-60"
    >
      {children}
    </button>
  );
}

function SecondaryButton({ onClick, disabled, children, href, testId }) {
  const cls =
    "flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-black/10 bg-white text-base font-medium text-[#0d1b2a] transition hover:bg-slate-50 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#2486ff]/30 disabled:opacity-50";
  if (href) {
    return (
      <Link href={href} className={cls} data-testid={testId}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={cls} data-testid={testId}>
      {children}
    </button>
  );
}

function InlineError({ children }) {
  if (!children) return null;
  return (
    <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700" role="alert" data-testid="merchant-error">
      {children}
    </p>
  );
}

const TONES = {
  red: { circle: "bg-red-50 text-red-600", title: "text-red-600", Icon: Ban },
  orange: { circle: "bg-orange-50 text-orange-500", title: "text-orange-500", Icon: CircleMinus },
};

/** จอ "ใช้ไม่ได้" (Screen 4 / 5 pattern): วงกลม + หัวข้อสี + บรรทัดเทา + การ์ดรหัส + Scan again / Back to home */
function BlockedScreen({ tone, title, body, customer, onScan, onHome }) {
  const t = TONES[tone];
  return (
    <>
      <div className="flex flex-col items-center pt-2 text-center">
        <div className={`flex h-24 w-24 items-center justify-center rounded-full ${t.circle}`}>
          <t.Icon className="h-11 w-11" aria-hidden="true" />
        </div>
        <h2 className={`mt-4 text-xl font-bold ${t.title}`}>{title}</h2>
        {body ? <p className="mt-1 text-sm text-slate-500">{body}</p> : null}
      </div>
      {customer ? (
        <Card className="mt-5">
          <p className="font-mono text-lg font-bold tracking-wider text-[#0d1b2a]">{customer.code}</p>
          <div className="mt-1">
            <LearnerInfo c={customer} />
          </div>
        </Card>
      ) : null}
      <div className="mt-5 flex flex-col gap-3">
        <PrimaryButton onClick={onScan} testId="merchant-scan-again">
          <ScanLine className="h-5 w-5" aria-hidden="true" />
          Scan again
        </PrimaryButton>
        <SecondaryButton onClick={onHome}>Back to home</SecondaryButton>
      </div>
    </>
  );
}

/* ---------------- scanner ---------------- */

function Scanner({ onCode, onCancel }) {
  const videoRef = useRef(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let cancelled = false;
    let controls = null;

    (async () => {
      try {
        const { BrowserQRCodeReader } = await import("@zxing/browser");
        const reader = new BrowserQRCodeReader();
        if (!videoRef.current || cancelled) return;
        controls = await reader.decodeFromVideoDevice(undefined, videoRef.current, (result, _e, c) => {
          if (cancelled || !result) return;
          const text = String(result.getText?.() || "").trim();
          if (!text) return;
          cancelled = true;
          try {
            c?.stop?.();
          } catch {
            // ignore
          }
          onCode(text);
        });
        if (cancelled) controls?.stop?.();
      } catch (e) {
        console.error(e);
        setErr("Could not open the camera. Allow camera access (HTTPS only) or enter the code instead.");
      }
    })();

    return () => {
      cancelled = true;
      try {
        controls?.stop?.();
      } catch {
        // ignore
      }
    };
  }, [onCode]);

  return (
    <div>
      <div className="overflow-hidden rounded-2xl bg-black shadow-sm">
        <video ref={videoRef} className="aspect-square w-full object-cover" muted playsInline />
      </div>
      <p className="mt-3 text-center text-sm text-slate-500">
        {err || "Point the camera at the customer's QR code"}
      </p>
      <div className="mt-4">
        <SecondaryButton onClick={onCancel}>Cancel</SecondaryButton>
      </div>
    </div>
  );
}

/* ---------------- page ---------------- */

export default function MerchantShopClient({ merchantKey, restaurant }) {
  const [view, setView] = useState("home"); // home | scanning | result | complete
  const [code, setCode] = useState("");
  const [via, setVia] = useState("typed");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState(null); // { total, rows, fromYMD, updatedAt } · null = ยังไม่เคยโหลดสำเร็จ
  const summarySeq = useRef(0); // คำตอบเก่าที่มาช้าห้ามทับคำตอบใหม่
  const hasCode = code.trim() !== "";
  const reportHref = `/m/${merchantKey}/${restaurant.id}/report`;

  const api = useCallback(
    async (path, init = {}) => {
      const res = await fetch(path, {
        cache: "no-store",
        ...init,
        headers: {
          ...(init.body ? { "Content-Type": "application/json" } : {}),
          "x-merchant-key": merchantKey,
        },
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 429) throw new Error("Too many attempts. Please wait a moment and try again.");
      if (!res.ok) throw new Error("Something went wrong. Please try again.");
      return data;
    },
    [merchantKey],
  );

  const loadSummary = useCallback(async () => {
    const seq = ++summarySeq.current;
    try {
      const data = await api(
        `/api/merchant/lunch/report?restaurantId=${encodeURIComponent(restaurant.id)}&range=today`,
      );
      if (seq !== summarySeq.current || typeof data.total !== "number") return;
      setSummary({
        total: data.total,
        rows: (data.rows || []).slice(0, RECENT_MAX),
        fromYMD: data.range?.fromYMD || "",
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // โหลดไม่ได้ -> คงข้อมูลล่าสุดไว้ (ยังไม่เคยโหลดได้ = แสดง "–" ไม่ใช่ 0)
    }
  }, [api, restaurant.id]);

  // เข้าจอ home ทุกทาง (เปิดหน้า / goHome / not found / error) = โหลดใหม่
  // ระหว่างอยู่ home โหลดซ้ำทุก 30 วิ และทันทีที่จอตื่น เฉพาะตอนจอถูกมองเห็น · ออกจาก home = หยุด
  useEffect(() => {
    if (view !== "home") return undefined;
    loadSummary();
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") loadSummary();
    };
    const id = setInterval(refreshIfVisible, POLL_MS);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [view, loadSummary]);

  // กลับ Screen 1 — marker (ถ้ามี) ถูกเก็บคืนโดย effect ด้านล่างเมื่อ view เป็น home
  const goHome = useCallback(() => {
    setView("home");
    setResult(null);
    setError("");
    setCode("");
  }, []);

  /* ---- device back ---- */
  const viewRef = useRef(view);
  const consumingRef = useRef(false); // เรียก history.back() เองเพื่อเก็บ marker คืน, รอ popstate
  const redeemingRef = useRef(false); // redeem กำลังส่ง — ห้ามทิ้งจอ Found

  useEffect(() => {
    viewRef.current = view;
    if (consumingRef.current) return; // popstate ที่กำลังมาจะจัดการต่อเอง
    if (view === "home") {
      // กลับมา Screen 1 (ปุ่มในแอป / not found / error / เปิดหน้าบน entry ที่มี marker) -> เก็บ marker คืน
      if (isMarked()) {
        consumingRef.current = true;
        window.history.back();
      }
    } else if (!isMarked()) {
      pushMarker();
    }
  }, [view]);

  useEffect(() => {
    function onPop() {
      if (consumingRef.current) {
        // history.back() ของเราเองเสร็จแล้ว — ถ้าระหว่างรอผู้ใช้ออกจาก Screen 1 อีก ให้ push ใหม่
        consumingRef.current = false;
        if (viewRef.current !== "home" && !isMarked()) pushMarker();
        return;
      }
      if (isMarked()) {
        // ไปข้างหน้า (forward) มาเจอ marker ขณะอยู่ Screen 1 -> เก็บคืน ไม่ให้เป็นกด back เปล่า
        if (viewRef.current === "home") {
          consumingRef.current = true;
          window.history.back();
        }
        return;
      }
      // device back ออกจาก marker
      if (redeemingRef.current) {
        // redeem ยังไม่ตอบ — อยู่จอเดิมรอผล (ไม่ยิงซ้ำ ไม่ทิ้งผล)
        pushMarker();
        return;
      }
      goHome();
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [goHome]);

  // not_found -> อยู่หน้าแรก + error ใต้ช่องกรอก, อย่างอื่น -> จอผลลัพธ์
  const show = useCallback((data) => {
    if (data?.state === "not_found") {
      setResult(null);
      setError(NOT_FOUND_MSG);
      setView("home");
      return;
    }
    setResult(data);
    setView(data?.state === "used" && data.redeemed ? "complete" : "result");
  }, []);

  const lookup = useCallback(
    async (raw, how) => {
      setBusy(true);
      setError("");
      setVia(how);
      try {
        const data = await api("/api/merchant/lunch/lookup", {
          method: "POST",
          body: JSON.stringify({ restaurantId: restaurant.id, code: raw }),
        });
        show(data);
      } catch (e) {
        setError(e.message);
        setView("home");
      } finally {
        setBusy(false);
      }
    },
    [api, restaurant.id, show],
  );

  const onScanned = useCallback((text) => lookup(text, "scan"), [lookup]);

  async function confirm() {
    const c = result?.customer?.code;
    // ref ตั้งทันที (ไม่รอ re-render) — แตะซ้ำในเฟรมเดียวกันจึงไม่ยิง request ที่ 2
    if (!c || redeemingRef.current) return;
    redeemingRef.current = true;
    setBusy(true);
    setError("");
    try {
      const data = await api("/api/merchant/lunch/redeem", {
        method: "POST",
        body: JSON.stringify({ restaurantId: restaurant.id, code: c, via }),
      });
      show(data);
    } catch (e) {
      setError(e.message);
    } finally {
      redeemingRef.current = false;
      setBusy(false);
    }
  }

  function startScan() {
    setError("");
    setResult(null);
    setCode("");
    setView("scanning");
  }

  const customer = result?.customer || null;

  return (
    <div
      data-merchant-home={view === "home" ? "" : undefined}
      className="mx-auto w-full max-w-[520px] px-4 py-5"
    >
      {view === "home" ? (
        <HomeHeader restaurant={restaurant} />
      ) : (
        <Header restaurant={restaurant} onBack={goHome} backDisabled={busy && view === "result"} />
      )}

      <div className={view === "home" ? "mt-4" : "mt-5"}>
        {view === "scanning" ? <Scanner onCode={onScanned} onCancel={goHome} /> : null}

        {/* Screen 1 — Scan (home) */}
        {view === "home" ? (
          <div className="flex flex-col gap-4">
            <section
              className="flex flex-wrap items-center gap-3.5 rounded-[18px] border border-merchant-border bg-white px-4 py-3.5 shadow-card"
              data-testid="merchant-kpi"
            >
              <div className="flex min-w-0 flex-auto items-center gap-3">
                <span
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-merchant-lime text-merchant-navy"
                  aria-hidden="true"
                >
                  <Ticket className="h-6 w-6" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-[13px] font-bold text-merchant-navy">Redemptions Today</h2>
                  <p className="mt-0.5 flex items-baseline gap-1.5">
                    <span
                      className="text-[36px] font-extrabold leading-none tabular-nums text-merchant-action"
                      data-testid="merchant-kpi-total"
                    >
                      {summary ? summary.total : "–"}
                    </span>
                    <span className="text-sm text-merchant-muted">coupons</span>
                  </p>
                </div>
              </div>
              {/* ขึ้นบรรทัดใหม่บนจอแคบ เส้นคั่นจะลอยอยู่ปลายแถว จึงแสดงเฉพาะจอที่พอวางแถวเดียว */}
              <span
                className="hidden w-px self-stretch bg-merchant-divider min-[460px]:block"
                aria-hidden="true"
              />
              <div className="ml-auto flex shrink-0 flex-col items-end gap-2">
                <p className="flex items-center gap-1.5 whitespace-nowrap text-[12.5px] text-merchant-muted">
                  <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {summary?.fromYMD
                    ? `Today, ${fmtDayShort(summary.fromYMD)} ${summary.fromYMD.slice(0, 4)}`
                    : "Today"}
                </p>
                <Link
                  href={reportHref}
                  data-testid="merchant-view-report"
                  className="flex min-h-11 items-center gap-1 whitespace-nowrap rounded-xl border border-merchant-tintBorder bg-merchant-tint px-3 text-sm font-semibold text-merchant-action transition hover:border-merchant-action focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-merchant-action/40"
                >
                  View Report
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </section>

            <button
              type="button"
              onClick={startScan}
              disabled={busy}
              aria-label="Tap to scan QR code"
              data-testid="merchant-scan"
              className="relative flex min-h-[160px] w-full items-center gap-4 overflow-hidden rounded-[22px] bg-merchant-action p-5 text-left text-white shadow-md transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-merchant-action/40 focus-visible:ring-offset-2 disabled:opacity-60"
            >
              {/* ศูนย์กลางวงแหวน = กลางไอคอน: p-5 (20px) + ครึ่งของวงกลม 92px = 66px จากซ้าย, กลางการ์ดแนวตั้ง */}
              <svg
                className="pointer-events-none absolute left-[66px] top-1/2 h-[460px] w-[460px] -translate-x-1/2 -translate-y-1/2"
                viewBox="-230 -230 460 460"
                fill="none"
                stroke="#fff"
                strokeWidth="1.5"
                aria-hidden="true"
              >
                {SCAN_RINGS.map(([r, opacity]) => (
                  <circle key={r} r={r} strokeOpacity={opacity} />
                ))}
              </svg>
              {/* จอแคบกว่านี้ตัวหนังสือจะทับจุด (contrast ไม่ถึง 4.5:1 ตรงจุด) */}
              <svg
                className="pointer-events-none absolute bottom-3 right-3.5 hidden h-[72px] w-[120px] min-[480px]:block"
                viewBox="0 0 120 72"
                fill="#fff"
                fillOpacity="0.16"
                aria-hidden="true"
              >
                {SCAN_DOTS.map((d) => (
                  <circle key={`${d.cx}-${d.cy}`} cx={d.cx} cy={d.cy} r="2" />
                ))}
              </svg>
              <span
                className="relative z-10 flex h-[92px] w-[92px] shrink-0 items-center justify-center rounded-full bg-white/[0.14] shadow-[inset_0_0_0_1.5px_rgba(255,255,255,0.35)]"
                aria-hidden="true"
              >
                <ScanQrCode className="h-[54px] w-[54px]" />
              </span>
              <span className="relative z-10 my-2.5 w-px shrink-0 self-stretch bg-white/[0.28]" aria-hidden="true" />
              {/* จอที่มีจุด (>= 480px) ชิดซ้าย ไม่งั้นจัดกลาง · <br> ทำให้กล่องกว้างเท่าบรรทัดยาวสุด ไม่งั้นจัดกลางไม่มีผล */}
              <span className="relative z-10 flex min-w-0 flex-auto justify-center min-[480px]:justify-start min-[480px]:pl-4">
                <span className="min-w-0 max-w-[200px]">
                  <span className="block text-[25px] font-extrabold leading-tight">
                    Tap to Scan
                    <br />
                    QR Code
                  </span>
                  <span className="mt-1.5 block text-sm text-merchant-onAction">
                    Tap anywhere to scan
                    <br />
                    the customer&apos;s coupon
                  </span>
                </span>
              </span>
            </button>

            <div className="flex items-center gap-3" aria-hidden="true">
              <span className="h-px flex-1 bg-merchant-border" />
              <span className="text-[13px] text-merchant-muted">or enter the coupon code manually</span>
              <span className="h-px flex-1 bg-merchant-border" />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                // Enter จากคีย์บอร์ดหรือเครื่องสแกนบาร์โค้ด (keyboard wedge: พิมพ์รหัสแล้วกด Enter) มาที่นี่
                if (hasCode && !busy) lookup(code.trim(), "typed");
              }}
            >
              <div className="flex items-center gap-2 rounded-2xl border border-merchant-border bg-white p-2 focus-within:border-merchant-action">
                <Keyboard className="ml-1.5 h-5 w-5 shrink-0 text-merchant-muted" aria-hidden="true" />
                <label htmlFor="merchant-code" className="sr-only">
                  Coupon code
                </label>
                <input
                  id="merchant-code"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    if (error) setError("");
                  }}
                  placeholder="e.g. 9XP-Z6MW"
                  aria-invalid={error ? true : undefined}
                  autoCapitalize="characters"
                  autoComplete="off"
                  className="h-12 min-w-0 flex-1 bg-transparent font-mono text-base tracking-wider text-merchant-navy outline-none placeholder:font-sans placeholder:tracking-normal placeholder:text-merchant-muted"
                />
                <button
                  type="submit"
                  disabled={busy || !hasCode}
                  data-testid="merchant-check"
                  className="flex h-12 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-merchant-action px-4 text-sm font-semibold text-white transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-merchant-action/40 disabled:opacity-60"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                  Check Code
                </button>
              </div>

              <InlineError>{error}</InlineError>
            </form>

            <section
              className="rounded-[18px] border border-merchant-border bg-white px-4 pb-1 pt-2 shadow-card"
              aria-labelledby="merchant-recent-title"
            >
              <div className="flex items-center justify-between gap-3">
                <h2
                  id="merchant-recent-title"
                  className="flex items-center gap-2 text-[17px] font-extrabold text-merchant-navy"
                >
                  <Clock className="h-5 w-5 text-merchant-action" aria-hidden="true" />
                  Recent Redemptions
                </h2>
                <Link
                  href={reportHref}
                  data-testid="merchant-usage-summary"
                  className="flex min-h-11 shrink-0 items-center gap-0.5 rounded-md text-sm font-semibold text-merchant-action focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-merchant-action/40"
                >
                  View All
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
              {summary?.rows.length ? (
                <ul className="divide-y divide-merchant-divider" data-testid="merchant-recent">
                  {summary.rows.map((r, i) => (
                    <RecentRow key={`${r.code}-${i}`} r={r} />
                  ))}
                </ul>
              ) : (
                <p className="py-4 text-center text-sm text-merchant-muted" data-testid="merchant-recent-empty">
                  {summary ? "No redemptions yet today" : "–"}
                </p>
              )}
            </section>

            {summary ? (
              <p className="text-center text-xs text-merchant-muted" data-testid="merchant-updated">
                Updated {fmtTime(summary.updatedAt)} · refreshes automatically
              </p>
            ) : null}
          </div>
        ) : null}

        {view === "result" && result ? (
          <div data-testid="merchant-result" data-state={result.state}>
            {/* Screen 2 — Found, awaiting confirmation */}
            {result.state === "unused" && customer ? (
              <>
                <Card>
                  <div className="flex flex-col items-center text-center">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-3 py-1 text-sm font-semibold text-green-700 ring-1 ring-green-600/20">
                      <Check className="h-4 w-4" aria-hidden="true" />
                      Found
                    </span>
                    <p className="mt-3 font-mono text-2xl font-bold tracking-wider text-[#0d1b2a]">
                      {customer.code}
                    </p>
                  </div>
                  <div className="mt-3 border-t border-black/5">
                    <LearnerInfo c={customer} />
                  </div>
                </Card>
                <InlineError>{error}</InlineError>
                <div className="mt-5 flex flex-col gap-3">
                  <PrimaryButton onClick={confirm} disabled={busy} testId="merchant-confirm">
                    {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : null}
                    Confirm redemption
                  </PrimaryButton>
                  <SecondaryButton onClick={goHome} disabled={busy}>
                    Cancel
                  </SecondaryButton>
                </div>
              </>
            ) : null}

            {/* Screen 4 — Already used */}
            {result.state === "used" ? (
              <BlockedScreen
                tone="red"
                title="This coupon has already been used"
                body={result.usedAt ? `Used on ${atLabel(result.usedAt)}` : ""}
                customer={customer}
                onScan={startScan}
                onHome={goHome}
              />
            ) : null}

            {/* Screen 5 — Cancelled (มาได้ทั้งจาก lookup และ redeem) */}
            {result.state === "cancelled" ? (
              <BlockedScreen
                tone="orange"
                title="This coupon has been cancelled"
                body={result.cancelledAt ? `Cancelled on ${atLabel(result.cancelledAt)}` : "It can no longer be used"}
                customer={customer}
                onScan={startScan}
                onHome={goHome}
              />
            ) : null}

            {/* Screen 5 pattern — expired (หลังเวลาปิดของวัน) */}
            {result.state === "expired" ? (
              <BlockedScreen
                tone="orange"
                title="This coupon has expired"
                body="It can no longer be used"
                customer={customer}
                onScan={startScan}
                onHome={goHome}
              />
            ) : null}
          </div>
        ) : null}

        {/* Screen 3 — Redeemed successfully */}
        {view === "complete" && result ? (
          <div data-testid="merchant-complete">
            <div className="flex flex-col items-center pt-2 text-center">
              <div className="relative flex h-28 w-28 items-center justify-center" aria-hidden="true">
                <span className="absolute left-0 top-3 h-2.5 w-2.5 rounded-full bg-[#2486ff]/60" />
                <span className="absolute right-1 top-0 h-2 w-2 rounded-full bg-amber-400" />
                <span className="absolute -right-2 bottom-6 h-3 w-3 rounded-full bg-green-400" />
                <span className="absolute bottom-1 left-2 h-2 w-2 rounded-full bg-pink-400" />
                <span className="absolute -left-3 bottom-10 h-1.5 w-1.5 rounded-full bg-orange-400" />
                <div className="flex h-24 w-24 items-center justify-center rounded-full bg-green-50 text-green-600">
                  <Check className="h-12 w-12" strokeWidth={3} />
                </div>
              </div>
              <h2 className="mt-3 text-xl font-bold text-[#0d1b2a]">Coupon redeemed</h2>
              <p className="mt-1 font-mono text-lg font-bold tracking-wider text-[#0d1b2a]">
                {customer?.code || ""}
              </p>
              <p className="mt-1 text-sm text-slate-500">Redeemed on {atLabel(result.usedAt)}</p>
            </div>
            {customer ? (
              <Card className="mt-5">
                <p className="text-sm font-semibold text-[#0d1b2a]">Learner details</p>
                <div className="mt-1">
                  <LearnerInfo c={customer} />
                </div>
              </Card>
            ) : null}
            <div className="mt-5 flex flex-col gap-3">
              <PrimaryButton onClick={startScan} testId="merchant-scan-next">
                <ScanLine className="h-5 w-5" aria-hidden="true" />
                Scan next
              </PrimaryButton>
              <SecondaryButton href={reportHref}>View usage summary</SecondaryButton>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
