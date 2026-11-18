"use client";

/**
 * ปุ่ม − / + ของจำนวน (หน้าตาตาม mockup)
 * ต่างจาก mockup: ไม่ต่ำกว่า min และไม่เกิน max — ลดถึง 0 เพื่อลบบรรทัดไม่ได้
 * การลบบรรทัดต้องกดถังขยะเท่านั้น
 * MS-1: ส่ง onCapped มา = ถึง max แล้วปุ่ม + เป็นสีเทา (aria-disabled) แต่ยังแตะได้ -> onCapped() แจ้งเตือน
 */
export default function QtyStepper({
  qty,
  onChange,
  min = 1,
  max = 20,
  size = "md",
  disabled = false,
  onCapped = null,
}) {
  const sm = size === "sm";
  const dim = sm ? "h-8 w-8 text-lg" : "h-11 w-11 text-2xl";
  const atMin = qty <= min;
  const atMax = qty >= max;
  const soft = atMax && !!onCapped && !disabled;

  return (
    <div className="flex items-center gap-1" data-testid="qty-stepper">
      <button
        type="button"
        onClick={() => !atMin && onChange(qty - 1)}
        disabled={disabled || atMin}
        aria-label="ลด"
        className={`${dim} flex items-center justify-center rounded-xl border border-black/10 bg-white leading-none text-[#0d1b2a] transition active:scale-90 disabled:cursor-not-allowed disabled:opacity-40`}
      >
        −
      </button>
      <span
        data-testid="qty-value"
        className={`${sm ? "w-6" : "w-8"} text-center text-[15px] font-semibold tabular-nums text-[#0d1b2a]`}
      >
        {qty}
      </span>
      <button
        type="button"
        onClick={() => {
          if (soft) onCapped();
          else if (!atMax) onChange(qty + 1);
        }}
        disabled={disabled || (atMax && !soft)}
        aria-disabled={soft || undefined}
        aria-label="เพิ่ม"
        className={`${dim} flex items-center justify-center rounded-xl leading-none text-white transition active:scale-90 disabled:cursor-not-allowed disabled:bg-slate-300 ${
          soft ? "bg-slate-300" : "bg-[#2486ff] hover:bg-[#005cff]"
        }`}
      >
        +
      </button>
    </div>
  );
}
