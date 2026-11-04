"use client";

// C4: Merchant usage summary — English only, mobile-first, no prices anywhere
// range / page อยู่ใน URL (?range=week&page=2) เป็นแหล่งความจริงเดียว ไม่ copy ลง state
// โหลดเมื่อเปิดหน้า / เปลี่ยนช่วง / เปลี่ยนหน้าเท่านั้น (ไม่ poll) · โหลดไม่ได้ -> คงข้อมูลล่าสุดไว้
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  List,
  Ticket,
  User,
} from "lucide-react";

import { ShopLogo } from "../../ShopPickerClient";
import { RANGES, rangeKeyOf, fmtDayShort, fmtRowTime, fmtRangeDates } from "./reportFormat";

// วงแหวนรอบไอคอนการ์ด KPI: [รัศมี, ความทึบ]
const KPI_RINGS = [
  [62, 0.1],
  [92, 0.08],
  [124, 0.06],
  [158, 0.04],
];

const PAGER_BTN =
  "flex min-h-11 items-center gap-1 rounded-xl border border-merchant-tintBorder bg-merchant-tint px-3 text-sm font-semibold text-merchant-action transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-merchant-action/40 disabled:border-merchant-border disabled:bg-white disabled:text-merchant-muted disabled:opacity-60";

/** Today -> "Today, Wed 4 Nov 2026", ช่วง -> "2 Nov – 8 Nov 2026" */
function rangeLabel(range) {
  if (range.fromYMD !== range.toYMD) return fmtRangeDates(range);
  return `Today, ${fmtDayShort(range.fromYMD)} ${range.fromYMD.slice(0, 4)}`;
}

/** แถวรายการ 2 บรรทัด — ไม่มีชื่อเล่น: ชื่อเต็มขึ้นบรรทัดแรกแทน และไม่แสดงซ้ำบรรทัดสอง */
function RedemptionRow({ r, rangeKey }) {
  return (
    <li className="py-3">
      <div className="flex items-center gap-2">
        <span className="shrink-0 whitespace-nowrap rounded-lg bg-merchant-divider px-2 py-0.5 text-[13px] font-bold tabular-nums text-merchant-navy">
          {fmtRowTime(r.redeemedAt, rangeKey)}
        </span>
        <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-merchant-navy">
          {r.nickname || r.name || "-"}
        </span>
        <CheckCircle2 className="h-5 w-5 shrink-0 text-merchant-success" role="img" aria-label="Redeemed" />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[12.5px]">
        {r.nickname && r.name ? (
          <span className="flex min-w-0 max-w-[190px] items-center gap-1 rounded-full bg-merchant-chip px-2 py-0.5 text-merchant-muted">
            <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{r.name}</span>
          </span>
        ) : null}
        {r.room ? (
          <span className="flex min-w-0 max-w-[160px] items-center gap-1 text-merchant-muted">
            <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{r.room}</span>
          </span>
        ) : null}
        <span className="ml-auto whitespace-nowrap rounded-full bg-merchant-tint px-2 py-0.5 font-mono font-bold text-merchant-action">
          {r.code}
        </span>
      </div>
    </li>
  );
}

