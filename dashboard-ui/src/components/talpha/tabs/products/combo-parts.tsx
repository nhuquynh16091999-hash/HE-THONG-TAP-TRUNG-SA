"use client";

// Món lẻ trong combo (21/12/2026) — cột trái khung chi tiết khi món là combo tạo trên dashboard (thay bảng số liệu POS). Mỗi dòng một
// món lẻ trên POS + số lượng + mẫu áp dụng (vd "January"; trống = mọi mẫu) — để sau này lên đơn POS tách combo thành món lẻ.
// Nguồn: /api/talpha/product-combos (lưu món lẻ, bỏ combo).
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import SearchableSelect from "@/components/ui/searchable-select";
import { ActionButton, ErrorBox, api, btnCls, inputCls, useApi } from "../ai-chatbot/shared";
import type { ComboPartRow, Detail } from "./profile-types";

const COMBO_API = "/api/talpha/product-combos";

export function ComboParts({ combo, canWrite, onSaved, onRemoved }: {
    combo: NonNullable<Detail["combo"]>; canWrite: boolean; onSaved: () => void; onRemoved: () => void;
}) {
    const items = useApi<{ items: { value: string; label: string }[] }>(canWrite ? `${COMBO_API}?items=${encodeURIComponent(combo.shop)}` : null);
    const [rows, setRows] = useState<ComboPartRow[]>(combo.parts);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
    const dirty = JSON.stringify(rows) !== JSON.stringify(combo.parts);
    const set = (i: number, patch: Partial<ComboPartRow>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
    const options = items.data?.items || [];

    const save = async () => {
        setMsg(null);
        try {
            const r = await api<{ parts: ComboPartRow[] }>(COMBO_API, { method: "PUT", json: { key: combo.key, parts: rows.filter((x) => x.variation_id) } });
            setRows(r.parts);
            setMsg({ ok: true, text: "Đã lưu món lẻ." });
            onSaved();
        } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); }
    };
    const remove = async () => {
        if (!window.confirm(`Bỏ combo "${combo.name}"?\n\nPage / camp đang chọn combo này sẽ không còn món để AI chat. Hồ sơ và ảnh giữ nguyên — tạo lại cùng tên là có lại.`)) return;
        try { await api(`${COMBO_API}?key=${encodeURIComponent(combo.key)}`, { method: "DELETE" }); onRemoved(); }
        catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); }
    };

    return (
        <section className="space-y-2 text-sm">
            <h4 className="font-semibold text-foreground">Món lẻ trong combo</h4>
            <p className="text-xs text-muted-foreground">
                Combo chỉ có trên dashboard, POS không có. Khai các món lẻ trên POS để sau này lên đơn tách combo ra món lẻ. Món chỉ thuộc một mẫu thì
                ghi mẫu (vd January), để trống là mọi mẫu. Chưa khai món lẻ thì AI vẫn chat được theo hồ sơ.
            </p>
            {items.error && <ErrorBox>{items.error}</ErrorBox>}
            {rows.length === 0 && <p className="text-xs italic text-muted-foreground">Chưa có món lẻ nào.</p>}
            <div className="space-y-2">
                {rows.map((r, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-border/60 p-2">
                        {canWrite ? (
                            <SearchableSelect ariaLabel="Món lẻ trên POS" placeholder="Chọn món lẻ trên POS" value={r.variation_id} buttonClassName="min-w-0 flex-1 basis-56"
                                onChange={(v) => set(i, { variation_id: v, name: options.find((o) => o.value === v)?.label || "" })}
                                options={options.length || !r.variation_id ? options : [{ value: r.variation_id, label: r.name }]} />
                        ) : <span className="min-w-0 flex-1 basis-56 truncate">{r.name}</span>}
                        <label className="flex items-center gap-1 text-xs text-muted-foreground">SL
                            <input type="number" min={1} max={20} className={`${inputCls} w-16`} value={r.qty} disabled={!canWrite}
                                onChange={(e) => set(i, { qty: Number(e.target.value) || 1 })} /></label>
                        <input className={`${inputCls} w-32`} placeholder="Mẫu (trống = mọi mẫu)" value={r.variant} maxLength={40} disabled={!canWrite}
                            onChange={(e) => set(i, { variant: e.target.value })} />
                        {canWrite && <button type="button" aria-label="Bỏ dòng" className="rounded p-1 text-muted-foreground hover:text-rose-600"
                            onClick={() => setRows((x) => x.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>}
                    </div>
                ))}
            </div>
            {canWrite && (
                <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className={btnCls} onClick={() => setRows((x) => [...x, { variation_id: "", name: "", qty: 1, variant: "" }])}>
                        <Plus className="h-4 w-4" /> Thêm món lẻ</button>
                    <ActionButton primary disabled={!dirty} onClick={save}>Lưu món lẻ</ActionButton>
                    <button type="button" className={`${btnCls} ml-auto text-rose-600`} onClick={remove}><Trash2 className="h-4 w-4" /> Bỏ combo</button>
                </div>
            )}
            {msg && <p role="status" className={msg.ok ? "text-xs text-emerald-600" : "text-xs text-rose-600"}>{msg.text}</p>}
        </section>
    );
}
