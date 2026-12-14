// src/app/classroom/checkin/success/CheckinSuccessClient.jsx
"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useMemo } from "react";
import StepHeader from "../StepHeader";
import UserButton from "@/components/ui/UserButton";
import AnimatedCheck from "@/components/icons/check-success";
import LunchQrStep from "./LunchQrStep";
import { KioskScroll } from "../../KioskCardBody";

function pick(sp, key) {
  const v = sp?.[key];
  return Array.isArray(v) ? v[0] || "" : v || "";
}

export default function CheckinSuccessPage({ searchParams = {} }) {
  const router = useRouter();
  const sid = pick(searchParams, "sid");
  const cid = pick(searchParams, "cid"); // ✅ P3b: classId สำหรับขอ QR สั่งอาหาร

  // P3b: ถ้ามี Step 3 (QR สั่งอาหาร) ให้ผู้เรียนกดเองไม่ต้องรีบเด้งกลับ
  const [hasLunchStep, setHasLunchStep] = useState(false);

  const [countdown, setCountdown] = useState(5);

  const message = useMemo(() => {
    return "ระบบบันทึกการเช็คอินเรียบร้อยแล้ว";
  }, []);

  // 🔥 Countdown & Auto-Redirect
  useEffect(() => {
    if (hasLunchStep) return; // มี QR ให้สแกน อย่าเพิ่งเด้งกลับ
    if (countdown <= 0) {
      router.push("/classroom/checkin");
      return;
    }

    const timer = setTimeout(() => {
      setCountdown((prev) => prev - 1);
    }, 1000);

    return () => clearTimeout(timer);
  }, [countdown, router, hasLunchStep]);

  function handleBack() {
    router.push("/classroom/checkin");
  }


  return (
    // R5-6a: แถบขั้นตอนอยู่นอกพื้นที่เลื่อน — เลื่อนเฉพาะเนื้อหาด้านล่าง (QR)
    <div className="flex h-full min-h-0 flex-col">
      <StepHeader currentStep={4} />

      {/* แท็บเล็ตแนวตั้ง: ไอคอนเดิม ระยะห่างแน่นขึ้น ปุ่มเดียว "เสร็จสิ้น" ทุกแบบ (คูปอง / Set / ไม่รับอาหาร) */}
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

          {/* ✅ P3b Step 3: QR สั่งอาหารกลางวัน (โผล่เฉพาะคนที่เลือกคูปองวันนี้) */}
          <LunchQrStep
            studentId={sid}
            classId={cid}
            onReady={() => setHasLunchStep(true)}
          />

          {!hasLunchStep && (
            <p className="mt-3 sm:text-base lg:text-sm text-front-textMuted">
              ระบบจะพากลับไปหน้าเช็คอินอัตโนมัติใน {countdown} วินาที...
            </p>
          )}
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
