"use client";

// 🧠 AI Chatbot → Chăm khách (22/12/2026 — Tuân: "lập thêm danh sách tỷ lệ chốt đơn cao để chăm lại, ví dụ buổi tối sẽ chúc ngủ ngon,
// buổi sáng sẽ chúc vui vẻ kèm chào hàng để lấy thiện cảm với khách, biết đâu họ lại trả lời lại"). AI chấm mọi hội thoại đã yên của page
// đã chọn; khách đủ điểm nhận 3 tin (tối · sáng · sáng hôm sau nữa) — lib/ai-chatbot/nurture-run.ts. Nguồn: /api/talpha/ai-chatbot/nurture.
import { useMemo, useState } from "react";
import { ExternalLink, Pause, Play, RefreshCw, Send, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { ActionButton, api, btnCls, Card, Empty, ErrorBox, fmtTime, inputCls, Loading, Pill, useApi, useFlash } from "./shared";

type Step = { step: number; kind: string; label: string; at: string; status: "sent" | "shadow" | "failed" | "skipped"; text?: string; detail?: string };
type Row = {
    page_id: string; conversation_id: string; market: string | null; page_name: string | null; customer_name: string | null;
    score: number | null; stage: string | null; stage_label: string | null; reason: string | null; missing: string | null; product: string | null;
    from_ad: boolean; worth: boolean; last_customer_at: string | null; status: string; stop_reason: string | null; manual_stop: boolean;
    steps: Step[]; next: { step: number; label: string; at: string } | null; scored_at: string | null;
};
type PageInfo = { page_id: string; name: string; market: string | null; ai_enabled: boolean; nurture_enabled: boolean; nurture_mode: "shadow" | "live"; page_live: boolean };
type Resp = {
    rows: Row[]; pages: PageInfo[]; can_manage: boolean; pancake_url_template: string | null;
    settings: { min_score: number; night_at: string; morning_at: string; quiet_minutes: number; max_per_week: number; min_customer_turns: number; chase_minutes?: number[]; chase_after_customer_minutes?: number[]; chase_min_score?: number; ai_enabled: boolean };
};

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").toLowerCase();
const STEP_TONE: Record<Step["status"], "green" | "blue" | "red" | "slate"> = { sent: "green", shadow: "blue", failed: "red", skipped: "slate" };
const STEP_LABEL: Record<Step["status"], string> = { sent: "Đã gửi", shadow: "Soạn thử", failed: "Gửi lỗi", skipped: "Bỏ qua" };
const scoreTone = (n: number | null) => (n === null ? "text-muted-foreground" : n >= 80 ? "text-emerald-600 dark:text-emerald-400" : n >= 60 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground");

export default function AiNurtureTab() {
    const { data, error, loading, reload } = useApi<Resp>("/api/talpha/ai-chatbot/nurture");
    const [q, setQ] = useState("");
    const [all, setAll] = useState(false);
    const flash = useFlash();
    // "Gửi ngay": khách đang soạn + chữ sẽ gửi (Sale sửa được).
    const [draft, setDraft] = useState<{ key: string; text: string; note: string | null; busy: boolean } | null>(null);

    const rows = useMemo(() => {
        const list = (data?.rows || []).filter((r) => all || r.worth);
        const k = fold(q.trim());
        return k ? list.filter((r) => fold([r.customer_name, r.page_name, r.product, r.reason].filter(Boolean).join(" ")).includes(k)) : list;
    }, [data, q, all]);

    if (error) return <ErrorBox>{error}</ErrorBox>;
    if (!data) return <Loading />;
    const st = data.settings;

    const chatUrl = (r: Row) => data.pancake_url_template
        ? data.pancake_url_template.replace("{page_id}", encodeURIComponent(r.page_id)).replace("{conversation_id}", encodeURIComponent(r.conversation_id))
        : null;
    const setPage = async (p: PageInfo, enabled: boolean, mode: "shadow" | "live") => {
        if (enabled && mode === "live" && !window.confirm(`Bật GỬI THẬT tin chăm khách ở page ${p.name}? Khách đủ điểm sẽ nhận tin chúc tối / sáng do AI soạn.`)) return;
        try {
            await api("/api/talpha/ai-chatbot/nurture", { json: { action: "page", page_id: p.page_id, enabled, mode } });
            flash.ok(`${p.name}: ${enabled ? (mode === "live" ? "gửi thật" : "chạy thử (chỉ soạn)") : "tắt chăm khách"}`);
            await reload();
        } catch (e) { flash.err(e); }
    };
    const toggle = async (r: Row) => {
        try {
            await api("/api/talpha/ai-chatbot/nurture", { json: { action: r.manual_stop ? "resume" : "stop", page_id: r.page_id, conversation_id: r.conversation_id } });
            flash.ok(r.manual_stop ? "Đã cho chăm lại" : "Đã dừng chăm khách này");
            await reload();
        } catch (e) { flash.err(e); }
    };
    const remove = async (r: Row) => {
        if (!window.confirm(`Xoá hẳn ${r.customer_name || "khách này"} khỏi danh sách chăm? Không khôi phục được — khách nhắn lại thì bot xét lại từ đầu.`)) return;
        try {
            await api("/api/talpha/ai-chatbot/nurture", { json: { action: "delete", page_id: r.page_id, conversation_id: r.conversation_id } });
            flash.ok("Đã xoá khỏi danh sách");
            await reload();
        } catch (e) { flash.err(e); }
    };
    const keyOf = (r: Row) => `${r.page_id}/${r.conversation_id}`;
    const compose = async (r: Row) => {
        const key = keyOf(r);
        setDraft((d) => ({ key, text: d?.key === key ? d.text : "", note: null, busy: true }));
        // Trong lúc chờ, Sale có thể đã đóng / mở khách khác → chỉ ghi vào đúng ô đang mở.
        const put = (v: { text?: string; note: string | null }) => setDraft((d) => (d?.key === key ? { ...d, ...v, busy: false } : d));
        try {
            const x = await api<{ text: string; note: string | null }>("/api/talpha/ai-chatbot/nurture", { json: { action: "draft", page_id: r.page_id, conversation_id: r.conversation_id } });
            put({ text: x.text, note: x.note });
        } catch (e) { put({ note: e instanceof Error ? e.message : String(e) }); }
    };
    const sendNow = async (r: Row) => {
        if (!draft?.text.trim()) return;
        const key = keyOf(r);
        setDraft({ ...draft, busy: true });
        try {
            await api("/api/talpha/ai-chatbot/nurture", { json: { action: "send", page_id: r.page_id, conversation_id: r.conversation_id, text: draft.text } });
            setDraft((d) => (d?.key === key ? null : d));
            flash.ok(`Đã gửi cho ${r.customer_name || "khách"}`);
            await reload();
        } catch (e) { setDraft((d) => (d?.key === key ? { ...d, note: e instanceof Error ? e.message : String(e), busy: false } : d)); }
    };
    const scan = async () => {
        try {
            const r = await api<{ result: { pages: number; scored: number; sent: number; shadow: number; errors: string[] } }>("/api/talpha/ai-chatbot/nurture", { json: { action: "scan" } });
            const x = r.result;
            flash.ok(`Quét ${x.pages} page · chấm ${x.scored} hội thoại · gửi ${x.sent} · soạn thử ${x.shadow}${x.errors.length ? ` · ${x.errors.length} lỗi (xem log)` : ""}`);
            await reload();
        } catch (e) { flash.err(e); }
    };
    const worth = data.rows.filter((r) => r.worth).length;
    const sentToday = data.rows.reduce((n, r) => n + r.steps.filter((s) => s.status === "sent" && Date.now() - Date.parse(s.at) < 86_400_000).length, 0);

    return (
        <div className="space-y-4">
            {flash.node}
            <Card title="Chăm khách theo page" actions={data.can_manage ? <ActionButton onClick={scan} title="Chấm + gửi ngay một vòng, không chờ lịch quét">Quét ngay</ActionButton> : undefined}>
                <p className="mb-3 text-xs text-muted-foreground">
                    Hội thoại yên {Math.min(st.quiet_minutes, ...(st.chase_minutes || []))} phút, tin cuối là của page, khách đã nhắn từ {st.min_customer_turns} lượt (hỏi một lần rồi im thì bỏ qua, không liệt kê) → AI chấm khả năng chốt đơn (0–100). Khách từ {st.min_score} điểm, đang quan tâm hoặc đang
                    chốt dở nhận 3 tin theo <b>giờ của khách</b>: {st.night_at} chào buổi tối (tầm ăn tối xong) · {st.morning_at} chúc buổi sáng + chào hàng · sáng hôm sau nữa nhắc lần cuối.
                    {!!st.chase_minutes?.length && <> Page đang chờ khách gửi thông tin đặt hàng (tên, SĐT, địa chỉ, xác nhận…) thì nhắn thêm <b>tin nhắc chờ thông tin</b> sau {st.chase_minutes.map((m) => (m % 60 ? `${m} phút` : `${m / 60} giờ`)).join(" · ")} kể từ tin cuối của page{st.chase_after_customer_minutes?.length ? <>, và {st.chase_after_customer_minutes.map((m) => `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60} phút` : ""}`).join(" · ")} kể từ tin cuối của khách (quá 24 giờ chỉ tới khách từ quảng cáo)</> : null}; mỗi tin nhắc một ý khác, không làm lùi tin chào tối / sáng (từ {st.chase_min_score ?? st.min_score} điểm — dưới {st.min_score} điểm thì chỉ có tin nhắc).</>}
                    Facebook chỉ cho nhắn trong 24 giờ sau tin cuối của khách — quá 24 giờ chỉ thử với khách đến từ quảng cáo, bị từ chối thì dừng. Khách trả lời, đã lên đơn,
                    Sale tạm dừng AI → không gửi; tối đa {st.max_per_week} tin chăm / khách / 7 ngày.
                </p>
                {!st.ai_enabled && <p className="mb-2 text-xs text-amber-600">Công tắc tổng AI Chatbot đang tắt — chưa quét.</p>}
                {!data.pages.length ? <Empty>Chưa chọn page nào ở Cài đặt theo page.</Empty> : (
                    <div className="divide-y divide-border/60">
                        {data.pages.map((p) => {
                            const cur = !p.nurture_enabled ? "off" : p.nurture_mode;
                            return (
                                <div key={p.page_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                                    <div>
                                        <span className="font-medium">{p.name}</span>
                                        {p.market && <span className="ml-2 text-xs text-muted-foreground">{p.market}</span>}
                                        {!p.ai_enabled && <span className="ml-2"><Pill tone="amber">AI page đang tắt</Pill></span>}
                                        {cur === "live" && !p.page_live && <span className="ml-2"><Pill tone="amber">Page chưa gửi thật — tin chỉ soạn</Pill></span>}
                                    </div>
                                    <div className="inline-flex overflow-hidden rounded-lg border border-border text-xs">
                                        {([["off", "Tắt"], ["shadow", "Thử (chỉ soạn)"], ["live", "Gửi thật"]] as const).map(([k, label]) => (
                                            <button key={k} type="button" disabled={!data.can_manage}
                                                className={cn("px-3 py-1.5", cur === k ? (k === "live" ? "bg-emerald-600 text-white" : k === "shadow" ? "bg-sky-600 text-white" : "bg-muted font-medium") : "hover:bg-muted", !data.can_manage && "cursor-not-allowed opacity-70")}
                                                onClick={() => cur !== k && setPage(p, k !== "off", k === "off" ? p.nurture_mode : k)}>
                                                {label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </Card>

            <Card
                title={<span>Khách tỷ lệ chốt cao <span className="text-muted-foreground">· {worth} khách đủ điểm · {sentToday} tin đã gửi 24 giờ qua</span></span>}
                actions={
                    <div className="flex items-center gap-2">
                        <label className="flex items-center gap-1 text-xs text-muted-foreground whitespace-nowrap">
                            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Cả khách chưa đủ điểm
                        </label>
                        <input className={`${inputCls} w-48`} placeholder="Tìm khách, page, món…" value={q} onChange={(e) => setQ(e.target.value)} />
                        <button type="button" className={btnCls} onClick={() => reload()} disabled={loading} title="Tải lại">
                            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                        </button>
                    </div>
                }
            >
                {!rows.length ? <Empty>{q ? "Không có khách khớp ô tìm." : all ? "Chưa chấm hội thoại nào — bật chăm khách ở page trên." : "Chưa có khách đủ điểm."}</Empty> : (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[1000px] text-sm">
                            <thead>
                                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                                    <th className="py-2 pr-3">Điểm</th>
                                    <th className="py-2 pr-3">Khách</th>
                                    <th className="py-2 pr-3">Vì sao · còn thiếu</th>
                                    <th className="py-2 pr-3">Tin chăm</th>
                                    <th className="py-2 pr-3">Page</th>
                                    <th className="py-2" />
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((r) => {
                                    const chat = chatUrl(r);
                                    return (
                                        <tr key={`${r.page_id}/${r.conversation_id}`} className="border-b border-border/60 align-top">
                                            <td className="py-2 pr-3 whitespace-nowrap">
                                                <div className={cn("text-xl font-semibold tabular-nums", scoreTone(r.score))}>{r.score ?? "—"}</div>
                                                {r.stage_label && <Pill tone={r.stage === "ordering" ? "green" : r.stage === "interested" ? "blue" : "slate"}>{r.stage_label}</Pill>}
                                            </td>
                                            <td className="py-2 pr-3">
                                                <div className="font-medium">{r.customer_name || "—"}</div>
                                                {chat && (
                                                    <a className="inline-flex items-center gap-1 text-xs text-orange-600 hover:underline" href={chat} target="_blank" rel="noreferrer">
                                                        Mở hội thoại <ExternalLink className="h-3 w-3" />
                                                    </a>
                                                )}
                                                <div className="text-xs text-muted-foreground">Khách nhắn lần cuối {fmtTime(r.last_customer_at)}</div>
                                                {r.from_ad && <Pill tone="blue">Đến từ quảng cáo</Pill>}
                                            </td>
                                            <td className="py-2 pr-3 max-w-[300px] text-xs">
                                                {r.reason && <div>{r.reason}</div>}
                                                {r.missing && <div className="mt-1"><span className="text-muted-foreground">Còn thiếu: </span>{r.missing}</div>}
                                                {r.product && <div className="mt-1 text-muted-foreground">Món: {r.product}</div>}
                                            </td>
                                            <td className="py-2 pr-3 max-w-[380px] text-xs">
                                                <div className="space-y-1.5">
                                                    {draft?.key === keyOf(r) && (
                                                        <div className="space-y-1 rounded border border-border p-2">
                                                            <textarea className={`${inputCls} h-24 w-full`} maxLength={1000} value={draft.text} disabled={draft.busy}
                                                                placeholder={draft.busy ? "Đang soạn…" : "Gõ tin gửi khách"} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
                                                            {draft.note && <div className="text-amber-600">{draft.note}</div>}
                                                            <div className="flex flex-wrap gap-1">
                                                                <ActionButton primary disabled={draft.busy || !draft.text.trim()} onClick={() => sendNow(r)}>Gửi cho khách</ActionButton>
                                                                <ActionButton disabled={draft.busy} onClick={() => compose(r)}>Soạn câu khác</ActionButton>
                                                                <button type="button" className={btnCls} onClick={() => setDraft(null)}>Đóng</button>
                                                            </div>
                                                        </div>
                                                    )}
                                                    {r.steps.map((s, i) => (
                                                        <div key={i}>
                                                            <div className="flex flex-wrap items-center gap-1">
                                                                <span className="font-medium">{s.label}</span>
                                                                <Pill tone={STEP_TONE[s.status]}>{STEP_LABEL[s.status]}</Pill>
                                                                <span className="text-muted-foreground">{fmtTime(s.at)}</span>
                                                            </div>
                                                            {s.text && <div className="mt-0.5 whitespace-pre-wrap rounded bg-muted/50 px-2 py-1">{s.text}</div>}
                                                            {s.detail && <div className="text-muted-foreground">{s.detail}</div>}
                                                        </div>
                                                    ))}
                                                    {r.next && <div className="text-muted-foreground">Tin kế: <b>{r.next.label}</b> lúc {fmtTime(r.next.at)} (giờ VN)</div>}
                                                    {r.status === "stopped" && <Pill tone="amber">{r.stop_reason || "Đã dừng"}</Pill>}
                                                    {r.status === "done" && !r.next && <span className="text-muted-foreground">Xong lượt chăm — chờ khách trả lời</span>}
                                                    {!r.steps.length && !r.next && r.status === "watching" && <span className="text-muted-foreground">Không chăm (chưa đủ điểm / không đúng giai đoạn)</span>}
                                                </div>
                                            </td>
                                            <td className="py-2 pr-3">
                                                <div>{r.page_name || r.page_id}</div>
                                                {r.market && <div className="text-xs text-muted-foreground">{r.market}</div>}
                                            </td>
                                            <td className="py-2 text-right">
                                                {r.stage !== "ordered" && (
                                                    <button type="button" className={cn(btnCls, "mr-1")} disabled={draft?.busy} onClick={() => compose(r)} title="Soạn một tin gửi ngay bây giờ — xem, sửa rồi mới gửi">
                                                        <Send className="h-3.5 w-3.5" /> Gửi ngay
                                                    </button>
                                                )}
                                                <button type="button" className={btnCls} onClick={() => toggle(r)} title={r.manual_stop ? "Cho chăm lại" : "Dừng chăm khách này"}>
                                                    {r.manual_stop ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                                                </button>
                                                <button type="button" className={cn(btnCls, "ml-1 text-red-600")} onClick={() => remove(r)} title="Xoá hẳn khỏi danh sách">
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>
        </div>
    );
}