/** compact = จอมือถือ (ตัวเล็ก ช่องแคบ ให้ 5 คอลัมน์พอดี 390px), ไม่ compact = การ์ดในรูปสรุป */
export function ReportTable({ rows, rangeKey, testId, compact = false }) {
  const cell = compact ? "px-2 py-2" : "px-3 py-2";
  return (
    <table className={compact ? "w-full text-left text-xs" : "w-full text-left text-sm"} data-testid={testId}>
      <thead className="text-xs uppercase text-slate-400">
        <tr>
          <th className={`${cell} font-medium`}>{rangeKey === "today" ? "Time" : "Date / Time"}</th>
          <th className={`${cell} font-medium`}>Nickname</th>
          <th className={`${cell} font-medium`}>Name</th>
          <th className={`${cell} font-medium`}>Room</th>
          <th className={`${cell} font-medium`}>Code</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-black/5">
        {rows.map((r, i) => (
          <tr key={`${r.code}-${r.redeemedAt}-${i}`}>
            <td className={`whitespace-nowrap ${cell} tabular-nums`}>
              {fmtRowTime(r.redeemedAt, rangeKey)}
            </td>
            <td className={cell}>{r.nickname || "-"}</td>
            <td className={cell}>{r.name || "-"}</td>
            <td className={cell}>{r.room || "-"}</td>
            <td className={`whitespace-nowrap ${cell} font-mono`}>{r.code}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function ReportClient({ merchantKey, restaurant }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const rangeKey = rangeKeyOf(params.get("range"));
  const page = Math.max(1, Math.floor(Number(params.get("page")) || 1));

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const go = useCallback(
    (nextRange, nextPage) => {
      const q = new URLSearchParams({ range: nextRange });
      if (nextPage > 1) q.set("page", String(nextPage));
      router.replace(`${pathname}?${q.toString()}`, { scroll: false });
    },
    [router, pathname],
  );

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setError("");
    const q = new URLSearchParams({ restaurantId: restaurant.id, range: rangeKey, page: String(page) });
    fetch(`/api/merchant/lunch/report?${q.toString()}`, {
      cache: "no-store",
      headers: { "x-merchant-key": merchantKey },
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (res.status === 429) throw new Error("Too many attempts. Please wait a moment and try again.");
        if (!res.ok) throw new Error("Something went wrong. Please try again.");
        // เก็บช่วงของข้อมูลชุดนี้ไว้ด้วย — โหลดช่วงใหม่ไม่ได้ แถวเดิมยังต้องแสดงรูปแบบเวลาตามช่วงของมัน
        setData({ ...(await res.json()), rangeKey });
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [merchantKey, restaurant.id, rangeKey, page]);

  const shopHref = `/m/${merchantKey}/${restaurant.id}`;

  return (
    <div data-merchant-report="" className="mx-auto w-full max-w-[520px] px-4 py-5">
      <div className="flex items-center gap-2">
        <Link
          replace
          href={shopHref}
          aria-label="Back to shop"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-merchant-muted hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-merchant-action/40"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <ShopLogo src={restaurant.logo} alt={restaurant.name} size={48} />
        <div className="ml-1 min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold text-merchant-navy">{restaurant.name}</h1>
          <p className="text-[13px] text-merchant-muted">Usage Summary</p>
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-4">
        <div
          role="tablist"
          aria-label="Period"
          className="grid grid-cols-3 gap-1 rounded-[14px] bg-merchant-segment p-1"
          data-testid="report-range"
        >
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              role="tab"
              aria-selected={rangeKey === r.key}
              onClick={() => rangeKey !== r.key && go(r.key, 1)}
              className={[
                "flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] px-1 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-merchant-action/40",
                rangeKey === r.key
                  ? "bg-merchant-action text-white shadow-[0_4px_12px_rgba(0,92,255,0.28)]"
                  : "text-merchant-muted",
              ].join(" ")}
            >
              <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
              {r.label}
            </button>
          ))}
        </div>

        {error ? (
          <p
            className="rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700"
            role="alert"
            data-testid="merchant-error"
          >
            {error}
            {data ? " Showing the last loaded data." : ""}
          </p>
        ) : null}

        <section className="relative flex min-h-[168px] items-center justify-between gap-3 overflow-hidden rounded-[22px] border border-merchant-border bg-white p-5 shadow-[0_6px_20px_rgba(13,27,42,0.06)]">
          <div className="relative z-10 min-w-0">
            <p className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-merchant-tintBorder bg-merchant-tint px-2.5 py-1 text-[13px] font-semibold text-merchant-action">
              <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {data ? rangeLabel(data.range) : "–"}
            </p>
            <h2 className="mt-3 text-[13px] font-bold uppercase tracking-[0.6px] text-merchant-muted">
              Coupons Redeemed
            </h2>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
              <span
                className="text-[60px] font-extrabold leading-none tabular-nums text-merchant-navy"
                data-testid="report-total"
              >
                {data ? data.total : "–"}
              </span>
              <span className="text-[15px] text-merchant-muted">coupons</span>
            </p>
          </div>
          <div className="relative mr-1 h-[76px] w-[76px] shrink-0" aria-hidden="true">
            <svg
              className="pointer-events-none absolute left-1/2 top-1/2 h-[330px] w-[330px] -translate-x-1/2 -translate-y-1/2"
              viewBox="-165 -165 330 330"
              fill="none"
              stroke="#005CFF"
              strokeWidth="1.5"
            >
              {KPI_RINGS.map(([r, opacity]) => (
                <circle key={r} r={r} strokeOpacity={opacity} />
              ))}
            </svg>
            <span className="relative flex h-[76px] w-[76px] -rotate-[10deg] items-center justify-center rounded-[22px] bg-merchant-action text-white shadow-[0_10px_20px_rgba(0,92,255,0.28)]">
              <Ticket className="h-10 w-10" />
              <span className="absolute -right-1.5 -top-1.5 h-[18px] w-[18px] rounded-full border-[3px] border-white bg-merchant-lime" />
            </span>
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h2 className="flex items-center gap-2 text-[17px] font-extrabold text-merchant-navy">
            <List className="h-5 w-5 text-merchant-action" aria-hidden="true" />
            Redemption List ({data ? data.total : "–"})
          </h2>
          <Link
            href={`${shopHref}/report/preview?range=${rangeKey}`}
            data-testid="report-export"
            className="flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-xl border border-merchant-tintBorder bg-white px-3 text-sm font-semibold text-merchant-action transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-merchant-action/40"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export Summary
          </Link>
        </div>

        <div
          className={[
            "rounded-[18px] border border-merchant-border bg-white px-4 py-1 transition-opacity",
            loading ? "opacity-60" : "",
          ].join(" ")}
          aria-busy={loading}
        >
          {data && data.total > 0 ? (
            <ul className="divide-y divide-merchant-divider" data-testid="report-list">
              {data.rows.map((r, i) => (
                <RedemptionRow key={`${r.code}-${r.redeemedAt}-${i}`} r={r} rangeKey={data.rangeKey} />
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-merchant-muted" data-testid="report-empty">
              {data ? "No redemptions in this period" : "–"}
            </p>
          )}
        </div>

        {data && data.pageCount > 1 ? (
          <div className="flex items-center justify-between gap-3" data-testid="report-pager">
            <button
              type="button"
              onClick={() => go(rangeKey, data.page - 1)}
              disabled={loading || data.page <= 1}
              className={PAGER_BTN}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              Prev
            </button>
            <span className="text-sm tabular-nums text-merchant-muted">
              Page {data.page} of {data.pageCount}
            </span>
            <button
              type="button"
              onClick={() => go(rangeKey, data.page + 1)}
              disabled={loading || data.page >= data.pageCount}
              className={PAGER_BTN}
            >
              Next
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
