"use client";

// 🧠 AI Chatbot → Nhật ký AI (25/11/2026): mỗi lượt khách AI đã xét — câu hỏi, phân loại, dữ liệu truy xuất, câu trả lời,
// provider / model, token, chi phí, độ tin cậy, thời gian, quyết định + các bước. Lọc theo quyết định, lý do, page, hội thoại,
// chữ. Lọc "Đã trả lời" (đủ) / "Chưa trả lời" (AI không trả lời hoặc chỉ một phần) + câu khách hỏi mà AI chưa trả lời được ở từng
// lượt — thay tab AI Learning (bỏ 21/12/2026): thấy câu nào thiếu thì bổ sung vào hồ sơ sản phẩm. Link ?conversation_id= / ?page_id= (từ Telegram, Tổng quan) mở đúng hội thoại. Nguồn: /api/talpha/ai-chatbot/logs.
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, PauseCircle, PlayCircle, RefreshCw, Search, X, XCircle, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import SearchableSelect from "@/components/ui/searchable-select";
import {
    ActionButton, Card, DecisionBadge, Empty, ErrorBox, Loading, Pager, api, btnCls, fmtNum, fmtTime, fmtUsd, inputCls, reasonLabel, useApi, useFlash, ymd,
} from "./shared";

type Row = {
    id: number; created_at: string; page_id: string; page_name: string; market: string | null; conversation_id: string;
    customer_text: string; language: string | null; intent: string | null; decision: string; reason: string; answer: string | null;
    provider: string | null; model: string | null; input_tokens: number; output_tokens: number; cost_usd: number; confidence: number | null;
    duration_ms: number | null; mode: string | null; tag_status: string | null;
    /** Câu khách hỏi mà AI chưa trả lời được ở lượt này. */
    unanswered: string[] | null;
};

const DECISION_OPTIONS = [
    { value: "", label: "Mọi quyết định" },
    { value: "answered", label: "Đã trả lời", hint: "trả lời đủ" },
    { value: "not_answered", label: "Chưa trả lời", hint: "kể cả một phần" },
    { value: "shadow", label: "Thử (không gửi)" },
    { value: "escalated", label: "Chuyển Sale" },
    { value: "skipped", label: "Bỏ qua" },
    { value: "error", label: "Lỗi" },
];

