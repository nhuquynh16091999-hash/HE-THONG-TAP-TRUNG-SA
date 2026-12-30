"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ChevronDown, Copy, RefreshCw } from "lucide-react";
import TabSkeleton, { ErrorState } from "@/components/ui/tab-skeleton";
import { DROP_LABELS, OUTCOME_LABELS, type DropStage, type Outcome } from "@/lib/talpha/closing-coach/analyze";
import type { ConvNote, Priority, Suggestion } from "@/lib/talpha/closing-coach/report";
import type { AppliedMark, CoachRun, ConvLite, HistoryPoint } from "@/lib/talpha/closing-coach/store";
import { cn, formatNumber } from "../utils";

/*
 * 📒 Sổ tay quản lí → Agent chốt đơn (Sỹ Anh yêu cầu 30/12/2026: "1 Agent độc lập… vai chuyên gia mkt sale chốt đơn để đọc toàn
 * bộ lịch sử chat bot Sỹ Anh chat và đề xuất tối ưu thêm để nâng cao tỉ lệ chốt đơn"). Màn chỉ ĐỌC bản mới nhất
 * (/api/talpha/closing-coach). Số trong phễu do máy đếm (lib/talpha/closing-coach/analyze.ts); nhận định và đề xuất là ý kiến
 * của AI (report.ts), mỗi đề xuất phải kèm hội thoại dẫn chứng mở ra đọc được.
 */
interface Data {
    run: CoachRun | null; history: HistoryPoint[]; notes: Record<string, ConvNote>; applied: Record<string, AppliedMark>;
    running: boolean; progress: string; days: number;
}

