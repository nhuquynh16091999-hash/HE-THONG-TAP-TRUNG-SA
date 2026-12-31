"use client";

// 🧠 AI Chatbot → Cài đặt AI (25/11/2026, CHỈ giám đốc): công tắc tổng, chế độ shadow / live, provider + model, ngưỡng,
// trần chi phí, thời gian xử lý, tag, Telegram, webhook, page bật AI + token page, sổ luật POS, worker.
// Lưu = PUT /api/talpha/ai-chatbot/settings (sai → báo từng lỗi, không lưu gì).
// Khoá AI + Bot Token Telegram (28/11/2026): nhập ở Quản trị → Khoá kết nối → AI Chatbot — trang này chỉ hiện CÓ / CHƯA.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, KeyRound, Play, Power, RefreshCw, Save, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import SearchableSelect from "@/components/ui/searchable-select";
import { ActionButton, Card, ErrorBox, Loading, Notice, Pill, api, btnCls, fmtTime, inputCls, useApi, useFlash } from "./shared";

type Settings = Record<string, any>;
type Data = {
    settings: Settings; override: { settings: Settings; updated_at: string | null; updated_by: string | null }; base: Settings;
    pages: { page_id: string; name: string; market: string | null; enabled: boolean; status_label: string }[];
    checklist: { key: string; ok: boolean; label: string }[];
    providers: { id: string; label: string }[];
    keys: Record<string, boolean>;
    account_tokens: number; webhook_url: string | null; worker: any; queue: Record<string, number>;
    postal?: { country: string; rows: number; loaded_at: string | null; checked_at: string | null; error: string | null; loading: boolean }[];
};

const NUM_FIELDS: [string, string, string?][] = [
    ["confidence_threshold", "Ngưỡng tin cậy (0–1)", "dưới ngưỡng → chuyển Sale"],
    ["min_retrieval_score", "Điểm khớp kiến thức tối thiểu (0–1)", "câu hỏi khớp thấp hơn = không có dữ liệu"],
    ["temperature", "Temperature", "thấp = ổn định, ít sáng tạo"],
    ["max_tokens", "Max tokens (trả lời)"], ["classifier_max_tokens", "Max tokens (phân loại)"], ["top_k", "Số mục kiến thức tối đa / câu"],
    ["daily_cost_limit_usd", "Trần chi phí / ngày (USD)", "chạm trần → AI dừng, chuyển Sale"], ["monthly_cost_limit_usd", "Trần chi phí / tháng (USD)"],
    ["provider_rpm", "Lượt gọi AI / phút"], ["timeout_seconds", "Timeout gọi AI (giây)"], ["max_retries", "Số lần thử lại khi lỗi"],
];
const FLOW_FIELDS: [string, string, string?][] = [
    ["debounce_seconds", "Chờ khách gõ xong (giây)"], ["pos_grace_seconds", "Chờ luật POS chạy (giây)", "POS trả lời trong lúc chờ → AI im"],
    ["sale_quiet_minutes", "Sale vừa nhắn trong (phút) → AI chờ Sale"], ["sale_reply_wait_minutes", "Chờ Sale trả lời (phút)", "Sale vừa nhắn mà quá chừng này phút chưa trả lời tin khách → AI trả lời"],
    ["max_turn_age_minutes", "Bỏ tin cũ hơn (phút)"],
    ["escalation_pause_minutes", "Sau khi chuyển Sale, dừng AI (phút)"], ["max_replies_per_conversation_hour", "AI trả lời tối đa / hội thoại / giờ"], ["max_replies_per_conversation_day", "AI trả lời tối đa / hội thoại / ngày"],
    ["min_seconds_between_sends_page", "Giãn cách gửi cùng page (giây)", "Facebook chặn #2022 nếu gửi dồn"],
    ["poll_interval_seconds", "Quét tin mới mỗi (giây)"], ["max_attempts", "Số lần thử một hội thoại"],
    ["context_messages", "Số tin ngữ cảnh"], ["context_chars", "Ngân sách ký tự ngữ cảnh"], ["max_answer_chars", "Độ dài trả lời tối đa (ký tự)"],
    ["price_max_age_hours", "Giá / tồn kho cũ hơn (giờ) → không báo giá"], ["kb_sync_hours", "Đồng bộ sản phẩm POS mỗi (giờ, 0 = tắt)"],
    ["other_bot_quiet_hours", "Né page / hội thoại có bot khác trong (giờ)"], ["page_error_backoff_minutes", "Page lỗi: nghỉ rồi thử lại sau (phút)"],
    // Học kiến thức từ tin mẫu Pancake (28/11/2026, lib/ai-chatbot/kb-chat.ts) — nút ở tab Kiến thức.
    ["chat_kb_hours", "Học từ tin nhắn Pancake mỗi (giờ, 0 = chỉ bấm tay)", "mẫu không đổi thì không gọi AI"],
    ["chat_kb_days", "Học từ tin page gửi trong (ngày)", "mẫu cũ hay mang giá cũ"],
    ["chat_kb_min_conversations", "Tin mẫu = page gửi y hệt ở ≥ (hội thoại)"],
];

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
    return <label className="block text-sm"><span className="text-foreground">{label}</span>{children}{hint && <span className="mt-0.5 block text-[11px] text-muted-foreground">{hint}</span>}</label>;
}