export default function AiLogsTab({ dateRange }: { dateRange?: { from: Date; to: Date } }) {
    const sp = useSearchParams();
    const [decision, setDecision] = useState("");
    const [q, setQ] = useState("");
    const [qInput, setQInput] = useState("");
    const [page, setPage] = useState(1);
    const [conv, setConv] = useState(sp.get("conversation_id") || "");
    const [pageId, setPageId] = useState(sp.get("page_id") || "");
    const [openId, setOpenId] = useState<number | null>(null);
    // Mở theo hội thoại (link Telegram) thì bỏ lọc ngày — tìm đúng hội thoại dù cũ.
    const from = conv ? undefined : ymd(dateRange?.from), to = conv ? undefined : ymd(dateRange?.to);
    const url = useMemo(() => `/api/talpha/ai-chatbot/logs?${new URLSearchParams({
        page: String(page), size: "25",
        ...(decision ? { decision } : {}), ...(q ? { q } : {}), ...(conv ? { conversation_id: conv } : {}),
        ...(pageId ? { page_id: pageId } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}),
    })}`, [page, decision, q, conv, pageId, from, to]);
    const { data, error, loading, reload } = useApi<{ rows: Row[]; total: number; page: number; size: number }>(url);

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <SearchableSelect ariaLabel="Quyết định" placeholder="Mọi quyết định" value={decision} onChange={(v) => { setDecision(v); setPage(1); }}
                    buttonClassName="w-40" options={DECISION_OPTIONS} />
                <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); setQ(qInput.trim()); setPage(1); }}>
                    <input className={cn(inputCls, "w-56")} placeholder="Tìm trong câu hỏi / trả lời" value={qInput} onChange={(e) => setQInput(e.target.value)} />
                    <button type="submit" className={btnCls} aria-label="Tìm"><Search className="h-4 w-4" /></button>
                </form>
                {(conv || pageId) && (
                    <button type="button" className={btnCls} onClick={() => { setConv(""); setPageId(""); setPage(1); }}>
                        <X className="h-3.5 w-3.5" /> {conv ? `Hội thoại ${conv.slice(0, 18)}…` : `Page ${pageId}`}
                    </button>
                )}
                <button type="button" className={cn(btnCls, "ml-auto")} onClick={reload}><RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Tải lại</button>
            </div>
            {error && <ErrorBox>{error}</ErrorBox>}
            {!data && !error && <Loading />}
            {data && (data.rows.length ? (
                <Card>
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[860px] text-sm">
                            <thead className="text-left text-xs text-muted-foreground">
                                <tr><th className="py-1.5 pr-2">Lúc</th><th className="pr-2">Page</th><th className="pr-2">Khách hỏi</th><th className="pr-2">Ý định</th>
                                    <th className="pr-2">Quyết định</th><th className="pr-2">Câu trả lời</th><th className="text-right">Tin cậy</th><th className="text-right">Chi phí</th></tr>
                            </thead>
                            <tbody>
                                {data.rows.map((r) => (
                                    <tr key={r.id} onClick={() => setOpenId(r.id)} className="cursor-pointer border-t border-border/50 align-top hover:bg-muted/50">
                                        <td className="whitespace-nowrap py-1.5 pr-2 text-xs text-muted-foreground">{fmtTime(r.created_at)}</td>
                                        <td className="max-w-[140px] truncate pr-2 text-xs">{r.page_name}{r.market ? ` · ${r.market}` : ""}</td>
                                        <td className="max-w-[260px] pr-2"><span className="line-clamp-2">{r.customer_text}</span>
                                            {!!r.unanswered?.length && (
                                                <div className="mt-0.5 line-clamp-2 text-[11px] text-amber-700 dark:text-amber-400">Chưa trả lời được: {r.unanswered.join(" · ")}</div>
                                            )}</td>
                                        <td className="pr-2 text-xs">{r.intent || "—"}{r.language ? ` · ${r.language}` : ""}</td>
                                        <td className="pr-2"><DecisionBadge decision={r.decision} /><div className="mt-0.5 text-[11px] text-muted-foreground">{reasonLabel(r.reason)}</div></td>
                                        <td className="max-w-[260px] pr-2 text-xs text-muted-foreground"><span className="line-clamp-2">{r.answer || "—"}</span></td>
                                        <td className="text-right tabular-nums">{r.confidence === null ? "—" : r.confidence.toFixed(2)}</td>
                                        <td className="text-right tabular-nums text-xs">{r.cost_usd ? fmtUsd(r.cost_usd) : "—"}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <Pager page={data.page} size={data.size} total={data.total} onPage={setPage} />
                </Card>
            ) : <Empty>Chưa có lượt nào khớp bộ lọc.</Empty>)}
            {openId !== null && <RunDetail key={openId} id={openId} onClose={() => setOpenId(null)} onOpen={setOpenId} onChanged={reload} />}
        </div>
    );
}

/** Trạng thái AI của hội thoại (ai_bot_conversation_state) — API logs?id= và route conversation trả cùng khuôn. */
type ConvState = { paused_until: string | null; paused_reason: string | null; paused_by: string | null };
type ProcessResult = {
    state: ConvState; status: string; result: string | null;
    run: { id: number; decision: string; reason: string; answer: string | null } | null;
};

/** Câu báo kết quả nút "Xét lại ngay" (route chờ job chạy xong — process_now). */
function processMessage(res: ProcessResult): { tone: "ok" | "err"; text: string } {
    if (res.status === "blocked") return { tone: "err", text: "Hội thoại này vừa lỗi khi đọc Pancake (dưới 10 phút trước) — thử lại sau ít phút." };
    const run = res.run;
    if (run) {
        if (run.decision === "answered") return { tone: "ok", text: "AI đã trả lời khách." };
        if (run.decision === "shadow") return { tone: "ok", text: "AI đã soạn câu trả lời (chế độ thử — không gửi khách)." };
        if (run.decision === "escalated") return { tone: "err", text: `AI vẫn chuyển Sale: ${reasonLabel(run.reason)}.` };
        if (run.decision === "skipped") return { tone: "err", text: `AI không trả lời: ${reasonLabel(run.reason)}.` };
        return { tone: "err", text: `Lỗi: ${reasonLabel(run.reason)}.` };
    }
    const r = res.result || "";
    if (res.status === "pending" || res.status === "running" || res.status === "cancelled") {
        return { tone: "ok", text: "Đang xử lý (AI chờ khách gõ xong hoặc đang soạn) — bấm Tải lại ở danh sách sau ít giây." };
    }
    if (r === "already_decided:answered") return { tone: "ok", text: "Tin cuối của khách AI đã trả lời rồi — khách nhắn tiếp thì AI tự trả lời." };
    if (r === "no_customer_message") return { tone: "ok", text: "Hội thoại chưa có tin nào của khách để xét." };
    if (r === "page_disabled") return { tone: "err", text: "Page này đang tắt AI." };
    if (r === "ai_disabled") return { tone: "err", text: "AI Chatbot đang tắt (Cài đặt chung)." };
    if (r === "send_in_progress") return { tone: "ok", text: "AI đang gửi câu trả lời của lượt này." };
    return { tone: "err", text: `Kết quả: ${reasonLabel(r)}` };
}

function RunDetail({ id, onClose, onOpen, onChanged }: { id: number; onClose: () => void; onOpen: (id: number) => void; onChanged: () => void }) {
    const { data, error } = useApi<{ run: any }>(`/api/talpha/ai-chatbot/logs?id=${id}`);
    const flash = useFlash();
    const [conv, setConv] = useState<ConvState | null>(null);
    const [newRunId, setNewRunId] = useState<number | null>(null);
    const [openedAt] = useState(() => Date.now());   // mốc so "đang dừng tới…" (không gọi Date.now lúc vẽ)
    const r = data?.run;
    const cs: ConvState | null = conv ?? (r ? { paused_until: r.conv_paused_until, paused_reason: r.conv_paused_reason, paused_by: r.conv_paused_by } : null);
    const paused = !!cs?.paused_until && new Date(cs.paused_until).getTime() > openedAt;
    const pausedWhy = cs?.paused_reason === "manual" ? "Sale tiếp nhận" : cs?.paused_reason === "escalated" ? "AI đã chuyển Sale" : reasonLabel(cs?.paused_reason);
    const act = async (action: string, extra: Record<string, unknown> = {}) => {
        setNewRunId(null);
        try {
            const res = await api<ProcessResult>("/api/talpha/ai-chatbot/conversation", { json: { action, page_id: r.page_id, conversation_id: r.conversation_id, ...extra } });
            if (res.state) setConv(res.state);
            if (action === "pause") flash.ok(`Đã dừng AI ở hội thoại này tới ${fmtTime(res.state?.paused_until)} — Sale trả lời khách.`);
            else if (action === "resume") flash.ok("Đã bật lại AI ở hội thoại này — khách nhắn tin mới thì AI trả lời. Muốn AI trả lời ngay tin cuối của khách: bấm Xét lại ngay.");
            else {
                const m = processMessage(res);
                if (m.tone === "ok") flash.ok(m.text); else flash.err(m.text);
                if (res.run && res.run.id !== id) setNewRunId(res.run.id);
                onChanged();
            }
        } catch (e) { flash.err(e); }
    };
    return (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={onClose}>
            <aside className="h-full w-full max-w-2xl overflow-y-auto bg-background p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
                <div className="mb-3 flex items-center gap-2">
                    <h3 className="text-base font-semibold">Lượt #{id}</h3>
                    <button type="button" className={cn(btnCls, "ml-auto")} onClick={onClose}><X className="h-4 w-4" /> Đóng</button>
                </div>
                {error && <ErrorBox>{error}</ErrorBox>}
                {!r && !error && <Loading />}
                {r && (
                    <div className="space-y-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                            <DecisionBadge decision={r.decision} />
                            <span className="text-muted-foreground">{reasonLabel(r.reason)}</span>
                            <span className="ml-auto text-xs text-muted-foreground">{fmtTime(r.created_at)} · {r.mode || "—"}</span>
                        </div>
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs md:grid-cols-3">
                            <div><dt className="text-muted-foreground">Page</dt><dd>{r.page_name} {r.market ? `· ${r.market}` : ""}</dd></div>
                            <div><dt className="text-muted-foreground">Hội thoại</dt><dd className="break-all">{r.conversation_id}</dd></div>
                            <div><dt className="text-muted-foreground">Ngôn ngữ · ý định</dt><dd>{r.language || "—"} · {r.intent || "—"}</dd></div>
                            <div><dt className="text-muted-foreground">Provider · model</dt><dd>{r.provider || "—"} · {r.model || "—"}</dd></div>
                            <div><dt className="text-muted-foreground">Token · chi phí</dt><dd>{fmtNum(r.input_tokens)} + {fmtNum(r.output_tokens)} · {fmtUsd(r.cost_usd)}</dd></div>
                            <div><dt className="text-muted-foreground">Tin cậy · thời gian</dt><dd>{r.confidence ?? "—"} · {r.duration_ms ? `${(r.duration_ms / 1000).toFixed(1)}s` : "—"}</dd></div>
                            <div><dt className="text-muted-foreground">Tag</dt><dd>{r.tag_status || "—"}</dd></div>
                            <div><dt className="text-muted-foreground">Tin đã gửi</dt><dd className="break-all">{r.sent_message_id || "—"}</dd></div>
                        </dl>
                        <section><h4 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Khách hỏi (đã che SĐT / email)</h4>
                            <p className="whitespace-pre-wrap rounded-lg bg-muted/50 p-2">{r.customer_text}</p></section>
                        {Array.isArray(r.unanswered) && r.unanswered.length > 0 && (
                            <section><h4 className="mb-1 text-xs font-semibold uppercase text-amber-700 dark:text-amber-400">Câu AI chưa trả lời được — bổ sung vào hồ sơ sản phẩm</h4>
                                <ul className="list-disc space-y-0.5 rounded-lg bg-amber-50 p-2 pl-6 text-sm dark:bg-amber-500/10">
                                    {r.unanswered.map((t: string, i: number) => <li key={i}>{t}</li>)}
                                </ul></section>
                        )}
                        <section><h4 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Câu trả lời {r.decision === "answered" ? "(đã gửi)" : "(nháp — không gửi)"}</h4>
                            <p className="whitespace-pre-wrap rounded-lg bg-muted/50 p-2">{r.answer || "—"}</p>
                            {Array.isArray(r.image_ids) && r.image_ids.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-2">
                                    {r.image_ids.map((id: number) => (
                                        // eslint-disable-next-line @next/next/no-img-element -- ảnh riêng tư qua API có đăng nhập
                                        <img key={id} src={`/api/talpha/ai-chatbot/images?id=${id}&raw=1`} alt={`Ảnh #${id}`} className="h-20 w-20 rounded-lg border border-border object-cover" />
                                    ))}
                                    <span className="self-end text-[11px] text-muted-foreground">{r.decision === "answered" ? "ảnh đã gửi" : "ảnh định gửi"}</span>
                                </div>
                            )}</section>
                        <section><h4 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Dữ liệu truy xuất</h4>
                            {(r.retrieved || []).length ? (
                                <ul className="space-y-0.5 text-xs">{r.retrieved.map((x: any) => (
                                    <li key={x.id}>#{x.id} {x.title} — điểm {x.score}{x.stale ? " · giá/tồn kho CŨ" : ""}</li>
                                ))}</ul>
                            ) : <p className="text-xs text-muted-foreground">Không có</p>}</section>
                        <section><h4 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Các bước</h4>
                            <ol className="space-y-0.5 text-xs">{(r.trace || []).map((s: any, i: number) => (
                                <li key={i} className="flex items-start gap-1.5">
                                    {s.ok ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" /> : <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />}
                                    <span><b>{s.step}</b>{s.detail ? ` — ${s.detail}` : ""}</span>
                                </li>
                            ))}</ol></section>
                        {r.classification && (
                            <details><summary className="cursor-pointer text-xs text-muted-foreground">Kết quả phân loại (JSON)</summary>
                                <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-muted/50 p-2 text-[11px]">{JSON.stringify(r.classification, null, 2)}</pre></details>
                        )}
                        <div className="border-t border-border pt-3 text-xs">
                            <span className="text-muted-foreground">AI ở hội thoại này: </span>
                            {paused
                                ? <span className="font-medium text-amber-600 dark:text-amber-400">đang dừng tới {fmtTime(cs?.paused_until)} — {pausedWhy}{cs?.paused_by ? ` (${cs.paused_by})` : ""}</span>
                                : <span className="font-medium text-emerald-600 dark:text-emerald-400">đang bật</span>}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <ActionButton onClick={() => act("pause", { minutes: 1440 })} title="AI không trả lời khách này 24 giờ — Sale trả lời"><PauseCircle className="h-4 w-4" /> Sale tiếp nhận (dừng AI 24h)</ActionButton>
                            <ActionButton onClick={() => act("resume")} disabled={!paused} title={paused ? "Bỏ tạm dừng — AI trả lời từ tin mới của khách" : "AI đang bật ở hội thoại này"}><PlayCircle className="h-4 w-4" /> Bật lại AI</ActionButton>
                            <ActionButton onClick={() => act("process_now")} title="Bật lại AI và cho AI xét lại tin cuối của khách ngay (chờ tối đa ~40 giây)"><Zap className="h-4 w-4" /> Xét lại ngay</ActionButton>
                        </div>
                        {flash.node}
                        {newRunId !== null && (
                            <button type="button" className={btnCls} onClick={() => onOpen(newRunId)}>Mở lượt mới #{newRunId}</button>
                        )}
                    </div>
                )}
            </aside>
        </div>
    );
}
