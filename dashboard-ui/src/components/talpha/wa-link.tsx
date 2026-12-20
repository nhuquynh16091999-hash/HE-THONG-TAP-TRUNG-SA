"use client";

import { useState, type MouseEvent } from "react";
import { MessageCircle } from "lucide-react";
import { copyWaPhoto, loadWaPhoto } from "@/lib/talpha/wa-photo";
import { cn } from "./utils";

/**
 * Nút mở WhatsApp với khách, kèm tin soạn sẵn (Sỹ Anh chốt 29/09/2026: chỉ UAE; nút phải TO,
 * đặt chỗ bấm ngay được). Tin đi THEO TRẠNG THÁI GIAO từ 01/12/2026 — chưa gửi hàng thì xác nhận
 * đơn, giao hỏng thì câu theo lý do… (`shipmentWaMessage`); `kind` là tên loại tin, hiện khi rê chuột.
 *
 * `href` dựng sẵn ở máy chủ (lib/talpha/whatsapp.ts): nước không bật WhatsApp, hoặc số không
 * chắc, thì máy chủ trả null và nút không hiện — link sai là nhắn nhầm người.
 *
 * `photo` (20/12/2026) = mã hàng cần gửi kèm ảnh: trên máy tính, bấm là chép ảnh vào bộ nhớ tạm rồi mở khung chat, dán là
 * ảnh vào. Chép xong mới mở — trang mất tiêu điểm là trình duyệt không cho chép. Điện thoại thì chỉ mở tin chữ.
 *
 *   md — trong bảng (Sổ đơn, danh sách vận đơn)
 *   lg — trên thẻ cảnh báo (Theo dõi vận đơn)
 */
export default function WaLink({ href, kind, size = "md", className, market, photo }: {
    href?: string | null; kind?: string | null; size?: "md" | "lg"; className?: string; market?: string; photo?: string[];
}) {
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState<{ ok: boolean; note: string } | null>(null);
    if (!href) return null;
    const phone = href.replace(/^https:\/\/wa\.me\//, "+").replace(/\?.*$/, "");
    const withPhoto = !!market && !!photo?.length;
    const canCopy = () => withPhoto && window.matchMedia("(pointer: fine)").matches
        && typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write;
    const preload = () => { if (canCopy()) loadWaPhoto(market!, photo!).catch(() => undefined); };
    const onClick = async (e: MouseEvent) => {
        if (!canCopy()) return;
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        const result = await copyWaPhoto(market!, photo!);
        setBusy(false);
        const tab = window.open(href, "_blank");
        if (tab) tab.opener = null;
        setNote(tab ? result : { ok: false, note: "Trình duyệt chặn cửa sổ, bấm lại" });
    };
    const link = (
        <a href={href} target="_blank" rel="noopener noreferrer"
            onClick={onClick} onPointerEnter={preload} onFocus={preload} aria-busy={busy || undefined}
            title={`Mở WhatsApp ${phone} — tin soạn sẵn: ${kind || "nhắn khách"}. Đọc lại, sửa được trước khi bấm gửi${withPhoto ? `. Ảnh ${photo!.join(", ")} được chép sẵn: dán (⌘V / Ctrl+V) vào khung chat` : ""}`}
            className={cn("inline-flex flex-none items-center justify-center gap-1.5 rounded-lg bg-emerald-600 font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:bg-emerald-500 dark:text-emerald-950 dark:hover:bg-emerald-400",
                size === "lg" ? "px-4 py-2 text-sm" : "px-3 py-1 text-[12.5px]", busy && "opacity-60", className)}>
            <MessageCircle className={size === "lg" ? "h-4 w-4" : "h-3.5 w-3.5"} />WhatsApp
        </a>
    );
    if (!withPhoto) return link;
    return (
        <span className="inline-flex flex-col items-start gap-0.5">
            {link}
            {note && <span role="status" className={cn("whitespace-normal text-[10.5px] leading-tight", note.ok ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300")}>{note.note}</span>}
        </span>
    );
}
