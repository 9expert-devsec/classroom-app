// src/app/classroom/masterclass/success/MasterclassSuccessClient.jsx
"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import MasterclassStepHeader from "../MasterclassStepHeader";
import UserButton from "@/components/ui/UserButton";
import AnimatedCheck from "@/components/icons/check-success";
import { KioskScroll } from "../../KioskCardBody";

function pick(sp, key) {
  const v = sp?.[key];
  return Array.isArray(v) ? v[0] || "" : v || "";
}

export default function MasterclassSuccessClient({ searchParams = {} }) {
  const router = useRouter();

  const classId =
    pick(searchParams, "classId") || pick(searchParams, "classid");
  const day = Number(pick(searchParams, "day") || 1);

  const [countdown, setCountdown] = useState(5); // ⬅️ เริ่ม 5 วินาที

  const message = useMemo(() => {
    return "ระบบบันทึกการเช็คอินเรียบร้อยแล้ว";
  }, []);

  // ✅ กลับไป Step 1 ของ "คลาสเดิม" เพื่อเช็คอินคนถัดไปได้ทันที
  // ถ้าไม่มี classId (เข้าหน้านี้ตรง ๆ) ค่อยกลับไปหน้ารายการคอร์ส
  const nextHref = useMemo(() => {
    if (!classId) return "/classroom/masterclass";
    const qs = new URLSearchParams();
    qs.set("classId", classId);
    qs.set("day", String(day > 0 ? day : 1));
    return `/classroom/masterclass/checkin?${qs.toString()}`;
  }, [classId, day]);

  // 🔥 Countdown & Auto-Redirect
  useEffect(() => {
    if (countdown <= 0) {
      router.push(nextHref);
      return;
    }

    const timer = setTimeout(() => {
      setCountdown((prev) => prev - 1);
    }, 1000);

    return () => clearTimeout(timer);
  }, [countdown, router, nextHref]);

  function handleBack() {
    router.push(nextHref);
  }

  return (
    // R5-6a: แถบขั้นตอนอยู่นอกพื้นที่เลื่อน — เลื่อนเฉพาะเนื้อหาด้านล่าง
    <div className="flex h-full min-h-0 flex-col">
      <MasterclassStepHeader currentStep={3} />

      {/* แท็บเล็ตแนวตั้ง: หน้าตาเดียวกับ Step 4 ของเช็คอินปกติ — ไอคอนเดิม ระยะแน่น ปุ่มเดียว "เสร็จสิ้น" */}
      <KioskScroll className="px-6 py-6 flex flex-col items-center text-center gap-4">
        {/* ขนาดตายตัว + shrink-0: SVG เป็นลูก flex ตรง ๆ ของพื้นที่เลื่อน — ถ้าไม่ล็อก จอเตี้ยจะบีบสูงเหลือ ~0 (เห็นเป็นจุดเล็ก)
            140px ปกติ · จอสูงไม่ถึง 900px ลดเป็น 96px คงที่ */}
        <div className="h-[140px] w-[140px] shrink-0 [@media(max-height:899px)]:h-24 [@media(max-height:899px)]:w-24">
          <AnimatedCheck size={140} className="h-full w-full" />
        </div>

        <div className="w-full flex flex-col items-center">
          <h2 className="sm:text-2xl lg:text-xl font-semibold text-front-text">
            เช็คอินสำเร็จ
          </h2>

          <p className="mt-1 sm:text-lg lg:text-base text-front-textMuted">
            {message}
          </p>

          <p className="mt-3 sm:text-base lg:text-sm text-front-textMuted">
            ระบบจะพากลับไปหน้าค้นหาชื่ออัตโนมัติใน {countdown} วินาที...
          </p>
        </div>

        <div className="w-full max-w-sm">
          {/* UserButton ต่อ className โดยไม่เว้นวรรค -> ใส่ช่องว่างนำหน้าเอง */}
          <UserButton className=" w-full" onClick={handleBack}>
            เสร็จสิ้น
          </UserButton>
        </div>
      </KioskScroll>
    </div>
  );
}
