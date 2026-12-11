"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Hourglass } from "lucide-react";

/**
 * แถบนับถอยหลังช่วงใกล้ปิดรับ
 *
 * เวลาที่เชื่อถือได้มาจาก server ตัวเดียว (secondsLeft) เราแค่ตรึงเส้นตาย
 * ฝั่ง client ไว้ ณ ตอน render แล้วนับลง ไม่ได้อ่านนาฬิกาเครื่องมาเทียบเอง
 * พอถึง 0 ก็ refresh ให้ด่านตรวจฝั่ง server พาไปหน้า "ปิดรับแล้ว"
 */
export default function CountdownBanner({ secondsLeft, deadlineLabel }) {
  const router = useRouter();
  const [clientDeadline] = useState(() => Date.now() + (secondsLeft || 0) * 1000);
  const [secs, setSecs] = useState(() => Math.max(0, secondsLeft || 0));

  useEffect(() => {
    const tick = () => {
      const left = Math.max(0, Math.round((clientDeadline - Date.now()) / 1000));
      setSecs(left);
      if (left <= 0) router.refresh();
    };
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [clientDeadline, router]);

  const mm = String(Math.floor(secs / 60)).padStart(2, "0");
  const ss = String(secs % 60).padStart(2, "0");
  // 5 นาทีสุดท้าย -> แดง
  const urgent = secs <= 300;
  // ข้อความสำหรับโปรแกรมอ่านหน้าจอ: เปลี่ยนนาทีละครั้ง ไม่ใช่ทุกวินาที
  const minutesLeft = Math.ceil(secs / 60);

  return (
    // ทึบ 100% (ไม่มี alpha/blur) และเป็นลูกตัวแรกของแถบบนที่ไม่เลื่อน -> ไม่มีอะไรโผล่ทะลุ/ลอดข้างหลัง
    <div
      data-testid="countdown-banner"
      className={`flex flex-none items-center gap-3 px-4 py-3 text-white transition-colors ${
        urgent ? "bg-[#c2453e]" : "bg-[#d98a13]"
      }`}
    >
      <Hourglass aria-hidden="true" className="h-5 w-5 shrink-0" />
      {/* live region อยู่ที่กล่องข้อความ · ตัวเลขที่เดินทุกวินาทีซ่อนจากโปรแกรมอ่านหน้าจอ
          (ไม่ให้ประกาศทุกวินาที) แล้วใช้ข้อความนาทีแบบ sr-only แทน */}
      <div role="status" aria-live="polite" className="min-w-0 text-[15px] leading-snug">
        <p className="font-semibold">ใกล้ปิดรับออเดอร์</p>
        <p>
          เหลือเวลา{" "}
          <span aria-hidden="true" className="text-[20px] font-bold tabular-nums">
            {mm}:{ss}
          </span>
          <span className="sr-only">ประมาณ {minutesLeft}</span> นาที · ปิด {deadlineLabel} น.
        </p>
      </div>
    </div>
  );
}
