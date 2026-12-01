"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { cn } from "../../utils";
import { HANDLING_NOTE_MAX, type HandlingItem } from "@/lib/talpha/order-handling";

/* ═══════════════════════════════════════════════════════════════════
   HAI CỘT NHẬP TAY CỦA SỔ ĐƠN HÀNG — "Xử lý" và "Ghi chú xử lý"
   (Sỹ Anh yêu cầu 01/12/2026). Dùng chung cho sổ Đài và sổ các nước khác.

   • "Xử lý": bấm là đánh dấu sale · vận đơn đã xử lý đơn, bấm lần nữa là bỏ. Đổi ngay trên màn rồi mới
     gửi máy chủ; gửi hỏng thì trả về như cũ và ô viền đỏ.
   • "Ghi chú xử lý": gõ xong bấm Enter hoặc bấm ra ngoài là lưu, Esc là bỏ chữ đang gõ. Lưu hỏng thì GIỮ
     chữ vừa gõ trong ô (viền đỏ) để bấm Enter lưu lại — không bắt gõ lại.
   Chưa đọc được dữ liệu đã lưu thì hai ô KHOÁ: bấm lúc đó là đè lên thứ người khác đã ghi mà mình chưa thấy.
   ═══════════════════════════════════════════════════════════════════ */

type Patch = { done?: boolean; note?: string };
export type OrderHandling = {
    items: Record<string, HandlingItem>;
    /** Đọc xong lần đầu chưa — chưa xong thì ô khoá. */
    ready: boolean;
    /** Lỗi đọc: hai cột khoá lại, sổ vẫn dùng được. */
    loadError: string;
    /** Lỗi lưu của từng đơn (theo mã đơn). */
    errors: Record<string, string>;
    save: (orderNo: string, patch: Patch) => Promise<boolean>;
    reload: () => void;
};

const EMPTY: HandlingItem = { done: false, note: "", by: null, at: null };

export function useOrderHandling(market: string): OrderHandling {
    const [items, setItems] = useState<Record<string, HandlingItem>>({});
    const [ready, setReady] = useState(false);
    const [loadError, setLoadError] = useState("");
    const [errors, setErrors] = useState<Record<string, string>>({});
    const itemsRef = useRef(items);
    useEffect(() => { itemsRef.current = items; }, [items]);

    const reload = useCallback(() => {
        fetch(`/api/talpha/order-handling?market=${market}`)
            .then(async (res) => {
                const j = await res.json();
                if (!res.ok) throw new Error(j.error || "Không đọc được cột xử lý đơn");
                setItems(j.items || {}); setLoadError(""); setReady(true);
            })
            .catch((e) => setLoadError(e instanceof Error ? e.message : "Không đọc được cột xử lý đơn"));
    }, [market]);
    useEffect(() => { reload(); }, [reload]);

    const save = useCallback(async (orderNo: string, patch: Patch): Promise<boolean> => {
        const before = itemsRef.current[orderNo] ?? EMPTY;
        // Chỉ ô "Xử lý" đổi trước trên màn; ghi chú giữ ở ô đang gõ cho tới khi máy chủ nhận.
        if (patch.done !== undefined) setItems((cur) => ({ ...cur, [orderNo]: { ...(cur[orderNo] ?? EMPTY), done: patch.done as boolean } }));
        setErrors((cur) => { if (!(orderNo in cur)) return cur; const next = { ...cur }; delete next[orderNo]; return next; });
        try {
            const res = await fetch(`/api/talpha/order-handling?market=${market}`, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ order_no: orderNo, ...patch }),
            });
            const j = await res.json();
            if (!res.ok) throw new Error(j.error || "Không lưu được");
            const saved = j.item as HandlingItem;
            // Chỉ nhận lại ô vừa gửi + người / lúc sửa: lượt lưu khác của cùng đơn có thể đang trên đường.
            setItems((cur) => ({
                ...cur,
                [orderNo]: {
                    ...(cur[orderNo] ?? EMPTY),
                    ...(patch.done !== undefined ? { done: saved.done } : {}),
                    ...(patch.note !== undefined ? { note: saved.note } : {}),
                    by: saved.by, at: saved.at,
                },
            }));
            return true;
        } catch (e) {
            if (patch.done !== undefined) setItems((cur) => ({ ...cur, [orderNo]: { ...(cur[orderNo] ?? EMPTY), done: before.done } }));
            setErrors((cur) => ({ ...cur, [orderNo]: e instanceof Error ? e.message : "Không lưu được" }));
            return false;
        }
    }, [market]);

    return { items, ready, loadError, errors, save, reload };
}