const PRIORITY: Record<Priority, { label: string; badge: string }> = {
    cao: { label: "Ưu tiên cao", badge: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" },
    "vừa": { label: "Ưu tiên vừa", badge: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" },
    "thấp": { label: "Ưu tiên thấp", badge: "bg-muted text-muted-foreground" },
};
const clock = (iso: string) => new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" }) : "");
const pct = (a: number, b: number) => (b > 0 ? `${(Math.round((a / b) * 1000) / 10).toLocaleString("vi-VN")}%` : "—");
const card = "rounded-xl border border-border bg-card p-4 shadow-sm";
const ORDER_BY = { sdt: "khớp số điện thoại", pos_fill: "bot đã điền đơn POS", ten: "khớp tên khách và page" } as const;

function Evidence({ conv, note }: { conv: ConvLite; note?: ConvNote }) {
    const [text, setText] = useState<string | null>(null);
    const [state, setState] = useState<"idle" | "loading" | "error">("idle");
    const toggle = async () => {
        if (text != null) { setText(null); return; }
        setState("loading");
        try {
            const r = await fetch(`/api/talpha/closing-coach?code=${encodeURIComponent(conv.code)}`);
            const j = await r.json();
            if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
            setText(String(j.transcript || "")); setState("idle");
        } catch { setState("error"); }
    };
    return (
        <li className="py-2">
            <p className="text-[13px] text-foreground">
                <span className="font-mono text-xs text-muted-foreground">{conv.code}</span> · {conv.page_name} · {day(conv.last_at)} · <span className="font-medium">{OUTCOME_LABELS[conv.outcome]}</span>
                {note?.rot_o && note.rot_o !== "không rớt" && note.rot_o !== "không rõ" ? `, rớt ở bước ${note.rot_o}` : ""}
            </p>
            {note?.ly_do && <p className="mt-0.5 text-[13px] text-muted-foreground">{note.ly_do}{note.loi_bot ? ` Lỗi của bot: ${note.loi_bot}` : ""}</p>}
            {note?.trich && <p className="mt-0.5 break-words border-l-2 border-border pl-2 text-[13px] italic text-foreground">“{note.trich}”</p>}
            {note?.nen_noi && <p className="mt-0.5 break-words text-[13px] text-foreground"><span className="font-semibold">Nên nói:</span> {note.nen_noi}</p>}
            <button onClick={toggle} disabled={state === "loading"} className="mt-1 text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-60">
                {state === "loading" ? "Đang tải…" : text != null ? "Ẩn hội thoại" : state === "error" ? "Không tải được, bấm thử lại" : "Xem cả hội thoại"}
            </button>
            {text != null && <pre className="mt-1.5 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted/50 px-3 py-2 font-sans text-[13px] leading-relaxed text-foreground">{text || "(hội thoại trống)"}</pre>}
        </li>
    );
}

function SuggestionRow({ s, index, applied, busy, convs, notes, onApplied }: {
    s: Suggestion; index: number; applied: AppliedMark | null; busy: boolean; convs: Map<string, ConvLite>; notes: Record<string, ConvNote>; onApplied: () => void;
}) {
    const [open, setOpen] = useState(false);
    const [copied, setCopied] = useState<string | null>(null);
    const copy = async (x: string) => { try { await navigator.clipboard.writeText(x); setCopied(x); setTimeout(() => setCopied(null), 1500); } catch { /* trình duyệt chặn chép */ } };
    const evidence = s.bang_chung.map((c) => convs.get(c)).filter((c): c is ConvLite => !!c);
    return (
        <li className="py-4 first:pt-1">
            <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1 basis-72">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold", PRIORITY[s.uu_tien].badge)}>{PRIORITY[s.uu_tien].label}</span>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">Sửa ở: {s.sua_o}</span>
                    </div>
                    <p className={cn("mt-1.5 text-sm font-semibold text-foreground", applied && "text-muted-foreground line-through")}>{index}. {s.tieu_de}</p>
                    {s.van_de && <p className="mt-1 text-sm text-muted-foreground">{s.van_de}</p>}
                    <p className="mt-1.5 text-sm text-foreground"><span className="font-semibold">Cách sửa:</span> {s.cach_sua}</p>
                    {s.cau_mau.length > 0 && (
                        <ul className="mt-2 space-y-1.5">
                            {s.cau_mau.map((x) => (
                                <li key={x} className="flex items-start gap-2 rounded-lg bg-muted/50 px-3 py-2 text-sm text-foreground">
                                    <span className="min-w-0 flex-1 break-words">{x}</span>
                                    <button onClick={() => copy(x)} aria-label="Chép câu mẫu" className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
                                        {copied === x ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    {s.ky_vong && <p className="mt-1.5 text-sm text-muted-foreground"><span className="font-semibold text-foreground">Làm xong thì:</span> {s.ky_vong}</p>}
                    <button onClick={() => setOpen(!open)} aria-expanded={open} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
                        Dẫn chứng: {evidence.length} hội thoại <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
                    </button>
                    {open && <ul className="mt-1 divide-y divide-border rounded-lg border border-border px-3">{evidence.map((c) => <Evidence key={c.code} conv={c} note={notes[c.code]} />)}</ul>}
                    {applied && <p className="mt-1 text-xs text-muted-foreground">Đã áp dụng {clock(applied.at)}, {applied.by}. Lượt sau AI sẽ soát xem lỗi này còn gặp không.</p>}
                </div>
                <button onClick={onApplied} disabled={busy} className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-border px-2 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50">
                    <Check className="h-3 w-3" />{applied ? "Bỏ dấu" : "Đã áp dụng"}
                </button>
            </div>
        </li>
    );
}

export default function ClosingCoachTab() {
    const [data, setData] = useState<Data | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [note, setNote] = useState<string | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);

    const load = useCallback(async () => {
        try {
            const r = await fetch("/api/talpha/closing-coach");
            const j = await r.json();
            if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
            setData(j as Data); setError(null);
        } catch (e) { setError(String((e as Error)?.message || e)); }
    }, []);
    useEffect(() => { load(); }, [load]);
    // Lượt đọc chạy nền trên máy chủ (lượt đầu vài phút): hỏi lại 5 giây một lần tới khi xong.
    const running = !!data?.running;
    useEffect(() => {
        if (!running) return;
        const t = setInterval(load, 5000);
        return () => clearInterval(t);
    }, [running, load]);

    const post = async (body: object) => {
        setNote(null);
        try {
            const r = await fetch("/api/talpha/closing-coach", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
            const j = await r.json();
            if (!r.ok) setNote(j?.error || `Không làm được (HTTP ${r.status})`);
            else setData(j as Data);
        } catch (e) { setNote(`Không làm được: ${String((e as Error)?.message || e)}`); }
    };
    const toggle = async (s: Suggestion) => { setBusyId(s.id); await post({ action: "applied", id: s.id, applied: !data?.applied[s.id] }); setBusyId(null); };

    if (!data && error) return <ErrorState message={`Không đọc được Agent chốt đơn: ${error}`} onRetry={load} />;
    if (!data) return <TabSkeleton />;

    const r = data.run, m = r?.metrics;
    const convs = new Map((r?.convs || []).map((c) => [c.code, c]));
    const funnel = m ? [
        { label: "Khách có nhắn", n: m.funnel.khach_nhan }, { label: "Được báo giá", n: m.funnel.duoc_bao_gia }, { label: "Nhắn tiếp sau khi biết giá", n: m.funnel.nhan_tiep_sau_gia },
        { label: "Để lại SĐT", n: m.funnel.de_sdt }, { label: "Có đơn POS", n: m.funnel.co_don },
    ] : [];
    const drops = m ? (Object.keys(DROP_LABELS) as DropStage[]).map((k) => ({ k, n: m.drops[k] })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n) : [];
    const outcomes = m ? (Object.keys(OUTCOME_LABELS) as Outcome[]).map((k) => ({ k, n: m.outcomes[k] })).filter((x) => x.n > 0) : [];
    const matched = m ? (Object.keys(ORDER_BY) as (keyof typeof ORDER_BY)[]).filter((k) => m.order_by[k] > 0).map((k) => `${m.order_by[k]} ${ORDER_BY[k]}`) : [];
    // Lượt gần nhất của một ngày trước đó — để thấy số có nhúc nhích sau khi sửa không.
    const before = r ? data.history.find((h) => h.at.slice(0, 10) < r.at.slice(0, 10)) : undefined;
    const th = "px-3 py-2 text-right font-medium", td = "px-3 py-2 text-right tabular-nums";

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground">Agent chốt đơn</h2>
                    <p className="mt-0.5 text-sm text-muted-foreground">Mỗi sáng 08:20 đọc lại mọi hội thoại Chatbot Sỹ Anh đã chat trong {data.days} ngày, tìm chỗ khách rớt rồi đề xuất cách sửa. Chỉ đọc, không tự nhắn khách, không tự sửa kịch bản.</p>
                    {r && <p className="mt-0.5 text-xs text-muted-foreground">Đọc lúc {clock(r.at)}, do {r.by || "?"} chạy{r.ai_read ? `, AI đọc mới ${r.ai_read} hội thoại` : ""}</p>}
                </div>
                <button onClick={() => post({ action: "run", wait: false })} disabled={running} className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground shadow-sm hover:bg-muted disabled:opacity-60">
                    <RefreshCw className={cn("h-4 w-4", running && "animate-spin")} />{running ? (data.progress || "Đang đọc") + "…" : r ? "Đọc lại ngay" : "Đọc lần đầu"}
                </button>
            </div>
            {note && <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">{note}</div>}
            {r?.note && <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">{r.note}</div>}
            {!r && <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">{running ? "Đang đọc lịch sử chat lần đầu, mất vài phút. Màn tự cập nhật khi xong." : "Chưa đọc lượt nào. Bấm “Đọc lần đầu”, mất vài phút."}</div>}

            {r && m && (
                <>
                    <section className={card}>
                        <h3 className="text-sm font-semibold text-foreground">Phễu chốt đơn của bot</h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            {formatNumber(m.convs)} hội thoại{m.from ? `, từ ${day(m.from)} tới ${day(m.to)}` : ""}. {m.open > 0 ? `${formatNumber(m.open)} hội thoại còn đang chat nên chưa tính; ` : ""}phễu tính trên {formatNumber(m.closed)} hội thoại đã kết thúc. Số do máy đếm.
                        </p>
                        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                            {funnel.map((f, i) => (
                                <div key={f.label} className="rounded-lg bg-muted/50 px-3 py-2">
                                    <p className="text-xs text-muted-foreground">{i + 1}. {f.label}</p>
                                    <p className="mt-0.5 text-xl font-semibold tabular-nums text-foreground">{formatNumber(f.n)}</p>
                                    <p className="text-xs tabular-nums text-muted-foreground">{pct(f.n, m.closed)} hội thoại</p>
                                </div>
                            ))}
                        </div>
                        {before && <p className="mt-2 text-xs text-muted-foreground">Lượt {clock(before.at)}: {formatNumber(before.closed)} hội thoại đã kết thúc, {formatNumber(before.phone)} để SĐT, {formatNumber(before.orders)} có đơn.</p>}
                        <div className="mt-3 grid gap-x-8 gap-y-3 text-sm md:grid-cols-2">
                            <div>
                                <p className="font-semibold text-foreground">Khách rớt ở đâu</p>
                                <ul className="mt-1 space-y-0.5">{drops.map((d) => <li key={d.k} className="flex justify-between gap-3"><span className="text-muted-foreground">{DROP_LABELS[d.k]}</span><span className="tabular-nums text-foreground">{formatNumber(d.n)}</span></li>)}</ul>
                            </div>
                            <div>
                                <p className="font-semibold text-foreground">Kết cục</p>
                                <ul className="mt-1 space-y-0.5">{outcomes.map((o) => <li key={o.k} className="flex justify-between gap-3"><span className="text-muted-foreground">{OUTCOME_LABELS[o.k]}</span><span className="tabular-nums text-foreground">{formatNumber(o.n)}</span></li>)}</ul>
                            </div>
                        </div>
                        <p className="mt-3 text-xs text-muted-foreground">
                            “Có đơn POS” = hội thoại nối được với một đơn{matched.length ? ` (${matched.join(", ")})` : ""}. Khách đặt qua landing page bằng số khác số đã nhắn thì máy không nối được, nên số có đơn thật có thể cao hơn.
                            {m.repeated_convs > 0 ? ` ${formatNumber(m.repeated_convs)} hội thoại page gửi lặp cùng một câu dài.` : ""}{m.slow_convs > 0 ? ` ${formatNumber(m.slow_convs)} hội thoại có lần để khách chờ lâu.` : ""}
                        </p>
                    </section>

                    {(r.report.nhan_dinh || r.report.diem_manh.length > 0) && (
                        <section className={card}>
                            <h3 className="text-sm font-semibold text-foreground">Nhận định của chuyên gia</h3>
                            {r.report.nhan_dinh && <p className="mt-2 text-sm leading-relaxed text-foreground">{r.report.nhan_dinh}</p>}
                            {r.report.diem_manh.length > 0 && (
                                <>
                                    <p className="mt-3 text-sm font-semibold text-foreground">Đang làm tốt, nên giữ</p>
                                    <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-foreground">{r.report.diem_manh.map((x) => <li key={x}>{x}</li>)}</ul>
                                </>
                            )}
                            <p className="mt-3 text-xs text-muted-foreground">Đoạn này AI viết sau khi đọc các hội thoại, là ý kiến tham khảo. Con số đáng tin là số ở khung phễu phía trên.</p>
                        </section>
                    )}

                    <section className={card}>
                        <h3 className="text-sm font-semibold text-foreground">Đề xuất để tăng tỷ lệ chốt <span className="font-normal text-muted-foreground">({r.report.de_xuat.length})</span></h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">{r.report.source === "ai" ? "AI viết, mỗi đề xuất kèm hội thoại dẫn chứng để mở ra đối chiếu. Câu trích và câu mẫu là chữ của AI, máy không soát: đọc lại giá và con số trước khi đưa vào kịch bản." : "Bản máy tự dựng từ số đếm (AI chưa viết được)."}</p>
                        {r.report.de_xuat.length === 0
                            ? <p className="mt-3 text-sm text-muted-foreground">Chưa có đề xuất nào.</p>
                            : <ul className="mt-2 divide-y divide-border">{r.report.de_xuat.map((s, i) => <SuggestionRow key={s.id} s={s} index={i + 1} applied={data.applied[s.id]?.title === s.tieu_de ? data.applied[s.id] : null} busy={busyId === s.id} convs={convs} notes={data.notes} onApplied={() => toggle(s)} />)}</ul>}
                    </section>

                    {m.pages.length > 0 && (
                        <section className={card}>
                            <h3 className="text-sm font-semibold text-foreground">Theo từng page</h3>
                            <div className="mt-3 overflow-x-auto">
                                <table className="w-full min-w-[640px] text-sm">
                                    <thead className="border-b border-border text-xs text-muted-foreground">
                                        <tr><th className="px-3 py-2 text-left font-medium">Page</th><th className={th}>Hội thoại</th><th className={th}>Để SĐT</th><th className={th}>Có đơn</th><th className={th}>Tỷ lệ chốt</th><th className={th}>Im sau báo giá</th><th className={th}>Hỏi không ai trả lời</th></tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {m.pages.map((p) => (
                                            <tr key={p.page_id}>
                                                <td className="whitespace-nowrap px-3 py-2 font-medium text-foreground">{p.page_name}{p.market ? <span className="font-normal text-muted-foreground"> · {p.market}</span> : null}</td>
                                                <td className={td}>{formatNumber(p.convs)}</td><td className={td}>{formatNumber(p.phone)}</td><td className={td}>{formatNumber(p.orders)}</td>
                                                <td className={td}>{pct(p.orders, p.closed)}</td><td className={td}>{formatNumber(p.silent_after_price)}</td><td className={td}>{formatNumber(p.unanswered)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </section>
                    )}
                </>
            )}
        </div>
    );
}
