"use client";

// Sao chép từ page khác (page die → page mới dựng lại trong 1 lần bấm): cài đặt riêng, kiến thức riêng, ảnh, bộ câu hỏi mẫu.
// Bấm lại không nhân đôi (mục trùng loại + tiêu đề, ảnh trùng nội dung, câu hỏi trùng thì bỏ).
import { useState } from "react";
import { Copy, X } from "lucide-react";
import { cn } from "@/lib/utils";
import SearchableSelect from "@/components/ui/searchable-select";
import { ActionButton, ErrorBox, api, btnCls } from "../shared";
import type { PageItem } from "./types";

const PARTS: [keyof What, string][] = [["settings", "Cài đặt riêng (trừ chế độ gửi thật)"], ["kb", "Kiến thức riêng (trả lời nhanh, sản phẩm, chính sách, FAQ…)"], ["images", "Ảnh"], ["tests", "Bộ câu hỏi mẫu"]];
type What = { settings: boolean; kb: boolean; images: boolean; tests: boolean };

export function CopyDialog({ target, pages, onClose, onDone }: { target: PageItem; pages: PageItem[]; onClose: () => void; onDone: (msg: string) => void }) {
    const sources = pages.filter((p) => p.page_id !== target.page_id);
    const [from, setFrom] = useState(sources[0]?.page_id || "");
    const [what, setWhat] = useState<What>({ settings: true, kb: true, images: true, tests: true });
    const [err, setErr] = useState("");
    const run = async () => {
        setErr("");
        try {
            const r = await api<{ settings: boolean; kb: number; images: number; tests: number }>("/api/talpha/ai-chatbot/pages",
                { json: { action: "copy_from", page_id: target.page_id, from_page_id: from, what } });
            onDone(`Đã chép từ "${sources.find((p) => p.page_id === from)?.name}": ${r.settings ? "cài đặt · " : ""}${r.kb} mục kiến thức · ${r.images} ảnh · ${r.tests} câu hỏi mẫu`);
        } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    };
    return (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4" onClick={onClose}>
            <div className="w-full max-w-lg rounded-xl bg-background p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
                <div className="mb-3 flex items-center gap-2"><h3 className="text-base font-semibold">Sao chép sang “{target.name}”</h3>
                    <button type="button" className={cn(btnCls, "ml-auto")} onClick={onClose} aria-label="Đóng"><X className="h-4 w-4" /></button></div>
                {sources.length ? (
                    <div className="space-y-3 text-sm">
                        <div className="block">Chép từ page
                            <SearchableSelect ariaLabel="Chép từ page" placeholder="Chọn page nguồn" value={from} onChange={setFrom} buttonClassName="mt-1"
                                options={sources.map((p) => ({ value: p.page_id, label: p.name, hint: `${p.market || "—"} · ${p.kb_total || 0} mục` }))} /></div>
                        <div className="space-y-1">
                            {PARTS.map(([k, l]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={what[k]} onChange={(e) => setWhat({ ...what, [k]: e.target.checked })} /> {l}</label>)}
                        </div>
                        <p className="text-xs text-muted-foreground">Chép THÊM vào page này — mục / ảnh / câu hỏi đã có thì giữ nguyên, không nhân đôi. Cài đặt riêng thì THAY bằng của page nguồn, trừ chế độ gửi thật — page này vẫn chạy thử cho tới khi bạn chuyển. Page nguồn không bị đổi gì.</p>
                    </div>
                ) : <p className="text-sm text-muted-foreground">Chưa có page nào khác trong danh sách để chép.</p>}
                {err && <div className="mt-3"><ErrorBox>{err}</ErrorBox></div>}
                <div className="mt-4 flex justify-end gap-2"><button type="button" className={btnCls} onClick={onClose}>Huỷ</button>
                    <ActionButton primary onClick={run} disabled={!from || !Object.values(what).some(Boolean)}><Copy className="h-4 w-4" /> Sao chép</ActionButton></div>
            </div>
        </div>
    );
}