const p2 = (n: number) => String(n).padStart(2, "0");
/** "Thương sửa lúc 10:32 01/12" — ai đụng tới đơn gần nhất. */
export function handlingStamp(h?: HandlingItem | null): string {
    if (!h?.at) return "";
    const d = new Date(h.at);
    if (Number.isNaN(d.getTime())) return "";
    return `${h.by || "(không rõ ai)"} sửa lúc ${p2(d.getHours())}:${p2(d.getMinutes())} ${p2(d.getDate())}/${p2(d.getMonth() + 1)}`;
}

type CellProps = {
    orderNo: string; h?: HandlingItem; error?: string;
    /** Khoá ô kèm lý do (chưa đọc xong / đọc lỗi). */
    lock?: string;
    onSave: (orderNo: string, patch: Patch) => Promise<boolean>;
};
const NO_ORDER = "Dòng này chưa có mã đơn nên chưa ghi được";

export const HandlingStatusCell = memo(function HandlingStatusCell({ orderNo, h, error, lock, onSave }: CellProps) {
    const done = !!h?.done;
    const blocked = !orderNo ? NO_ORDER : lock || "";
    const stamp = handlingStamp(h);
    return (
        <button type="button" disabled={!!blocked} aria-pressed={done}
            onClick={(e) => { e.stopPropagation(); onSave(orderNo, { done: !done }); }}
            title={blocked || (error ? `Chưa lưu được: ${error} — bấm lại`
                : `${done ? "Sale · vận đơn đã xử lý đơn này — bấm để bỏ đánh dấu" : "Chưa ai xử lý — bấm khi đã xử lý xong"}${stamp ? ` · ${stamp}` : ""}`)}
            className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-px text-[10.5px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                done ? "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 dark:border-emerald-500 dark:bg-emerald-500 dark:text-emerald-950"
                    : "border-dashed border-muted-foreground/40 text-muted-foreground hover:border-foreground/50 hover:text-foreground",
                error && "ring-2 ring-rose-400")}>
            {done && <Check className="h-3 w-3" />}{done ? "Đã xử lý" : "Chưa xử lý"}
        </button>
    );
});

export const HandlingNoteCell = memo(function HandlingNoteCell({ orderNo, h, error, lock, onSave, className }: CellProps & { className?: string }) {
    const saved = h?.note ?? "";
    // null = không gõ gì, ô hiện đúng chữ đã lưu (kể cả khi người khác vừa sửa và sổ tải lại).
    const [draft, setDraft] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const blocked = !orderNo ? NO_ORDER : lock || "";
    const stamp = handlingStamp(h);
    const commit = async () => {
        if (draft === null || busy) return;
        const text = draft.replace(/\s+/g, " ").trim();
        if (text === saved) { setDraft(null); return; }
        setBusy(true);
        const ok = await onSave(orderNo, { note: text });
        setBusy(false);
        if (ok) setDraft(null);
    };
    return (
        <input value={draft ?? saved} disabled={!!blocked} maxLength={HANDLING_NOTE_MAX}
            aria-label={`Ghi chú xử lý đơn ${orderNo}`} placeholder={blocked ? "" : "ghi chú…"}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                else if (e.key === "Escape") { setDraft(null); const el = e.currentTarget; setTimeout(() => el.blur(), 0); }
            }}
            title={blocked || (error ? `Chưa lưu được: ${error} — bấm Enter để lưu lại`
                : `${draft ?? saved}${draft ?? saved ? " — " : ""}gõ xong bấm Enter là lưu${stamp ? ` · ${stamp}` : ""}`)}
            className={cn("rounded border border-transparent bg-transparent px-1.5 py-px text-[11px] text-foreground placeholder:text-muted-foreground/40 hover:border-border focus:border-foreground/40 focus:bg-card focus:outline-none disabled:cursor-not-allowed disabled:opacity-50",
                busy && "opacity-60", error && "border-rose-400 hover:border-rose-400", className)} />
    );
});
