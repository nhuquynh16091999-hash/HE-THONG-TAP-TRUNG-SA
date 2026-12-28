"use client";

// Cài đặt theo page → Chạy thử: chat thử với AI đúng như page này (hồ sơ sản phẩm + ảnh + cài đặt riêng của page; KHÔNG gửi cho khách,
// bỏ qua giờ làm việc) + Bộ câu hỏi mẫu: lưu câu hay gặp, sửa hồ sơ sản phẩm xong chạy lại cả bộ, xem câu nào trả lời khác đi.
import { useEffect, useState } from "react";
import { Bot, Play, Plus, Send, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { ActionButton, Card, DecisionBadge, ErrorBox, Loading, Pill, api, btnCls, fmtTime, fmtUsd, inputCls, reasonLabel, useApi } from "../shared";
import type { PageItem } from "./types";

type Res = {
    outcome: string; decision: string | null; reason: string | null; answer: string | null; confidence: number | null;
    retrieved: { id: number; title: string; score: number }[]; images: { id: number; kind: string; title: string }[]; handoff_preview?: string | null;
    order_draft?: OrderDraftView | null; order_simulated?: boolean; order_manual?: string | null; telegram?: { sent: boolean; error: string | null } | null;
    tokens: number; cost_usd: number; trace: { step: string; ok: boolean; detail?: string }[]; learning: string[]; kb_size: number;
    objection_rounds?: number; last_products?: number[]; sale_queue?: { reason: string; note: string | null } | null;
};
/** Chạy thử chỉ cần mã page — dùng được từ cả "Cài đặt theo page" lẫn "Chatbot Sỹ Anh". */
type TestPage = Pick<PageItem, "page_id">;

type OrderDraftView = {
    status: string; items: { variationId: string; quantity: number }[]; wanted?: string | null; name: string | null; phone: string | null;
    address: Record<string, string>; issues: string[]; turns: number;
};

function OrderBox({ d, simulated, manual }: { d: OrderDraftView | null | undefined; simulated?: boolean; manual?: string | null }) {
    if (!d && !simulated) return null;
    const addr = d ? ["post_code", "province", "city", "district", "ward", "street", "building"].map((k) => d.address?.[k]).filter(Boolean).join(" · ") : "";
    return (
        <div className="rounded-lg border border-sky-300 bg-sky-50 p-2 text-xs dark:border-sky-500/30 dark:bg-sky-500/10">
            {simulated && (manual
                ? <p className="font-medium text-amber-700 dark:text-amber-400">✅ Khách đã xác nhận — khi gửi thật AI <b>KHÔNG tạo đơn POS</b> ({manual}) mà gửi Sale qua Telegram đủ tên, SĐT, địa chỉ, món khách muốn + NOTE để lên đơn tay.</p>
                : <p className="font-medium text-emerald-700 dark:text-emerald-400">✅ Khách đã xác nhận — khi gửi thật AI tạo đơn trên POS + báo Sale qua Telegram. Chạy thử KHÔNG tạo đơn.</p>)}
            {d && <>
                <p className="font-medium">🛒 Đơn AI đang làm — {d.status === "confirming" ? "đã đọc lại đơn, chờ khách xác nhận" : "đang hỏi thông tin"} (lượt {d.turns})</p>
                <p>Sản phẩm: {d.items.length ? d.items.map((it) => `${it.variationId.slice(0, 8)}… × ${it.quantity}`).join(", ") : d.wanted || "—"} · Tên: {d.name || "—"} · SĐT: {d.phone || "—"}</p>
                <p>Địa chỉ: {addr || "—"}</p>
                {d.issues?.length > 0 && <p className="text-amber-700 dark:text-amber-400">AI nghi: {d.issues.join(" · ")}</p>}
            </>}
        </div>
    );
}

function ResultView({ res }: { res: Res }) {
    return (
        <div className="space-y-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">{res.decision ? <DecisionBadge decision={res.decision} /> : <Pill>{res.outcome}</Pill>}
                <span className="text-muted-foreground">{reasonLabel(res.reason)}</span>
                <span className="ml-auto text-xs text-muted-foreground">tin cậy {res.confidence ?? "—"} · {res.tokens} token · {fmtUsd(res.cost_usd)} · {res.kb_size} mục kiến thức</span></div>
            {res.answer && res.decision !== "escalated" && <p className="whitespace-pre-wrap rounded-lg border border-emerald-300 bg-emerald-50 p-2 dark:border-emerald-500/30 dark:bg-emerald-500/10">{res.answer}</p>}
            {res.decision === "escalated" && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm dark:border-amber-500/30 dark:bg-amber-500/10">
                    {res.handoff_preview
                        ? <><div className="text-xs text-muted-foreground">Khi gửi thật, khách nhận câu chờ:</div><p className="whitespace-pre-wrap">{res.handoff_preview}</p></>
                        : <div className="text-xs text-muted-foreground">Khách không nhận tin gì (lý do này không gửi câu chờ, hoặc page tắt câu chờ).</div>}
                    <div className="mt-1 text-xs text-muted-foreground">Cùng lúc: Sale nhận Telegram + tag cần hỗ trợ; AI im ở hội thoại này để Sale vào trả lời.</div>
                    {res.telegram && (res.telegram.sent
                        ? <div className="mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">📨 Đã gửi tin báo vào nhóm Telegram (nhãn CHẠY THỬ).</div>
                        : <div className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">📨 Chưa gửi được Telegram: {res.telegram.error || "lỗi"}</div>)}
                    {res.answer && <details className="mt-1"><summary className="cursor-pointer text-xs text-muted-foreground">Bản nháp AI đã soạn (không gửi)</summary><p className="whitespace-pre-wrap text-xs">{res.answer}</p></details>}
                </div>
            )}
            <OrderBox d={res.order_draft} simulated={res.order_simulated} manual={res.order_manual} />
            {res.sale_queue && <p className="text-xs text-muted-foreground">Khách thật thì bot chuyển hội thoại này cho sale{res.sale_queue.note ? `, kèm ghi chú: ${res.sale_queue.note}` : ""}.</p>}
            {res.images?.length > 0 && (
                <div className="flex flex-wrap gap-2">
                    {res.images.map((im) => (
                        <figure key={im.id} className="w-24">
                            {/* eslint-disable-next-line @next/next/no-img-element -- ảnh riêng tư qua API có đăng nhập */}
                            <img src={`/api/talpha/ai-chatbot/images?id=${im.id}&raw=1`} alt={im.title} className="aspect-square w-24 rounded-lg border border-border object-cover" />
                            <figcaption className="truncate text-[11px] text-muted-foreground">{im.kind === "feedback" ? "Phản hồi" : "SP"} · {im.title}</figcaption>
                        </figure>
                    ))}
                </div>
            )}
            {res.retrieved?.length > 0 && <p className="text-xs text-muted-foreground">Dữ liệu dùng: {res.retrieved.map((x) => `#${x.id} ${x.title} (${x.score})`).join(" · ")}</p>}
            {res.learning?.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">AI chưa trả lời được: {res.learning.join(" · ")}</p>}
            <details><summary className="cursor-pointer text-xs text-muted-foreground">Các bước ({res.trace?.length || 0})</summary>
                <ol className="mt-1 space-y-0.5 text-xs">{(res.trace || []).map((s, i) => <li key={i}>{s.ok ? "✓" : "✗"} <b>{s.step}</b>{s.detail ? ` — ${s.detail}` : ""}</li>)}</ol></details>
        </div>
    );
}

function Chat({ page, followupHours }: { page: TestPage; followupHours?: number[] }) {
    const [lines, setLines] = useState<{ from: "customer" | "page"; text: string }[]>([]);
    const [text, setText] = useState("");
    const [res, setRes] = useState<Res | null>(null);
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);
    // Đơn AI đang làm — chạy thử không lưu kho nên trình duyệt giữ và gửi lại ở lượt sau.
    const [orderDraft, setOrderDraft] = useState<OrderDraftView | null>(null);
    // Mặc định tắt, không nhớ qua lần mở trang — kẻo quên tắt rồi nhóm Sale nhận tin chạy thử.
    const [telegram, setTelegram] = useState(false);
    // Trí nhớ của bot giữa các lượt (đang bàn sản phẩm nào, đã thuyết phục mấy lần) + đã xem mấy tin nhắc.
    const [memory, setMemory] = useState<{ last_products: number[]; objection_rounds: number }>({ last_products: [], objection_rounds: 0 });
    const [nudges, setNudges] = useState(0);
    const reset = () => { setLines([]); setRes(null); setOrderDraft(null); setMemory({ last_products: [], objection_rounds: 0 }); setNudges(0); setErr(""); };
    // Khách im → xem trước tin nhắc kế tiếp (không gửi, chỉ soạn).
    const nudge = async () => {
        setErr(""); setBusy(true);
        try {
            const r = await api<{ answer: string | null; note: string; hours: number }>("/api/talpha/ai-chatbot/sandbox",
                { json: { action: "followup", page_id: page.page_id, messages: lines, step: nudges, last_products: memory.last_products } });
            if (r.answer) setLines([...lines, { from: "page", text: r.answer }]); else setErr(`Sau ${r.hours} giờ bot không nhắc: ${r.note}`);
            setNudges(nudges + 1);
            setRes(null);
        } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
        finally { setBusy(false); }
    };
    const run = async () => {
        const messages = [...lines, ...(text.trim() ? [{ from: "customer" as const, text: text.trim() }] : [])];
        if (!messages.length || messages[messages.length - 1].from !== "customer") return;
        setErr(""); setRes(null); setBusy(true);
        try {
            const r = await api<Res>("/api/talpha/ai-chatbot/sandbox", { json: { page_id: page.page_id, messages, first_turn: lines.length === 0, order_draft: orderDraft, telegram, ...memory } });
            setRes(r);
            setOrderDraft(r.order_draft || null);
            setMemory({ last_products: r.last_products || [], objection_rounds: r.objection_rounds || 0 });
            setNudges(0);                                       // khách nhắn lại → lịch nhắc tính từ đầu
            // Câu khách thấy: câu trả lời (đã trả lời / thử) hoặc câu chờ (chuyển Sale).
            const shown = r.decision === "escalated" ? r.handoff_preview : r.answer;
            setLines([...messages, ...(shown ? [{ from: "page" as const, text: shown }] : [])]);
            setText("");
        } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
        finally { setBusy(false); }
    };
    return (
        <Card title={<span className="flex items-center gap-2"><Bot className="h-4 w-4 text-orange-500" /> Chat thử (không gửi cho khách)</span>}
            actions={lines.length ? <button type="button" className={btnCls} onClick={reset}>Hội thoại mới</button> : null}>
            <p className="mb-2 text-xs text-muted-foreground">AI trả lời đúng như với khách thật của page này (hồ sơ sản phẩm, ảnh, giọng, chủ đề cấm), nhưng không gửi gì. Có gọi AI thật (tính tiền, tối đa 20 lượt / 10 phút). Câu trả lời
                của AI được thêm vào hội thoại — nhắn tiếp để thử hỏi nối.</p>
            {lines.length > 0 && (
                <div className="mb-2 space-y-1 rounded-lg bg-muted/40 p-2 text-sm">
                    {/* Giữ xuống dòng như khách thấy trên Messenger — tin chào / câu AI nhiều dòng (21/12/2026). */}
                    {lines.map((l, i) => <div key={i} className={l.from === "customer" ? "whitespace-pre-wrap" : "ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-lg bg-background/70 px-2 py-1 text-muted-foreground"}>{l.from === "customer" ? "👤 " : "🏪 "}{l.text}</div>)}
                </div>
            )}
            <div className="flex gap-2">
                <input className={inputCls} placeholder="Gõ câu khách hỏi, vd: kem này dùng thế nào?" value={text} onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void run(); } }} />
                <ActionButton primary onClick={run} disabled={busy}><Send className="h-4 w-4" /> {busy ? "Đang chạy…" : "Gửi"}</ActionButton>
            </div>
            {followupHours && lines.length > 0 && lines[lines.length - 1].from === "page" && nudges < followupHours.length && (
                <button type="button" className={cn(btnCls, "mt-2")} disabled={busy} onClick={nudge}>Khách im {String(followupHours[nudges]).replace(".", ",")} giờ, xem tin nhắc</button>
            )}
            <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={telegram} onChange={(e) => setTelegram(e.target.checked)} />
                Gửi Telegram thật khi chuyển Sale — tin vào nhóm ở Cài đặt AI, gắn nhãn CHẠY THỬ (khách vẫn không nhận gì)
            </label>
            {err && <div className="mt-2"><ErrorBox>{err}</ErrorBox></div>}
            {res && <div className="mt-3"><ResultView res={res} /></div>}
        </Card>
    );
}

