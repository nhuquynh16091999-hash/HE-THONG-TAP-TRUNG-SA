"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Compass, ListChecks, RefreshCw, Target, ThumbsDown, ThumbsUp } from "lucide-react";
import TabSkeleton, { ErrorState } from "@/components/ui/tab-skeleton";
import { cn } from "../utils";
import { TAB_INFO } from "../nav-config";

/*
 * 📒 Sổ tay quản lí → Quân sư AI (Sỹ Anh yêu cầu 22/12/2026: "làm quân sư… đưa ra các định hướng, kế hoạch phát triển, nhiệm vụ hằng
 * ngày để tham khảo"). Mỗi sáng 07:50 AI đọc số các màn + cảnh báo rủi ro đang mở rồi lập MỘT bản tham mưu; màn này chỉ ĐỌC
 * bản đó (/api/talpha/advisor) và cho tích việc đã làm. Gom số, lời nhắc AI, bản dự phòng: lib/talpha/advisor/.
 * Đây là ý kiến THAM KHẢO — số gốc luôn ở các màn, mỗi việc có nút mở đúng màn để tự soát.
 */

interface Task { id: string; viec: string; vi_sao: string; ai_lam: string; nuoc: string | null; man: string | null }
interface Brief {
    id: number; brief_date: string; created_at: string; triggered_by: string; source: string; model: string | null; note: string;
    content: {
        nhan_dinh: string; diem_sang: string[]; diem_yeu: string[];
        dinh_huong: { tieu_de: string; vi_sao: string; cach_lam: string }[];
        ke_hoach: { ky: string; muc_tieu: string; buoc: string[]; thuoc_do: string }[];
        viec_hom_nay: Task[];
    };
    task_state: Record<string, { done_at: string; by: string }>;
}
interface Data { brief: Brief | null; dates: string[]; generating: boolean; markets: { code: string; display: string }[] }

const clock = (iso: string) => {
    const t = Date.parse(iso || "");
    return Number.isNaN(t) ? "" : new Date(t).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
};
const dayLabel = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

