"use client";

// Cài đặt theo page → Cài đặt: phần RIÊNG của page (lib/ai-chatbot/page-settings.ts) — chế độ thử / gửi thật, mô tả shop, giọng,
// giờ AI làm việc, câu báo khách khi chuyển Sale, tag, chủ đề không trả lời, luật gửi ảnh. Mục không đánh dấu "đặt riêng" =
// theo cài đặt chung (trang hiện giá trị chung đang dùng).
import { useEffect, useState, type ReactNode } from "react";
import { Save } from "lucide-react";
import { cn } from "@/lib/utils";
import SearchableSelect from "@/components/ui/searchable-select";
import { ActionButton, Card, ErrorBox, Loading, api, inputCls } from "../shared";
import { PageOrdersSection, fromProductForms, toProductForms, type OrderProductForm, type OrdersGeneral, type PosProduct } from "./page-orders-section";

type Voice = { address: string; language: string; greeting: string; closing: string; emoji: boolean };
type Hours = { enabled: boolean; start: string; end: string; days: number[] };
type Images = { enabled: boolean; max_per_turn: number; feedback: "never" | "when_doubt" | "always" };
type General = {
    mode: "shadow" | "live"; live_test_conversations: string[]; persona: string; voice: Voice; active_hours: Hours;
    handoff_enabled: boolean; handoff_message: string; handoff_messages: Record<string, string>; handoff_messages_order?: Record<string, string>;
    tag_answered: string; tag_needs_help: string; forbidden_topics: string[]; images: Images;
    orders: OrdersGeneral; order_markets?: string[]; postal_markets?: string[]; telegram_on?: boolean;
};
type Form = {
    mode: "" | "shadow" | "live"; liveOwn: boolean; live: string; persona: string;
    voiceOwn: boolean; voice: Voice; hoursOwn: boolean; hours: Hours; handoffOwn: boolean; handoffOn: boolean; handoff: string;
    tagAnswered: string; tagHelp: string; topicsOwn: boolean; topics: string; imagesOwn: boolean; images: Images;
    ordersOn: boolean; shipFee: string; products: OrderProductForm[];
};

const LANGS: [string, string][] = [
    ["", "Theo câu khách hỏi"], ["vi", "Tiếng Việt"], ["en", "English"], ["zh-TW", "中文 (phồn thể)"], ["ja", "日本語"], ["ar", "العربية"],
    ["th", "ไทย"], ["id", "Bahasa Indonesia"], ["ms", "Bahasa Melayu"], ["tl", "Tagalog"], ["ko", "한국어"],
];
const DAYS: [number, string][] = [[1, "T2"], [2, "T3"], [3, "T4"], [4, "T5"], [5, "T6"], [6, "T7"], [0, "CN"]];
const FEEDBACK: Record<Images["feedback"], string> = {
    never: "Không gửi ảnh phản hồi", when_doubt: "Chỉ khi khách nghi ngờ / hỏi review", always: "Gửi khi liên quan",
};

function toForm(s: Record<string, any>, g: General): Form {
    return {
        mode: s.mode === "shadow" || s.mode === "live" ? s.mode : "",
        liveOwn: Array.isArray(s.live_test_conversations), live: (s.live_test_conversations || g.live_test_conversations || []).join("\n"),
        persona: typeof s.persona === "string" ? s.persona : "",
        voiceOwn: !!s.voice, voice: { ...g.voice, ...(s.voice || {}) },
        hoursOwn: !!s.active_hours, hours: { ...g.active_hours, ...(s.active_hours || {}) },
        handoffOwn: typeof s.handoff_message === "string" || typeof s.handoff_enabled === "boolean",
        handoffOn: typeof s.handoff_enabled === "boolean" ? s.handoff_enabled : g.handoff_enabled,
        handoff: typeof s.handoff_message === "string" ? s.handoff_message : g.handoff_message,
        tagAnswered: s.tag_answered || "", tagHelp: s.tag_needs_help || "",
        topicsOwn: Array.isArray(s.forbidden_topics), topics: (s.forbidden_topics || g.forbidden_topics || []).join("\n"),
        imagesOwn: !!s.images, images: { ...g.images, ...(s.images || {}) },
        ordersOn: typeof s.orders?.enabled === "boolean" ? s.orders.enabled : g.orders.enabled,
        shipFee: s.orders?.shipping_fee !== undefined ? String(s.orders.shipping_fee) : "",
        products: toProductForms(s.orders?.products),
    };
}

