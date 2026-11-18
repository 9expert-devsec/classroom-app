"use client";

// src/app/lunch/[token]/_components/MenuThumb.jsx
//
// NI-1: รูปเมนูฝั่งผู้เรียน — ไม่มีรูป (null / ว่าง / ช่องว่างล้วน) หรือรูปโหลดไม่ได้ = ไม่แสดงอะไรเลย
//   ไม่มีกรอบเทา ไม่มีไอคอน ไม่จองพื้นที่ -> parent ที่เป็น flex + gap จะปิดช่องเอง
//   cleanImageSrc ใช้ร่วมกับ hero ของหน้ารายละเอียด เพื่อให้กติกา "ไม่มีรูป" เดียวกันทุกจุด
import { useCallback, useState } from "react";

/** src ที่ใช้ได้ หรือ "" */
export function cleanImageSrc(src) {
  return typeof src === "string" ? src.trim() : "";
}

/**
 * { src, hidden, onError, ref }
 *   hidden = ไม่มี src หรือ src นี้โหลดไม่ได้แล้ว
 *   ref (callback): รูปที่ error ไปก่อน hydrate (onError ไม่ยิงซ้ำ) -> ตรวจตอน element ถูกแนบ
 */
export function useMenuImage(src) {
  const clean = cleanImageSrc(src);
  const [failed, setFailed] = useState("");
  const onError = useCallback(() => setFailed(clean), [clean]);
  const ref = useCallback(
    (img) => {
      if (img && img.complete && !img.naturalWidth) setFailed(clean);
    },
    [clean],
  );
  return { src: clean, hidden: !clean || failed === clean, onError, ref };
}

/** รูปย่อของเมนู — ไม่มีรูป / รูปเสีย -> null */
export default function MenuThumb({ src, alt = "", className = "" }) {
  const { src: clean, hidden, onError, ref } = useMenuImage(src);
  if (hidden) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={ref} src={clean} alt={alt} onError={onError} className={className} />
  );
}