type Case = {
    id: number; question: string; note: string | null; last_run_at: string | null;
    last_result: (Partial<Res> & { changed?: boolean; prev_answer?: string | null; prev_decision?: string | null; error?: string }) | null;
};

function TestCases({ page, flash }: { page: TestPage; flash: { ok: (t: string) => void; err: (e: unknown) => void } }) {
    const { data, error, reload } = useApi<{ cases: Case[]; running: { done: number; total: number } | null; stopped: string | null }>(`/api/talpha/ai-chatbot/tests?page_id=${encodeURIComponent(page.page_id)}`);
    const [q, setQ] = useState("");
    const [open, setOpen] = useState<number | null>(null);
    // Đang chạy nền → hỏi lại mỗi 4 giây tới khi xong.
    useEffect(() => {
        if (!data?.running) return;
        const t = setTimeout(reload, 4000);
        return () => clearTimeout(t);
    }, [data, reload]);
    const post = async (body: Record<string, unknown>, okMsg?: string) => {
        try { await api("/api/talpha/ai-chatbot/tests", { json: { page_id: page.page_id, ...body } }); if (okMsg) flash.ok(okMsg); reload(); }
        catch (e) { flash.err(e); }
    };
    const add = async () => {
        const lines = q.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 30);
        for (const question of lines) await post({ action: "add", question });
        setQ("");
    };
    const cases = data?.cases || [];
    const changed = cases.filter((c) => c.last_result?.changed).length;
    return (
        <Card title={`Bộ câu hỏi mẫu (${cases.length})`} actions={
            <ActionButton primary onClick={() => post({ action: "run" }, "Đang chạy cả bộ (mỗi câu một lượt AI) — kết quả tự hiện")} disabled={!cases.length || !!data?.running}>
                <Play className="h-4 w-4" /> {data?.running ? `Đang chạy ${data.running.done}/${data.running.total}…` : "Chạy cả bộ"}</ActionButton>
        }>
            <p className="mb-2 text-xs text-muted-foreground">Lưu những câu khách hay hỏi. Sửa hồ sơ sản phẩm / cài đặt xong bấm <b>Chạy cả bộ</b> — câu nào trả lời KHÁC lần trước được đánh dấu để xem lại.
                Tối đa 30 câu / lượt, 3 lượt / 30 phút; tự dừng khi chi phí AI hôm nay chạm nửa trần ngày (để bot thật không hết trần).</p>
            <div className="mb-3 flex gap-2">
                <textarea className={cn(inputCls, "min-h-[44px]")} placeholder={"Mỗi dòng một câu, vd:\nship về Đài Trung mất mấy ngày?\ncó được kiểm tra hàng trước khi trả tiền không?"} value={q} onChange={(e) => setQ(e.target.value)} />
                <ActionButton onClick={add} disabled={!q.trim()}><Plus className="h-4 w-4" /> Thêm</ActionButton>
            </div>
            {changed > 0 && <p className="mb-2 text-xs font-medium text-amber-700 dark:text-amber-400">⚠ {changed} câu trả lời khác lần chạy trước</p>}
            {data?.stopped && !data.running && <p className="mb-2 text-xs text-rose-600 dark:text-rose-400">Lượt chạy gần nhất {data.stopped} — các câu sau chưa chạy.</p>}
            {error ? <ErrorBox>{error}</ErrorBox> : !data ? <Loading /> : (
                <ul className="divide-y divide-border/60">
                    {cases.map((c) => {
                        const r = c.last_result;
                        return (
                            <li key={c.id} className="py-2 text-sm">
                                <div className="flex items-start gap-2">
                                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === c.id ? null : c.id)}>
                                        <span className="font-medium">{c.question}</span>
                                        <span className="ml-2 inline-flex flex-wrap items-center gap-1 align-middle">
                                            {r?.decision && <DecisionBadge decision={r.decision} />}
                                            {r?.error && <Pill tone="red">lỗi</Pill>}
                                            {r?.changed && <Pill tone="amber">khác lần trước</Pill>}
                                            {r?.images && r.images.length > 0 && <Pill tone="blue">{r.images.length} ảnh</Pill>}
                                            {!r && <span className="text-xs text-muted-foreground">chưa chạy</span>}
                                        </span>
                                        {r?.answer && open !== c.id && <span className="block truncate text-xs text-muted-foreground">{r.answer}</span>}
                                    </button>
                                    <span className="shrink-0 text-[11px] text-muted-foreground">{c.last_run_at ? fmtTime(c.last_run_at) : ""}</span>
                                    <button type="button" className="shrink-0 p-1 text-muted-foreground hover:text-rose-500" title="Xoá câu" onClick={() => post({ action: "delete", id: c.id })}><Trash2 className="h-4 w-4" /></button>
                                </div>
                                {open === c.id && r && (
                                    <div className="mt-2 space-y-2 rounded-lg bg-muted/30 p-2">
                                        {r.error ? <ErrorBox>{r.error}</ErrorBox> : <ResultView res={{ outcome: "", decision: null, reason: null, answer: null, confidence: null, retrieved: [], images: [], tokens: 0, cost_usd: 0, trace: [], learning: [], kb_size: 0, ...r } as Res} />}
                                        {r.changed && <div className="text-xs"><div className="text-muted-foreground">Lần trước ({r.prev_decision || "—"}):</div><p className="whitespace-pre-wrap text-muted-foreground line-through">{r.prev_answer || "(không trả lời)"}</p></div>}
                                    </div>
                                )}
                            </li>
                        );
                    })}
                    {!cases.length && <li className="py-4 text-center text-xs text-muted-foreground">Chưa có câu nào — thêm ở ô trên.</li>}
                </ul>
            )}
        </Card>
    );
}

export function PageTest({ page, flash, followupHours }: { page: TestPage; followupHours?: number[]; flash: { ok: (t: string) => void; err: (e: unknown) => void } }) {
    return (
        <div className="space-y-3">
            <Chat page={page} followupHours={followupHours} />
            <TestCases page={page} flash={flash} />
        </div>
    );
}
