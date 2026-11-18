"use client";

// MS-1: ชิป "วันนี้" บนแท็บเมนู (อ่านอย่างเดียว) — กดแล้วไปแท็บ Stock วันนี้
import { CHIP_CLASS, todayChip } from "./stockUi";

export default function TodayStockChip({ row, onOpen, empty = null }) {
  const chip = todayChip(row);
  if (!chip) return empty;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen?.();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      title="ดูจำนวนวันนี้ในแท็บ Stock วันนี้"
      className={`inline-flex whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold tabular-nums hover:brightness-95 ${CHIP_CLASS[chip.kind]}`}
    >
      {chip.label}
    </button>
  );
}