export default function AiSettingsTab() {
    const { data, error, reload } = useApi<Data>("/api/talpha/ai-chatbot/settings");
    const [d, setD] = useState<Settings | null>(null);
    const [revealedUrl, setRevealedUrl] = useState<string | null>(null);
    const flash = useFlash();
    useEffect(() => { if (data) setD(structuredClone(data.settings)); }, [data]);
    const dirty = useMemo(() => !!data && !!d && JSON.stringify(d) !== JSON.stringify(data.settings), [d, data]);
    if (error) return <ErrorBox>{error}</ErrorBox>;
    if (!data || !d) return <Loading />;
    const set = (k: string, v: unknown) => setD((x) => ({ ...x!, [k]: v }));
    const setNested = (k: string, sub: string, v: unknown) => setD((x) => ({ ...x!, [k]: { ...(x![k] || {}), [sub]: v } }));
    const save = async () => {
        // Chỉ gửi khoá ĐÃ ĐỔI — khoá không đụng tới tiếp tục theo giá trị gốc ở talpha_rules.json.
        const patch = Object.fromEntries(Object.entries(d).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(data.settings[k])));
        try {
            await api("/api/talpha/ai-chatbot/settings", { method: "PUT", json: { settings: patch } });
            flash.ok("Đã lưu cài đặt"); reload();
        } catch (e) { flash.err(e); }
    };
    const post = async (body: Record<string, unknown>, okMsg?: (r: any) => string) => {
        try { const r = await api("/api/talpha/ai-chatbot/settings", { json: body }); flash.ok(okMsg ? okMsg(r) : "Xong"); reload(); return r; }
        catch (e) { flash.err(e); return null; }
    };
    const live = d.mode === "live";
    const enabledPages = data.pages.filter((p) => p.enabled);

    return (
        <div className="space-y-4">
            <Card title="Việc cần làm">
                <ul className="grid gap-1.5 text-sm md:grid-cols-2">
                    {data.checklist.map((c) => (
                        <li key={c.key} className="flex items-start gap-2">
                            {c.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />}
                            <span className={c.ok ? "text-muted-foreground" : "text-foreground"}>{c.label}</span>
                        </li>
                    ))}
                </ul>
                <p className="mt-2 text-[11px] text-muted-foreground">Page mới nối Pancake tự được nhận, tự lấy token, tự chạy; page die / hết gói tự nghỉ — không cần cấu hình từng page. Tag “Bot AI” là tuỳ chọn.</p>
            </Card>

            <Card title={<span className="flex items-center gap-2"><Power className="h-4 w-4 text-orange-500" /> Trạng thái</span>}
                actions={<>
                    <span className="text-xs text-muted-foreground">Worker {data.worker?.started ? "chạy" : "chưa chạy"}{data.worker?.last_tick_at ? ` · ${fmtTime(data.worker.last_tick_at)}` : ""} · chờ {data.queue.pending || 0} · đang chạy {data.queue.running || 0}</span>
                    <ActionButton onClick={() => post({ action: "run_now" }, (r) => (r.enabled ? `Đã chạy một vòng${r.processed ? " (có việc)" : " (không có việc)"}` : "AI đang tắt — không chạy"))}><Play className="h-3.5 w-3.5" /> Chạy ngay</ActionButton>
                </>}>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                    <Field label="Công tắc tổng" hint="Tắt = không gọi Pancake / AI, không gửi gì">
                        <button type="button" onClick={() => set("enabled", !d.enabled)} className={cn("mt-1 inline-flex w-full items-center justify-center rounded-lg px-3 py-2 text-sm font-semibold",
                            d.enabled ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200")}>{d.enabled ? "AI ĐANG BẬT" : "AI ĐANG TẮT"}</button>
                    </Field>
                    <Field label="Chế độ" hint={live ? "LIVE: gửi tin THẬT cho khách" : "Shadow: soạn + ghi nhật ký, KHÔNG gửi"}>
                        <SearchableSelect ariaLabel="Chế độ mặc định" placeholder="Chọn chế độ" value={d.mode} onChange={(v) => set("mode", v)} buttonClassName="mt-1"
                            options={[{ value: "shadow", label: "Shadow — chỉ thử, không gửi" }, { value: "live", label: "Live — gửi thật" }]} />
                    </Field>
                    <Field label="Chỉ gửi thật cho các hội thoại (staging)" hint="Mỗi dòng một conversation_id. Rỗng = mọi hội thoại của page đang chạy">
                        <textarea className={cn(inputCls, "h-[60px] font-mono text-xs")} value={(d.live_test_conversations || []).join("\n")}
                            onChange={(e) => set("live_test_conversations", e.target.value.split(/\s+/).filter(Boolean))} />
                    </Field>
                </div>
                {live && d.enabled && (d.live_test_conversations || []).length === 0 && (
                    <div className="mt-3"><Notice tone="warn"><ShieldAlert className="mr-1 inline h-4 w-4" />AI đang GỬI THẬT cho mọi khách của {enabledPages.length} page đang chạy. Page có bot khác trả lời (vd bot AI Sale cũ) được tự né.</Notice></div>
                )}
            </Card>

            <Card title="Model AI">
                <div className="grid gap-3 md:grid-cols-2">
                    {(["classifier", "generator"] as const).map((k) => (
                        <ModelPicker key={k} label={k === "classifier" ? "Phân loại (model nhẹ, rẻ)" : "Trả lời (model chính)"} value={d[k]} providers={data.providers}
                            onChange={(v) => set(k, v)} onTest={() => post({ action: "test_provider", target: k }, (r) => `${r.provider} · ${r.model}: ${r.latency_ms} ms · ${r.tokens} token · $${Number(r.cost_usd).toFixed(5)}`)} />
                    ))}
                </div>
                <details className="mt-3"><summary className="cursor-pointer text-sm text-muted-foreground">Nâng cao: ngưỡng tin cậy, token, trần chi phí, timeout</summary>
                <div className="mt-3 grid gap-3 md:grid-cols-3 xl:grid-cols-4">
                    {NUM_FIELDS.map(([k, label, hint]) => (
                        <Field key={k} label={label} hint={hint}><input type="number" step="any" className={inputCls} value={d[k] ?? ""} onChange={(e) => set(k, e.target.value === "" ? "" : Number(e.target.value))} /></Field>
                    ))}
                </div>
                </details>
                <KeyStatusLine keys={data.keys} />
            </Card>

            <details className="rounded-xl border border-border bg-card p-3 md:p-4">
            <summary className="cursor-pointer text-sm font-semibold">Nâng cao: luồng xử lý, tag, giọng điệu</summary>
            <div className="mt-3">
                <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-4">
                    {FLOW_FIELDS.map(([k, label, hint]) => (
                        <Field key={k} label={label} hint={hint}><input type="number" step="1" className={inputCls} value={d[k] ?? ""} onChange={(e) => set(k, e.target.value === "" ? "" : Number(e.target.value))} /></Field>
                    ))}
                </div>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                    <Field label="Tag khi AI trả lời (tạo sẵn trên Pancake)"><input className={inputCls} value={d.tag_answered} onChange={(e) => set("tag_answered", e.target.value)} /></Field>
                    <Field label="Tag khi cần Sale hỗ trợ (tạo sẵn trên Pancake)"><input className={inputCls} value={d.tag_needs_help} onChange={(e) => set("tag_needs_help", e.target.value)} /></Field>
                    <Field label="Tag tắt AI (sale gắn → AI im), phẩy ngăn cách"><input className={inputCls} value={(d.pause_tags || []).join(", ")} onChange={(e) => set("pause_tags", e.target.value.split(",").map((x) => x.trim()).filter(Boolean))} /></Field>
                    <Field label="Tên người gửi của AI trên Pancake" hint="Để nhận ra tin của chính AI (gửi bằng token page: 'Public API')"><input className={inputCls} value={(d.own_sender_names || []).join(", ")} onChange={(e) => set("own_sender_names", e.target.value.split(",").map((x) => x.trim()).filter(Boolean))} /></Field>
                    <Field label="Giọng điệu / cách xưng hô (persona)"><textarea className={cn(inputCls, "h-20")} value={d.persona} onChange={(e) => set("persona", e.target.value)} /></Field>
                    <Field label="Link hội thoại Pancake trong Telegram" hint="{page_id}, {conversation_id}; rỗng = không gắn"><input className={inputCls} value={d.pancake_url_template} onChange={(e) => set("pancake_url_template", e.target.value)} /></Field>
                </div>
                <div className="mt-3 flex flex-wrap gap-4 text-sm">
                    {[["allow_partial_answers", "Cho trả lời một phần (phần thiếu chuyển Sale)"], ["respect_dashboard_assignment", "Hội thoại đã gán Sale trên dashboard → AI im"],
                        ["respect_pancake_assignee", "Hội thoại có người phụ trách trên Pancake → AI im"], ["poll_enabled", "Quét tin mới theo lịch"],
                        ["chat_kb_auto_enable", "Mục học từ tin nhắn Pancake tự BẬT (bỏ chọn = để tắt, chờ duyệt ở tab Kiến thức)"]].map(([k, label]) => (
                        <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={!!d[k]} onChange={(e) => set(k, e.target.checked)} /> {label}</label>
                    ))}
                </div>
            </div>
            </details>

            <Card title="Telegram (báo Sale khi AI không trả lời được)">
                <div className="grid gap-3 md:grid-cols-3">
                    <Field label="Chat ID (nhóm: -100…)"><input className={inputCls} value={d.telegram?.chat_id || ""} onChange={(e) => setNested("telegram", "chat_id", e.target.value.trim())} /></Field>
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!d.telegram?.enabled} onChange={(e) => setNested("telegram", "enabled", e.target.checked)} /> Bật báo Telegram</label>
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!d.telegram?.notify_in_shadow} onChange={(e) => setNested("telegram", "notify_in_shadow", e.target.checked)} /> Báo cả ở chế độ shadow</label>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                    <ActionButton onClick={() => post({ action: "test_telegram", chat_id: d.telegram?.chat_id }, (r) => r.detail)}>Gửi tin thử</ActionButton>
                    <span className="text-[11px] text-muted-foreground">Bot Token: {data.keys.telegram ? "đã có" : "chưa có"} — nhập ở <Link className="underline" href={KEYS_HREF}>Quản trị → Khoá kết nối → AI Chatbot</Link>. Tạo bot bằng @BotFather, thêm bot vào nhóm Sale.</span>
                </div>
            </Card>

            {(data.postal || []).length > 0 && (
                <Card title="Dữ liệu địa chỉ của bưu điện (tự tra mã bưu chính · soát địa chỉ)">
                    <ul className="space-y-1.5 text-sm">
                        {(data.postal || []).map((p) => (
                            <li key={p.country} className="flex flex-wrap items-center gap-2">
                                <Pill tone={p.rows ? "green" : "amber"}>{p.country}</Pill>
                                <span>{p.rows ? `${p.rows.toLocaleString("vi-VN")} dòng · nạp ${fmtTime(p.loaded_at)}`
                                    : p.country === "TW" ? "chưa có dữ liệu — AI chưa soát được quận / huyện khách ghi" : "chưa có dữ liệu — AI vẫn hỏi mã bưu chính của khách như cũ"}</span>
                                {p.loading && <span className="text-xs text-muted-foreground">đang nạp…</span>}
                                {p.error && <span className="text-xs text-rose-600 dark:text-rose-400">lần thử gần nhất lỗi: {p.error}</span>}
                                <ActionButton onClick={() => post({ action: "reload_postal", country: p.country }, () => "Đang tải file của bưu điện — chừng một phút, bấm tải lại trang để xem kết quả")}>Nạp lại</ActionButton>
                            </li>
                        ))}
                    </ul>
                    <p className="mt-2 text-[11px] text-muted-foreground">Nhật (Japan Post): khách không cần nhớ mã bưu chính — máy khớp tỉnh / thành phố / khu khách đưa với dữ liệu chính thức rồi điền mã;
                        gõ sai nhẹ thì đề xuất tên đúng và hỏi khách xác nhận. Đài (bưu điện Đài Loan — danh sách quận / huyện): địa chỉ khách gõ thiếu phần / sai chính tả thì
                        máy dò trong danh sách này (không gọi mạng), AI đọc lại địa chỉ và hỏi khách đúng chưa; khách nhận ở 7-11 / FamilyMart thì không soát.
                        Máy tự nạp khi chưa có và làm mới định kỳ — nút “Nạp lại” chỉ cần khi báo lỗi.</p>
                </Card>
            )}

            <details className="rounded-xl border border-border bg-card p-3 md:p-4">
            <summary className="cursor-pointer text-sm font-semibold">Nâng cao: webhook Pancake (tuỳ chọn — quét theo lịch vẫn chạy)</summary>
            <div className="mt-3">
                <div className="grid gap-3 md:grid-cols-2">
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!d.webhook_enabled} onChange={(e) => set("webhook_enabled", e.target.checked)} /> Nhận webhook</label>
                    <Field label="IP nguồn được nhận (Pancake: 203.171.22.6)"><input className={inputCls} value={(d.webhook_allowed_ips || []).join(", ")} onChange={(e) => set("webhook_allowed_ips", e.target.value.split(",").map((x) => x.trim()).filter(Boolean))} /></Field>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    {data.webhook_url ? <code className="break-all rounded bg-muted px-2 py-1">{revealedUrl || data.webhook_url}</code> : <span className="text-muted-foreground">Chưa có chìa webhook.</span>}
                    {data.webhook_url && !revealedUrl && <ActionButton onClick={async () => { const r = await post({ action: "reveal_webhook_url" }, () => "URL đầy đủ hiện ở trên — chỉ dán vào Pancake, đừng gửi ai"); if (r?.webhook_url) setRevealedUrl(r.webhook_url); }}>Hiện URL</ActionButton>}
                    <ActionButton onClick={async () => { const r = await post({ action: "rotate_webhook_secret" }, () => "Đã tạo chìa mới — dán URL mới vào Pancake → Cài đặt page → Công cụ → Webhook"); if (r?.webhook_url) setRevealedUrl(r.webhook_url); }}><RefreshCw className="h-3.5 w-3.5" /> {data.webhook_url ? "Đổi chìa" : "Tạo chìa"}</ActionButton>
                </div>
            </div>
            </details>

            <div className="sticky bottom-2 z-10 flex items-center gap-2 rounded-xl border border-border bg-background/95 p-2 shadow-sm backdrop-blur">
                <span className="text-xs text-muted-foreground">{data.override.updated_at ? `Lưu lần cuối ${fmtTime(data.override.updated_at)} bởi ${data.override.updated_by || "—"}` : "Đang dùng cài đặt gốc (talpha_rules.json)"}</span>
                <div className="ml-auto flex gap-2">
                    {dirty && <button type="button" className={btnCls} onClick={() => setD(structuredClone(data.settings))}>Bỏ thay đổi</button>}
                    <ActionButton primary disabled={!dirty} onClick={() => save()}><Save className="h-4 w-4" /> Lưu cài đặt</ActionButton>
                </div>
            </div>
            {flash.node}

            <Notice>Page (chọn page, bật / tắt từng page, token page, kiến thức, ảnh, giọng, giờ làm việc, chạy thử) ở <Link className="underline" href="/talpha/ai-knowledge"><b>🧠 AI Chatbot → Cài đặt theo page</b></Link>.
                Chế độ ở trên là mặc định — page đặt riêng thì theo page.</Notice>
        </div>
    );
}

