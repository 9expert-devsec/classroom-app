"use client";

// src/app/lunch/[token]/_components/CapToast.jsx
//
// MS-1: ข้อความสั้นลอยเหนือแถบล่าง (pill สีเข้ม) — ใช้เมื่อกด "+" ตอนถึงเพดานจำนวนของเมนู
//   const [showToast, toastNode] = useCapToast();  ...  showToast(MENU_CAP_MESSAGE)  ...  {toastNode}
import { useCallback, useEffect, useRef, useState } from "react";

const DURATION_MS = 2500;

export function useCapToast() {
  const [msg, setMsg] = useState("");
  // key ใหม่ทุกครั้งที่แสดง -> ข้อความเดิมกดซ้ำก็อ่านออกเสียงใหม่ + นับเวลาใหม่
  const [seq, setSeq] = useState(0);
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const show = useCallback((text) => {
    clearTimeout(timer.current);
    setMsg(String(text || ""));
    setSeq((n) => n + 1);
    timer.current = setTimeout(() => setMsg(""), DURATION_MS);
  }, []);

  const node = (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 z-50 flex justify-center px-6"
      style={{ bottom: "calc(6.5rem + env(safe-area-inset-bottom, 0px))" }}
    >
      {msg ? (
        <p
          key={seq}
          role="status"
          data-testid="cap-toast"
          className="max-w-[420px] rounded-full bg-[color:var(--navy)] px-4 py-2.5 text-center text-[14px] font-medium text-white shadow-lg"
        >
          {msg}
        </p>
      ) : null}
    </div>
  );

  return [show, node];
}
