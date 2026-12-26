"use client";

// Danh sách camp → món (21/12/2026 — user: màn cũ "rườm rà, khó dùng"): tab "Sản phẩm & camp" của từng page (camp của page + dòng
// gập camp chưa nhận ra page). Màn 🧠 → Camp → Sản phẩm riêng đã bỏ cùng ngày. Mỗi camp một dòng: tên camp · ô chọn món (chọn là LƯU, không nút Lưu) · nội dung riêng của camp mở khi bấm.
// Chọn tay một món mà tên gọi trong camp chưa có trong hồ sơ → hỏi nhớ cho camp sau. Nguồn: /api/talpha/ai-camps.
import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import SearchableSelect from "@/components/ui/searchable-select";
import { api, btnCls, btnPrimary, fmtNum, inputCls } from "./shared";

export type CampHow = "manual" | "code" | "shop_name" | "camp_name" | "none";
export type Camp = {
    campaign_id: string; campaign_name: string; spend: number; messages: number; last_date: string;
    loaded?: boolean;   // camp có trong bảng tải thẳng từ Meta (nút "Tải camp mới") — chưa có tin nhắn thì chưa có số
    market: string | null; market_name: string | null; flag: string; country: string | null; marketer: string | null; text: string | null;
    auto_key: string | null; auto_how: CampHow; product_key: string | null; how: CampHow; manual_key: string | null;
    note: string; updated_by: string | null; updated_at: string | null; remembered: boolean;
    page_id: string | null; page_name: string | null;
};
export type CampProduct = { key: string; name: string; countries: string[] };
export type CampsData = {
    camps: Camp[]; unmatched?: Camp[]; days: number; countries: { code: string; label: string; flag: string }[]; products: CampProduct[];
    can_edit: boolean; note_max: number;
};

const HOW: Record<CampHow, string> = {
    manual: "chọn tay", code: "máy tự nhận theo mã", shop_name: "máy tự nhận theo tên món", camp_name: "máy tự nhận theo tên gọi trong camp", none: "",
};
const AUTO = "__auto__";

/**
 * `inPage`: đang ở trong một page — không lặp tên page / nước, camp chưa có món thì nói rõ AI dùng món mặc định của page.
 * `camps`: danh sách khác data.camps (vd data.unmatched — camp chưa nhận ra page).
 */
export function CampList({ data, reload, inPage, camps }: { data: CampsData; reload: () => Promise<void>; inPage?: boolean; camps?: Camp[] }) {
    return (
        <div className="divide-y divide-border/60">
            {(camps || data.camps).map((c) => <CampItem key={c.campaign_id} c={c} d={data} reload={reload} inPage={inPage} />)}
        </div>
    );
}

