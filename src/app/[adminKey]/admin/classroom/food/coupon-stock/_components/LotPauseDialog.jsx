"use client";

// ปิดชั่วคราว / เปิดใช้งานล็อต — ยืนยันสั้น ๆ พร้อมจำนวนรหัสที่ยังไม่ใช้ที่จะถูกระงับ / ปล่อยคืน
// ไม่แตะรหัส (ไม่ void ไม่ลบ) — แค่ assignCode ไม่หยิบรหัสว่างของล็อตนี้ระหว่างปิด
import { useState } from "react";
import { toast } from "sonner";
import { Loader2, Pause, Play } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { isLotPaused, lotApi, lotLabel } from "./stockUi";

/** Mounted only while open. onDone() after a successful pause / resume. */
export default function LotPauseDialog({ lot, onClose, onDone }) {
  const resuming = isLotPaused(lot);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // ตัวเลขบนการ์ด (ยังไม่หมดอายุ) — server แจ้งจำนวนจริงหลังทำรายการ
  const unused = lot.available || 0;

  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { ok, data } = await lotApi(resuming ? "/resume" : "/pause", { lotId: lot.lotId });
      if (!ok) {
        setError(data.error || (resuming ? "เปิดใช้งานล็อตไม่สำเร็จ" : "ปิดล็อตชั่วคราวไม่สำเร็จ"));
        return;
      }
      toast.success(
        resuming
          ? `เปิดใช้งานล็อตแล้ว — รหัสที่ยังไม่ใช้ ${data.availableNotExpired} ใบกลับมาใช้ได้`
          : `ปิดล็อตชั่วคราวแล้ว — ระงับรหัสที่ยังไม่ใช้ ${data.availableNotExpired} ใบ`,
      );
      onDone();
    } catch (err) {
      console.error(err);
      setError(resuming ? "เปิดใช้งานล็อตไม่สำเร็จ" : "ปิดล็อตชั่วคราวไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-md rounded-2xl bg-white">
        <DialogTitle className="text-lg">{resuming ? "เปิดใช้งานล็อต" : "ปิดล็อตชั่วคราว"}</DialogTitle>

        <div className="rounded-xl bg-admin-surfaceMuted p-3">
          <div className="break-words font-semibold text-admin-text">{lotLabel(lot.importBatch)}</div>
          <div className="text-xs text-admin-textMuted">
            หมดอายุ {lot.expiresYMD || "—"} · {lot.total} ใบ
          </div>
        </div>

        <DialogDescription className="text-sm text-admin-text">
          {resuming
            ? `รหัสที่ยังไม่ใช้ ${unused} ใบจะกลับมาจ่ายให้ออเดอร์ใหม่ได้`
            : `รหัสที่ยังไม่ใช้ ${unused} ใบจะไม่ถูกจ่ายให้ออเดอร์ใหม่จนกว่าจะเปิดใช้งาน — ไม่มีรหัสใดถูกยกเลิกหรือลบ · ใบที่จองไว้แล้ว / ส่งมอบแล้ว / รอคืน ยังใช้งานได้ตามปกติ`}
        </DialogDescription>

        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="flex-1 rounded-xl border border-admin-border bg-white py-2.5 text-sm font-medium hover:bg-admin-surfaceMuted disabled:opacity-50"
          >
            ปิด
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={busy}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand-primaryDark py-2.5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : resuming ? (
              <Play className="h-4 w-4" />
            ) : (
              <Pause className="h-4 w-4" />
            )}
            {resuming ? "เปิดใช้งาน" : "ปิดชั่วคราว"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