function ModelPicker({ label, value, providers, onChange, onTest }: {
    label: string; value: { provider: string; model: string }; providers: { id: string; label: string }[];
    onChange: (v: { provider: string; model: string }) => void; onTest: () => Promise<unknown>;
}) {
    const [models, setModels] = useState<string[]>([]);
    const [err, setErr] = useState("");
    const load = async () => {
        setErr("");
        try { setModels((await api<{ models: string[] }>("/api/talpha/ai-chatbot/settings", { json: { action: "list_models", provider: value.provider } })).models); }
        catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    };
    const listId = `models-${label.replace(/\W/g, "")}`;
    return (
        <div className="rounded-lg border border-border p-3">
            <div className="mb-2 text-sm font-medium">{label}</div>
            <div className="grid grid-cols-2 gap-2">
                <SearchableSelect ariaLabel={`Hãng AI — ${label}`} placeholder="Chọn hãng" value={value.provider}
                    onChange={(v) => { onChange({ ...value, provider: v }); setModels([]); }}
                    options={providers.map((p) => ({ value: p.id, label: p.label }))} />
                <input className={inputCls} list={listId} value={value.model} onChange={(e) => onChange({ ...value, model: e.target.value.trim() })} placeholder="tên model" />
                <datalist id={listId}>{models.map((m) => <option key={m} value={m} />)}</datalist>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
                <ActionButton onClick={load}>Tải danh sách model</ActionButton>
                <ActionButton onClick={onTest} title="Gọi thử model đã LƯU (lưu cài đặt trước)">Test kết nối</ActionButton>
            </div>
            {err && <p className="mt-1 text-xs text-rose-600">{err}</p>}
            {models.length > 0 && <p className="mt-1 text-[11px] text-muted-foreground">{models.length} model — gõ vào ô tên model để chọn</p>}
        </div>
    );
}

/** Trang Khoá kết nối, tab AI Chatbot — nơi DUY NHẤT nhập / thay / xem khoá AI (chỉ giám đốc). */
const KEYS_HREF = "/admin/credentials?tab=ai_chatbot";
const KEY_LABELS: [string, string][] = [["deepseek", "DeepSeek"], ["openai", "OpenAI"], ["gemini", "Gemini"], ["telegram", "Telegram"]];

/** Có khoá hãng nào chưa — không hiện khoá, không có ô nhập. */
function KeyStatusLine({ keys }: { keys: Record<string, boolean> }) {
    return (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3 text-xs">
            <KeyRound className="h-3.5 w-3.5 text-orange-500" />
            <span className="text-muted-foreground">Khoá:</span>
            {KEY_LABELS.map(([k, label]) => <Pill key={k} tone={keys[k] ? "green" : "slate"}>{label}: {keys[k] ? "có" : "chưa"}</Pill>)}
            <span className="text-muted-foreground">— nhập / thay ở <Link className="underline" href={KEYS_HREF}>Quản trị → Khoá kết nối → AI Chatbot</Link></span>
        </div>
    );
}
