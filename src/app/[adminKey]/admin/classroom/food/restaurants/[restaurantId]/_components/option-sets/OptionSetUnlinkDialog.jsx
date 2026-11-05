"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import ModeCard from "./ModeCard";

/**
 * Confirm before unlinking: nothing is written until onConfirm(mode).
 * The mode applies to every menu in this save. Mounted only while open.
 */
export default function OptionSetUnlinkDialog({ set, menus, onClose, onConfirm }) {
  const [mode, setMode] = useState("remove");
  const n = menus.length;
  const card = { name: "option-set-unlink-mode", mode, setMode };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[calc(100svh-1rem)] w-[calc(100vw-1rem)] max-w-[580px] flex-col gap-0 rounded-2xl bg-white p-0">
        <div className="border-b border-admin-border px-5 py-4 pr-12">
          <DialogTitle className="text-lg">เลิกผูก “{set.name}” จาก {n} เมนู?</DialogTitle>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <DialogDescription className="text-sm text-admin-text">
            เมนูที่จะเลิกผูก: {menus.map((m) => m.name).join(", ")}
          </DialogDescription>

          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold text-admin-text">ตัวเลือกในเมนูเหล่านี้</legend>
            <ModeCard
              {...card}
              value="remove"
              title="เอาออกจากเมนู (ค่าเริ่มต้น)"
              body={`กลุ่ม “${set.name}” จะหายจาก ${n} เมนูนี้`}
            />
            <ModeCard
              {...card}
              value="detach"
              title="เก็บไว้เป็นของเมนูนั้น"
              body={`${n} เมนูนี้ยังมีตัวเลือกเหมือนเดิม (รวมราคาที่ปรับเองและตัวที่ซ่อนไว้) แต่จากนี้ต้องแก้ทีละเมนู`}
            />
          </fieldset>

          {mode === "remove" && (
            <p className="text-xs text-amber-700">
              ผู้เรียนที่เลือกตัวเลือกนี้ไว้ในตะกร้าและยังไม่ได้ส่ง จะไม่ได้ตัวเลือกนี้เมื่อส่งออเดอร์
            </p>
          )}
          <p className="text-xs text-admin-textMuted">ออเดอร์ที่สั่งไปแล้วไม่กระทบไม่ว่าเลือกแบบไหน</p>
        </div>

        <div className="flex justify-end gap-3 border-t border-admin-border px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-admin-border bg-white px-5 py-2.5 text-sm font-medium hover:bg-admin-surfaceMuted"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={() => onConfirm(mode)}
            className={`rounded-xl px-5 py-2.5 text-sm font-semibold text-white ${
              mode === "remove" ? "bg-red-600 hover:bg-red-700" : "bg-brand-primaryDark hover:brightness-110"
            }`}
          >
            {mode === "remove" ? `เอาออกจาก ${n} เมนู` : `เลิกผูกและเก็บไว้ใน ${n} เมนู`}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