function toSettings(f: Form): Record<string, unknown> {
    const lines = (t: string) => t.split("\n").map((x) => x.trim()).filter(Boolean);
    const out: Record<string, unknown> = {};
    if (f.mode) out.mode = f.mode;
    if (f.liveOwn) out.live_test_conversations = lines(f.live);
    if (f.persona.trim()) out.persona = f.persona.trim();
    if (f.voiceOwn) out.voice = f.voice;
    if (f.hoursOwn) out.active_hours = f.hours;
    if (f.handoffOwn) { out.handoff_enabled = f.handoffOn; out.handoff_message = f.handoff.trim(); }
    if (f.tagAnswered.trim()) out.tag_answered = f.tagAnswered.trim();
    if (f.tagHelp.trim()) out.tag_needs_help = f.tagHelp.trim();
    if (f.topicsOwn) out.forbidden_topics = lines(f.topics);
    if (f.imagesOwn) out.images = f.images;
    out.orders = { enabled: f.ordersOn, ...(f.shipFee.trim() !== "" ? { shipping_fee: Number(f.shipFee) } : {}), products: fromProductForms(f.products) };
    return out;
}

function Section({ title, own, onOwn, general, children }: { title: string; own?: boolean; onOwn?: (v: boolean) => void; general?: ReactNode; children: ReactNode }) {
    return (
        <div className="rounded-lg border border-border/70 p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2">
                <h4 className="text-sm font-semibold">{title}</h4>
                {onOwn && <label className="ml-auto flex items-center gap-1.5 text-xs"><input type="checkbox" checked={!!own} onChange={(e) => onOwn(e.target.checked)} /> Đặt riêng cho page</label>}
            </div>
            {onOwn && !own ? <p className="text-xs text-muted-foreground">Theo cài đặt chung{general ? <>: {general}</> : ""}</p> : children}
        </div>
    );
}