function Section({ icon, title, hint, children }: { icon: React.ReactNode; title: string; hint?: string; children: React.ReactNode }) {
    return (
        <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">{icon}{title}</h3>
                {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
            </div>
            {children}
        </section>
    );
}

export default function AdvisorTab() {
    const [data, setData] = useState<Data | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [date, setDate] = useState<string | null>(null);
    const [working, setWorking] = useState(false);
    const [note, setNote] = useState<string | null>(null);
    const [busyTask, setBusyTask] = useState<string | null>(null);

    const load = useCallback(async (d: string | null) => {
        try {
            const r = await fetch(`/api/talpha/advisor${d ? `?date=${d}` : ""}`);
            const j = await r.json();
            if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
            setData(j as Data);
            setError(null);
        } catch (e) {
            setError(String((e as Error)?.message || e));
        }
    }, []);
    useEffect(() => { load(date); }, [load, date]);

    const generate = async () => {
        setWorking(true);
        setNote(null);
        try {
            const r = await fetch("/api/talpha/advisor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "generate" }) });
            const j = await r.json();
            if (!r.ok || !j?.brief) setNote(j?.error || `Không lập được (HTTP ${r.status})`);
            else { setDate(null); setData(j as Data); }
        } catch (e) {
            setNote(`Không lập được: ${String((e as Error)?.message || e)}`);
        } finally {
            setWorking(false);
        }
    };

    const toggle = async (b: Brief, t: Task) => {
        const done = !b.task_state?.[t.id];
        setBusyTask(t.id);
        try {
            const r = await fetch("/api/talpha/advisor", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "task", id: b.id, task_id: t.id, done }),
            });
            const j = await r.json();
            if (!r.ok || !j?.brief) setNote(j?.error || `Không ghi được (HTTP ${r.status})`);
            else setData((prev) => (prev ? { ...prev, brief: j.brief } : prev));
        } catch (e) {
            setNote(`Không ghi được: ${String((e as Error)?.message || e)}`);
        } finally {
            setBusyTask(null);
        }
    };

    if (!data && error) return <ErrorState message={`Không đọc được bản tham mưu: ${error}`} onRetry={() => load(date)} />;
    if (!data) return <TabSkeleton />;

    const b = data.brief;
    const busy = working || data.generating;
    const marketName = (code: string | null) => data.markets.find((m) => m.code === code)?.display || code;
    const tasks = b?.content.viec_hom_nay || [];
    const doneCount = tasks.filter((t) => b?.task_state?.[t.id]).length;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground">Quân sư AI</h2>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                        Mỗi sáng 07:50 AI đọc số các màn và cảnh báo đang mở, đưa nhận định, định hướng, kế hoạch và việc nên làm hôm nay. Ý kiến để tham khảo — số gốc ở các màn.
                    </p>
                    {b && (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            Bản ngày {dayLabel(b.brief_date)}, lập lúc {clock(b.created_at)} bởi {b.triggered_by || "?"} ·{" "}
                            {b.source === "ai" ? `AI${b.model ? ` (${b.model})` : ""}` : "bản dự phòng dựng bằng luật, không qua AI"}
                        </p>
                    )}
                </div>
                <button
                    onClick={generate} disabled={busy}
                    className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium text-foreground shadow-sm transition-colors hover:bg-muted disabled:opacity-60"
                >
                    <RefreshCw className={cn("h-4 w-4", busy && "animate-spin")} />
                    {busy ? "Đang lập (1–3 phút)…" : b ? "Lập lại bằng số mới nhất" : "Lập bản đầu tiên"}
                </button>
            </div>

            {note && <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">{note}</div>}
            {b?.note && <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">{b.note}</div>}

            {data.dates.length > 1 && (
                <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-muted/40 p-1">
                    {data.dates.slice(0, 14).map((d) => (
                        <button
                            key={d} onClick={() => setDate(d)}
                            className={cn("shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium tabular-nums transition-all", b?.brief_date === d ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
                        >
                            {dayLabel(d)}
                        </button>
                    ))}
                </div>
            )}

            {!b && (
                <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
                    Chưa có bản tham mưu nào. Bấm “Lập bản đầu tiên” — máy đọc số các màn rồi hỏi AI, mất 1–3 phút.
                </div>
            )}

            {b && (
                <>
                    <Section icon={<Compass className="h-4 w-4 text-orange-500" />} title="Nhận định">
                        <p className="text-sm leading-relaxed text-foreground">{b.content.nhan_dinh}</p>
                        {(b.content.diem_sang.length > 0 || b.content.diem_yeu.length > 0) && (
                            <div className="mt-3 grid gap-3 md:grid-cols-2">
                                {b.content.diem_sang.length > 0 && (
                                    <div className="rounded-lg bg-emerald-50 p-3 dark:bg-emerald-500/10">
                                        <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"><ThumbsUp className="h-3.5 w-3.5" /> Đang tốt</div>
                                        <ul className="space-y-1.5 text-sm text-foreground">{b.content.diem_sang.map((x, i) => <li key={i}>{x}</li>)}</ul>
                                    </div>
                                )}
                                {b.content.diem_yeu.length > 0 && (
                                    <div className="rounded-lg bg-rose-50 p-3 dark:bg-rose-500/10">
                                        <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300"><ThumbsDown className="h-3.5 w-3.5" /> Đang kéo lãi xuống</div>
                                        <ul className="space-y-1.5 text-sm text-foreground">{b.content.diem_yeu.map((x, i) => <li key={i}>{x}</li>)}</ul>
                                    </div>
                                )}
                            </div>
                        )}
                    </Section>

                    {tasks.length > 0 && (
                        <Section icon={<ListChecks className="h-4 w-4 text-orange-500" />} title="Việc hôm nay" hint={`${doneCount}/${tasks.length} đã xong · xếp theo mức quan trọng`}>
                            <ul className="divide-y divide-border">
                                {tasks.map((t) => {
                                    const done = b.task_state?.[t.id];
                                    const info = t.man ? TAB_INFO[t.man] : null;
                                    return (
                                        <li key={t.id} className="flex items-start gap-3 py-2.5">
                                            <button
                                                onClick={() => toggle(b, t)} disabled={busyTask === t.id} aria-label={done ? "Bỏ tích" : "Tích đã xong"}
                                                className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors disabled:opacity-50",
                                                    done ? "border-emerald-600 bg-emerald-600 text-white" : "border-border bg-card hover:border-foreground")}
                                            >
                                                {done && <Check className="h-3.5 w-3.5" />}
                                            </button>
                                            <div className="min-w-0 flex-1">
                                                <div className={cn("text-sm font-medium text-foreground", done && "text-muted-foreground line-through")}>{t.viec}</div>
                                                {t.vi_sao && <div className="mt-0.5 text-xs text-muted-foreground">{t.vi_sao}</div>}
                                                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                                                    <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">{t.ai_lam}</span>
                                                    {t.nuoc && <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">{marketName(t.nuoc)}</span>}
                                                    {done && <span className="text-muted-foreground">xong {clock(done.done_at)} · {done.by}</span>}
                                                </div>
                                            </div>
                                            {info && (
                                                <Link
                                                    href={`/talpha/${info.slug}${t.nuoc ? `?market=${t.nuoc}` : ""}`}
                                                    className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-border px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                                                >
                                                    {info.label} <ArrowUpRight className="h-3 w-3" />
                                                </Link>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        </Section>
                    )}

                    {b.content.dinh_huong.length > 0 && (
                        <Section icon={<Compass className="h-4 w-4 text-orange-500" />} title="Định hướng">
                            <div className="grid gap-3 md:grid-cols-2">
                                {b.content.dinh_huong.map((d, i) => (
                                    <div key={i} className="rounded-lg border border-border p-3">
                                        <div className="text-sm font-semibold text-foreground">{i + 1}. {d.tieu_de}</div>
                                        {d.vi_sao && <p className="mt-1.5 text-sm text-foreground"><span className="text-xs font-semibold text-muted-foreground">Vì sao: </span>{d.vi_sao}</p>}
                                        {d.cach_lam && <p className="mt-1.5 text-sm text-foreground"><span className="text-xs font-semibold text-muted-foreground">Cách làm: </span>{d.cach_lam}</p>}
                                    </div>
                                ))}
                            </div>
                        </Section>
                    )}

                    {b.content.ke_hoach.length > 0 && (
                        <Section icon={<Target className="h-4 w-4 text-orange-500" />} title="Kế hoạch phát triển">
                            <div className="grid gap-3 md:grid-cols-2">
                                {b.content.ke_hoach.map((p, i) => (
                                    <div key={i} className="rounded-lg border border-border p-3">
                                        <div className="text-xs font-semibold uppercase tracking-wide text-orange-600 dark:text-orange-400">{p.ky}</div>
                                        {p.muc_tieu && <div className="mt-1 text-sm font-semibold text-foreground">{p.muc_tieu}</div>}
                                        {p.buoc.length > 0 && <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-foreground">{p.buoc.map((s, j) => <li key={j}>{s}</li>)}</ol>}
                                        {p.thuoc_do && <p className="mt-2 text-xs text-muted-foreground"><span className="font-semibold">Thước đo: </span>{p.thuoc_do}</p>}
                                    </div>
                                ))}
                            </div>
                        </Section>
                    )}
                </>
            )}
        </div>
    );
}
