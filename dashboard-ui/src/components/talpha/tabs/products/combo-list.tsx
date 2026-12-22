"use client";

// Combo sản phẩm (21/12/2026, Tuân: "tạm thêm 1 sản phẩm là combo … sp ở kho của tôi là sp lẻ") — khối ngay trên bảng SKU của tab
// 📦 Sản phẩm. Combo chỉ có trên dashboard: bấm một dòng mở cùng khung chi tiết như món POS (hồ sơ + ảnh cho AI Chatbot, món lẻ trong
// combo — combo-parts.tsx). Nguồn: /api/talpha/product-combos.
import { useState } from "react";
import { Plus } from "lucide-react";
import SearchableSelect from "@/components/ui/searchable-select";
import { ActionButton, ErrorBox, Pill, api, btnCls, inputCls, useApi } from "../ai-chatbot/shared";
import type { SkuRow } from "../../data/inventory";
import { STATUS_PILL } from "./product-detail";

type ComboItem = { key: string; shop: string; name: string; parts: number };
type CombosData = { combos: ComboItem[]; shops: { code: string; label: string }[] };
type ProfileState = Record<string, { status: keyof typeof STATUS_PILL; filled: number; total: number; images: number; name: string | null }>;

/** Dòng combo → dạng dòng SKU để mở khung chi tiết chung. */
export const comboSku = (c: { key: string; shop: string; name: string }): SkuRow => ({
    code: c.key, shops: [c.shop], name: c.name, cat: "Combo", total: 0, perDay: null, days: null, status: "Combo", mkt: "",
});

export function ComboList({ version, profiles, onOpen }: { version: number; profiles?: ProfileState; onOpen: (sku: SkuRow) => void }) {
    const { data, error, reload } = useApi<CombosData>(`/api/talpha/product-combos?v=${version}`);
    const [adding, setAdding] = useState(false);
    const [name, setName] = useState("");
    const [shop, setShop] = useState("");
    const [err, setErr] = useState("");

    if (error) return <ErrorBox>Không tải được combo: {error}</ErrorBox>;
    if (!data) return null;
    const canCreate = data.shops.length > 0;
    if (!data.combos.length && !canCreate) return null;
    const shopLabel = (code: string) => data.shops.find((s) => s.code === code)?.label || code;

    const create = async () => {
        setErr("");
        try {
            const r = await api<{ key: string }>("/api/talpha/product-combos", { json: { shop: shop || data.shops[0]?.code, name } });
            const s = shop || data.shops[0]?.code || "";
            setAdding(false); setName(""); setShop("");
            await reload();
            onOpen(comboSku({ key: r.key, shop: s, name: name.trim() }));
        } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    };

    return (
        <div className="rounded-lg border border-border bg-card p-4">
            <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">Combo <span className="text-xs font-normal text-muted-foreground">· chỉ có trên dashboard, gồm các món lẻ trên POS</span></h3>
                {canCreate && !adding && <button type="button" className={`${btnCls} ml-auto`} onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Tạo combo</button>}
            </div>
            {adding && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input className={`${inputCls} max-w-xs`} placeholder="Tên combo, vd Birthstone - combo" value={name} maxLength={80} autoFocus
                        onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) void create(); }} />
                    <SearchableSelect ariaLabel="Shop của combo" placeholder="Chọn shop" value={shop || data.shops[0]?.code || ""} onChange={setShop} buttonClassName="w-56"
                        options={data.shops.map((s) => ({ value: s.code, label: s.label }))} />
                    <ActionButton primary disabled={name.trim().length < 2} onClick={create}>Tạo</ActionButton>
                    <button type="button" className={btnCls} onClick={() => { setAdding(false); setErr(""); }}>Huỷ</button>
                    {err && <span className="w-full text-xs text-rose-600">{err}</span>}
                </div>
            )}
            {data.combos.length > 0 ? (
                <div className="mt-2 divide-y divide-border/60">
                    {data.combos.map((c) => {
                        const p = profiles?.[c.key];
                        return (
                            <button key={c.key} type="button" onClick={() => onOpen(comboSku(c))}
                                className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 py-2 text-left hover:bg-muted/40">
                                <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{p?.name && p.name !== c.name ? <>{c.name} <span className="font-normal text-muted-foreground">· {p.name}</span></> : c.name}</span>
                                <span className="text-xs text-muted-foreground">{shopLabel(c.shop)} · {c.parts ? `${c.parts} món lẻ` : "chưa khai món lẻ"}</span>
                                {p && <span className="flex items-center gap-1.5 text-xs"><Pill tone={STATUS_PILL[p.status].tone}>{STATUS_PILL[p.status].label}</Pill>
                                    <span className="text-muted-foreground">{p.filled}/{p.total} mục · {p.images} ảnh</span></span>}
                            </button>
                        );
                    })}
                </div>
            ) : !adding && <p className="mt-1 text-xs text-muted-foreground">Kho chỉ có món lẻ mà bán theo bộ: tạo combo để AI Chatbot chat theo bộ, chọn được cho page / camp.</p>}
        </div>
    );
}