function CampItem({ c, d, reload, inPage }: { c: Camp; d: CampsData; reload: () => Promise<void>; inPage?: boolean }) {
    const [pick, setPick] = useState(c.manual_key || AUTO);
    const [noteOpen, setNoteOpen] = useState(false);
    const [note, setNote] = useState(c.note);
    const [busy, setBusy] = useState(false);
    const [saved, setSaved] = useState(false);
    const [err, setErr] = useState("");
    const [ask, setAsk] = useState<string | null>(null);   // món vừa chọn tay — hỏi có nhớ tên gọi cho camp sau không
    useEffect(() => { if (!saved) return; const t = setTimeout(() => setSaved(false), 2500); return () => clearTimeout(t); }, [saved]);

    const name = (key: string | null) => d.products.find((p) => p.key === key)?.name || key || "";
    const options = [
        { value: AUTO, label: c.auto_key ? `Tự nhận: ${name(c.auto_key)}` : "Chưa có món" },
        ...d.products.filter((p) => !c.country || p.countries.includes(c.country)).map((p) => ({ value: p.key, label: p.name, hint: p.key })),
    ];
    const has = pick === AUTO ? !!c.auto_key : true;
    const status = pick === AUTO ? (c.auto_key ? HOW[c.auto_how] : inPage ? "chưa có món — AI chat món mặc định của page" : "chưa có món") : HOW.manual;

    async function put(productKey: string | null, nextNote: string, remember = false) {
        setBusy(true); setErr("");
        try {
            await api("/api/talpha/ai-camps", { method: "PUT", json: { campaign_id: c.campaign_id, product_key: productKey, note: nextNote, remember } });
            setSaved(true);
            await reload();
            return true;
        } catch (e) { setErr(e instanceof Error ? e.message : String(e)); return false; }
        finally { setBusy(false); }
    }
    async function choose(v: string) {
        if (v === pick) return;
        const prev = pick;
        setPick(v);
        const key = v === AUTO ? null : v;
        if (!(await put(key, c.note))) { setPick(prev); return; }
        // Chọn tay một món khác món máy tự nhận, mà tên gọi trong camp chưa có trong hồ sơ món đó → hỏi nhớ cho camp sau.
        setAsk(key && c.text && key !== c.auto_key ? key : null);
    }
    async function saveNote() {
        if (await put(pick === AUTO ? null : pick, note.trim())) setNoteOpen(false);
    }

    return (
        <div className="py-2.5">
            <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-72">
                    <div className="break-all text-sm font-medium">{c.campaign_name}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                        {!inPage && c.flag ? `${c.flag} ` : ""}{c.marketer || "chưa rõ marketer"} · {c.messages > 0 || !c.loaded
                            ? <>{fmtNum(c.messages)} tin nhắn · {fmtNum(Math.round(c.spend))}đ</>
                            : <span className="text-sky-700 dark:text-sky-400">mới tải từ Meta — chưa có tin nhắn</span>}
                        {!inPage && c.page_name ? <> · page {c.page_name}</> : null}
                    </div>
                </div>
                <div className="w-full sm:w-80">
                    <SearchableSelect ariaLabel={`Món của camp ${c.campaign_name}`} placeholder="Chọn món" value={pick} onChange={choose} options={options}
                        disabled={!d.can_edit || busy} buttonClassName="w-full" />
                    <div className={cn("mt-0.5 flex items-center gap-1 text-[11px]", has ? "text-muted-foreground" : "text-muted-foreground/80 italic")}>
                        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : saved ? <Check className="h-3 w-3 text-emerald-500" /> : null}
                        <span>{saved ? "đã lưu" : status}</span>
                    </div>
                </div>
            </div>
            {noteOpen ? (
                <div className="mt-2 space-y-1">
                    <textarea className={cn(inputCls, "min-h-[60px] text-xs")} maxLength={d.note_max} value={note} disabled={busy} autoFocus
                        placeholder="Giá khuyến mãi riêng của camp này, quà tặng… — thắng giá chung của nước. Để trống = không có."
                        onChange={(e) => setNote(e.target.value)} />
                    <div className="flex gap-2">
                        <button type="button" className={btnPrimary} disabled={busy || note.trim() === c.note} onClick={saveNote}>Lưu nội dung</button>
                        <button type="button" className={btnCls} disabled={busy} onClick={() => { setNote(c.note); setNoteOpen(false); }}>Huỷ</button>
                    </div>
                </div>
            ) : (d.can_edit || c.note) ? (
                <button type="button" className="mt-1 block max-w-full truncate text-left text-xs text-muted-foreground hover:text-foreground hover:underline"
                    onClick={() => d.can_edit && setNoteOpen(true)} disabled={!d.can_edit}>
                    {c.note ? <>Nội dung riêng: <span className="text-foreground">{c.note}</span></> : "+ Nội dung riêng của camp (giá khuyến mãi, quà tặng…)"}
                </button>
            ) : null}
            {err && <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{err}</p>}
            {ask && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-muted/60 px-3 py-1.5 text-xs">
                    <span>Nhớ <b>&ldquo;{c.text}&rdquo;</b> là tên gọi của <b>{name(ask)}</b> để camp sau cùng tên máy tự nhận?</span>
                    <button type="button" className={btnPrimary} disabled={busy} onClick={async () => { if (await put(ask, c.note, true)) setAsk(null); }}>Nhớ</button>
                    <button type="button" className={btnCls} onClick={() => setAsk(null)}>Không</button>
                </div>
            )}
        </div>
    );
}