export function PageSettingsForm({ pageId, market, canEdit, flash }: {
    pageId: string; market: string | null; canEdit: boolean; flash: { ok: (t: string) => void; err: (e: unknown) => void };
}) {
    const [general, setGeneral] = useState<General | null>(null);
    const [f, setF] = useState<Form | null>(null);
    const [err, setErr] = useState("");
    const [saving, setSaving] = useState(false);
    // Sản phẩm POS page này dùng được (theo nước của page) — để chọn sản phẩm page bán khi bật AI lên đơn.
    const [posProducts, setPosProducts] = useState<PosProduct[]>([]);
    useEffect(() => {
        let cancelled = false;
        api<{ rows: PosProduct[] }>(`/api/talpha/ai-chatbot/knowledge?${new URLSearchParams({ inherit_page: pageId, kind: "product", source: "pos_sync", size: "100" })}`)
            .then((r) => { if (!cancelled) setPosProducts(r.rows || []); })
            .catch(() => { if (!cancelled) setPosProducts([]); });
        return () => { cancelled = true; };
    }, [pageId]);
    useEffect(() => {
        let cancelled = false;
        api<{ settings: Record<string, any>; general: General }>(`/api/talpha/ai-chatbot/pages?settings=${encodeURIComponent(pageId)}`)
            .then((r) => { if (!cancelled) { setGeneral(r.general); setF(toForm(r.settings, r.general)); setErr(""); } })
            .catch((e) => { if (!cancelled) setErr(e instanceof Error ? e.message : String(e)); });
        return () => { cancelled = true; };
    }, [pageId]);
    if (err && !f) return <ErrorBox>{err}</ErrorBox>;
    if (!f || !general) return <Loading />;
    const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x!, [k]: v }));
    const save = async () => {
        setSaving(true); setErr("");
        try {
            await api("/api/talpha/ai-chatbot/pages", { json: { action: "save_settings", page_id: pageId, settings: toSettings(f) } });
            flash.ok("Đã lưu cài đặt của page");
        } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
        finally { setSaving(false); }
    };
    const ro = !canEdit;
    return (
        <Card title="Cài đặt riêng của page" actions={canEdit ? <ActionButton primary onClick={save} disabled={saving}><Save className="h-4 w-4" /> {saving ? "Đang lưu…" : "Lưu"}</ActionButton> : null}>
            <fieldset disabled={ro} className="space-y-3">
                <Section title="Chế độ">
                    <SearchableSelect ariaLabel="Chế độ của page" placeholder="Chọn chế độ" value={f.mode} onChange={(v) => set("mode", v as Form["mode"])} className="max-w-sm"
                        options={[{ value: "", label: `Theo cài đặt chung (${general.mode === "live" ? "gửi thật" : "thử — không gửi"})` },
                            { value: "shadow", label: "Thử — AI soạn nhưng KHÔNG gửi" }, { value: "live", label: "Gửi thật cho khách" }]} />
                    {(f.mode || general.mode) === "live" && (
                        <div className="mt-2">
                            <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={f.liveOwn} onChange={(e) => set("liveOwn", e.target.checked)} /> Chỉ gửi thật cho vài hội thoại thử (mỗi dòng một mã hội thoại — lấy ở Nhật ký AI)</label>
                            {f.liveOwn && <textarea className={cn(inputCls, "mt-1 min-h-[70px] font-mono text-xs")} value={f.live} onChange={(e) => set("live", e.target.value)} placeholder="Để trống = gửi thật cho mọi hội thoại của page" />}
                        </div>
                    )}
                </Section>

                <Section title="Mô tả shop cho AI (tuỳ chọn)">
                    <textarea className={cn(inputCls, "min-h-[70px]")} value={f.persona} maxLength={3000} onChange={(e) => set("persona", e.target.value)}
                        placeholder={general.persona || "VD: Shop bán trang sức vàng 18K cho khách Đài Loan, tư vấn nhẹ nhàng, không ép mua. Để trống = theo cài đặt chung."} />
                </Section>

                <Section title="Giọng của page" own={f.voiceOwn} onOwn={(v) => set("voiceOwn", v)}
                    general={`${general.voice.address || "AI tự chọn xưng hô"} · ${LANGS.find(([k]) => k === general.voice.language)?.[1] || "theo câu khách"}`}>
                    <div className="grid gap-2 md:grid-cols-2">
                        <label className="text-sm">Xưng hô<input className={inputCls} value={f.voice.address} maxLength={60} onChange={(e) => set("voice", { ...f.voice, address: e.target.value })} placeholder="em – anh/chị · shop – bạn · 我 – 您" /></label>
                        <div className="text-sm">Ngôn ngữ chính
                            <SearchableSelect ariaLabel="Ngôn ngữ chính" placeholder="Theo câu khách hỏi" value={f.voice.language} onChange={(v) => set("voice", { ...f.voice, language: v })}
                                options={LANGS.map(([k, v]) => ({ value: k, label: v, hint: k || undefined }))} />
                            <span className="text-[11px] text-muted-foreground">Câu rất ngắn / không rõ ngôn ngữ thì AI trả lời bằng ngôn ngữ này</span></div>
                        <label className="text-sm md:col-span-2">Lời chào (lần đầu AI trả lời trong hội thoại)<input className={inputCls} value={f.voice.greeting} maxLength={300} onChange={(e) => set("voice", { ...f.voice, greeting: e.target.value })} placeholder="VD: Dạ em chào chị ạ 🌸" /></label>
                        <label className="text-sm md:col-span-2">Câu kết (cuối mỗi câu trả lời)<input className={inputCls} value={f.voice.closing} maxLength={300} onChange={(e) => set("voice", { ...f.voice, closing: e.target.value })} placeholder="VD: Chị cần thêm thông tin gì cứ nhắn em nhé!" /></label>
                        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.voice.emoji} onChange={(e) => set("voice", { ...f.voice, emoji: e.target.checked })} /> Cho dùng emoji (tối đa 2)</label>
                    </div>
                </Section>

                <Section title="Giờ AI làm việc (giờ Việt Nam)" own={f.hoursOwn} onOwn={(v) => set("hoursOwn", v)}
                    general={general.active_hours.enabled ? `${general.active_hours.start}–${general.active_hours.end}` : "cả ngày"}>
                    <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={f.hours.enabled} onChange={(e) => set("hours", { ...f.hours, enabled: e.target.checked })} /> Chỉ trả lời trong khung giờ (ngoài giờ AI im — Sale trực)</label>
                    {f.hours.enabled && (
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                            từ <input type="time" className={cn(inputCls, "w-28")} value={f.hours.start} onChange={(e) => set("hours", { ...f.hours, start: e.target.value })} />
                            đến <input type="time" className={cn(inputCls, "w-28")} value={f.hours.end} onChange={(e) => set("hours", { ...f.hours, end: e.target.value })} />
                            <span className="text-[11px] text-muted-foreground">(giờ bắt đầu sau giờ kết thúc = qua đêm, vd 20:00 → 08:00)</span>
                            <span className="flex flex-wrap gap-1">{DAYS.map(([d, l]) => (
                                <label key={d} className={cn("cursor-pointer rounded-md border px-2 py-0.5 text-xs", f.hours.days.includes(d) ? "border-orange-400 bg-orange-50 dark:bg-orange-500/10" : "border-border")}>
                                    <input type="checkbox" className="sr-only" checked={f.hours.days.includes(d)}
                                        onChange={(e) => set("hours", { ...f.hours, days: e.target.checked ? [...f.hours.days, d] : f.hours.days.filter((x) => x !== d) })} />{l}
                                </label>
                            ))}</span>
                        </div>
                    )}
                </Section>

                <Section title="Câu chờ khi chuyển Sale" own={f.handoffOwn} onOwn={(v) => set("handoffOwn", v)}
                    general={!general.handoff_enabled ? "không gửi" : general.handoff_message ? `“${general.handoff_message}”` : "câu mặc định theo ngôn ngữ khách (xem dưới)"}>
                    <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={f.handoffOn} onChange={(e) => set("handoffOn", e.target.checked)} /> Gửi câu chờ cho khách</label>
                    {f.handoffOn && <textarea className={cn(inputCls, "min-h-[60px]")} value={f.handoff} maxLength={500} onChange={(e) => set("handoff", e.target.value)}
                        placeholder="Câu riêng của page — để trống = câu mặc định theo ngôn ngữ khách. VD: Dạ chị đợi em xíu, em kiểm tra kho rồi báo chị ngay nhé ạ 🌸" />}
                </Section>
                <div className="-mt-1 space-y-1 rounded-lg bg-muted/40 p-3 text-[11px] text-muted-foreground">
                    <p>Khi AI không trả lời được (thiếu dữ liệu, độ tin cậy thấp, khách muốn chốt đơn / khiếu nại, chủ đề cấm, khách gửi ảnh), ở chế độ gửi thật:
                        khách nhận <b>câu chờ</b> → cùng lúc Sale nhận <b>Telegram</b> + hội thoại gắn tag <b>“{f.tagHelp.trim() || general.tag_needs_help}”</b> → AI im ở hội thoại đó để Sale vào trả lời như cùng một người.</p>
                    <p><b>Viết như chính người của shop</b> (“đợi em kiểm tra rồi báo ngay”) — đừng nhắc “nhân viên”, “bộ phận”, “chuyển”, “AI”: khách sẽ biết đang chat với bot. Câu trả lời của AI có những cụm này cũng bị chặn.</p>
                    {Object.keys(general.handoff_messages || {}).length > 0 && (
                        <details><summary className="cursor-pointer">Câu mặc định theo ngôn ngữ khách ({Object.keys(general.handoff_messages).length})</summary>
                            <ul className="mt-1 space-y-0.5">{Object.entries(general.handoff_messages).map(([k, v]) => <li key={k}><b className="uppercase">{k}</b>: {v}</li>)}</ul>
                            {Object.keys(general.handoff_messages_order || {}).length > 0 && <>
                                <div className="mt-2 font-medium">Khi khách chốt đơn (“2 set”, “lấy cái này”):</div>
                                <ul className="mt-1 space-y-0.5">{Object.entries(general.handoff_messages_order || {}).map(([k, v]) => <li key={k}><b className="uppercase">{k}</b>: {v}</li>)}</ul></>}
                        </details>
                    )}
                </div>

                <Section title="Tag trên Pancake (tuỳ chọn)">
                    <div className="grid gap-2 md:grid-cols-2">
                        <label className="text-sm">Tag khi AI đã trả lời<input className={inputCls} value={f.tagAnswered} maxLength={60} onChange={(e) => set("tagAnswered", e.target.value)} placeholder={`Theo chung: ${general.tag_answered}`} /></label>
                        <label className="text-sm">Tag khi cần Sale hỗ trợ<input className={inputCls} value={f.tagHelp} maxLength={60} onChange={(e) => set("tagHelp", e.target.value)} placeholder={`Theo chung: ${general.tag_needs_help}`} /></label>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">Tag phải tạo sẵn trên Pancake (API không tạo tag). Chưa có thì AI bỏ qua bước gắn tag.</p>
                </Section>

                <Section title="Chủ đề AI không được trả lời" own={f.topicsOwn} onOwn={(v) => set("topicsOwn", v)}
                    general={general.forbidden_topics.length ? general.forbidden_topics.join(", ") : "không có"}>
                    <textarea className={cn(inputCls, "min-h-[80px]")} value={f.topics} onChange={(e) => set("topics", e.target.value)}
                        placeholder={"Mỗi dòng một cụm, vd:\ngiá sỉ\nđại lý\nchữa khỏi\ncó hàng fake không"} />
                    <p className="mt-1 text-[11px] text-muted-foreground">Khách hỏi chạm cụm này (so không dấu, không hoa thường) → AI không trả lời, chuyển Sale. Viết cả cụm theo ngôn ngữ khách (tiếng Trung, Nhật… so đúng chữ).</p>
                </Section>

                <Section title="AI tự lên đơn">
                    <PageOrdersSection on={f.ordersOn} shipFee={f.shipFee} products={f.products} posProducts={posProducts} general={general.orders}
                        market={market} orderMarkets={general.order_markets || []} postalMarkets={general.postal_markets || []} telegramOn={general.telegram_on !== false} onChange={(patch) => setF((x) => ({ ...x!, ...patch }))} />
                </Section>

                <Section title="Gửi ảnh" own={f.imagesOwn} onOwn={(v) => set("imagesOwn", v)}
                    general={general.images.enabled ? `tối đa ${general.images.max_per_turn} ảnh · ${FEEDBACK[general.images.feedback]}` : "không gửi ảnh"}>
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                        <label className="flex items-center gap-2"><input type="checkbox" checked={f.images.enabled} onChange={(e) => set("images", { ...f.images, enabled: e.target.checked })} /> AI được gửi ảnh</label>
                        <label className="flex items-center gap-1">tối đa <input type="number" min={1} max={10} className={cn(inputCls, "w-16")} value={f.images.max_per_turn}
                            onChange={(e) => set("images", { ...f.images, max_per_turn: Number(e.target.value) })} /> ảnh / lượt</label>
                        <SearchableSelect ariaLabel="Khi nào gửi ảnh phản hồi" placeholder="Ảnh phản hồi" value={f.images.feedback} className="w-72"
                            onChange={(v) => set("images", { ...f.images, feedback: v as Images["feedback"] })}
                            options={Object.entries(FEEDBACK).map(([k, v]) => ({ value: k, label: `Ảnh phản hồi: ${v}` }))} />
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">Ảnh sản phẩm chỉ gửi khi câu trả lời nói về đúng sản phẩm đó (ảnh gắn mục kiến thức — tab Ảnh). Ảnh gửi thành một tin riêng sau câu chữ.</p>
                </Section>
            </fieldset>
            {err && <div className="mt-3"><ErrorBox>{err}</ErrorBox></div>}
        </Card>
    );
}
