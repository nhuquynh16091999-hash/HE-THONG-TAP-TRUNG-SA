"use client";

// 🧠 AI Chatbot → Khách hẹn (21/12/2026 — Tuân: "tháng sau mới mua, hỏi thông tin xong thì log lại link page, tên fb, thông tin đặt hàng …
// để sau này lên lại đơn, sắp xếp thời gian sát nhất để lên đơn nhé, danh sách cho phép xoá, chỉ cần có sđt là log lại được rồi").
// AI ghi khi khách hẹn mua sau và đã có SĐT (router.ts → ai_reservations); Sale lên đơn đúng ngày rồi xoá dòng (xoá hẳn).
// Nguồn: /api/talpha/ai-chatbot/reservations.
import { useMemo, useState } from "react";
import { Copy, ExternalLink, RefreshCw, Trash2 } from "lucide-react";
import { api, Card, Empty, ErrorBox, Loading, Pill, fmtTime, inputCls, btnCls, useApi, useFlash } from "./shared";

type Row = {
    id: number; page_id: string; conversation_id: string; market: string | null; page_name: string | null; customer_name: string | null;
    phone: string | null; contact_name: string | null; address: string | null; items: string | null; wanted: string | null;
    order_date: string | null; product: string | null; created_at: string; updated_at: string;
};
type Resp = { rows: Row[]; pancake_url_template: string | null };

const DAY = 86_400_000;
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").toLowerCase();

/** Ngày lên đơn → nhãn theo hôm nay (giờ máy người xem). */
function dueOf(date: string | null): { label: string; tone: "red" | "amber" | "blue" | "slate" } {
    if (!date) return { label: "Chưa hẹn ngày", tone: "slate" };
    const now = new Date();
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const d = Math.round((Date.parse(`${date}T00:00:00Z`) - today) / DAY);
    if (d < 0) return { label: `Quá ${-d} ngày`, tone: "red" };
    if (d === 0) return { label: "Hôm nay", tone: "amber" };
    if (d === 1) return { label: "Ngày mai", tone: "amber" };
    return { label: `Còn ${d} ngày`, tone: "blue" };
}
const dmy = (date: string | null) => (date ? date.split("-").reverse().join("/") : "—");

export default function AiReservationsTab() {
    const { data, error, loading, reload, setData } = useApi<Resp>("/api/talpha/ai-chatbot/reservations");
    const [q, setQ] = useState("");
    const flash = useFlash();

    const rows = useMemo(() => {
        const all = data?.rows || [];
        const k = fold(q.trim());
        if (!k) return all;
        return all.filter((r) => fold([r.customer_name, r.contact_name, r.phone, r.page_name, r.address, r.items, r.product].filter(Boolean).join(" ")).includes(k));
    }, [data, q]);

    if (error) return <ErrorBox>{error}</ErrorBox>;
    if (!data) return <Loading />;

    const chatUrl = (r: Row) => data.pancake_url_template
        ? data.pancake_url_template.replace("{page_id}", encodeURIComponent(r.page_id)).replace("{conversation_id}", encodeURIComponent(r.conversation_id))
        : null;
    const copy = async (text: string) => {
        try { await navigator.clipboard.writeText(text); flash.ok(`Đã chép ${text}`); } catch (e) { flash.err(e); }
    };
    const remove = async (r: Row) => {
        if (!window.confirm(`Xoá hẳn khách ${r.customer_name || r.contact_name || r.phone || ""}? Không khôi phục được.`)) return;
        try {
            await api(`/api/talpha/ai-chatbot/reservations?id=${r.id}`, { method: "DELETE" });
            setData((d) => (d ? { ...d, rows: d.rows.filter((x) => x.id !== r.id) } : d));
            flash.ok("Đã xoá");
        } catch (e) { flash.err(e); }
    };
    const due = (data.rows || []).filter((r) => r.order_date && dueOf(r.order_date).tone !== "blue").length;
    const noPhone = (data.rows || []).filter((r) => !r.phone).length;

    return (
        <div className="space-y-4">
            {flash.node}
            <Card
                title={<span>Khách hẹn mua sau <span className="text-muted-foreground">· {data.rows.length} khách{due ? ` · ${due} tới / quá ngày lên đơn` : ""}{noPhone ? ` · ${noPhone} chưa có SĐT` : ""}</span></span>}
                actions={
                    <div className="flex items-center gap-2">
                        <input className={`${inputCls} w-56`} placeholder="Tìm tên, SĐT, page…" value={q} onChange={(e) => setQ(e.target.value)} />
                        <button type="button" className={btnCls} onClick={() => reload()} disabled={loading} title="Tải lại">
                            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                        </button>
                    </div>
                }
            >
                <p className="mb-3 text-xs text-muted-foreground">
                    AI tự ghi khi khách hẹn mua sau (chưa có SĐT cũng ghi — AI sẽ cố xin); lượt sau AI bổ sung SĐT, tên, địa chỉ, số lượng, ngày. Xếp theo ngày lên đơn gần nhất
                    (quá hạn lên đầu, chưa hẹn ngày xuống cuối). Lên đơn xong thì xoá — xoá là mất hẳn.
                </p>
                {!rows.length ? <Empty>{q ? "Không có khách khớp ô tìm." : "Chưa có khách hẹn mua sau."}</Empty> : (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[960px] text-sm">
                            <thead>
                                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                                    <th className="py-2 pr-3">Ngày lên đơn</th>
                                    <th className="py-2 pr-3">Khách</th>
                                    <th className="py-2 pr-3">SĐT</th>
                                    <th className="py-2 pr-3">Thông tin đặt hàng</th>
                                    <th className="py-2 pr-3">Page</th>
                                    <th className="py-2 pr-3">Ghi lúc</th>
                                    <th className="py-2" />
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((r) => {
                                    const d = dueOf(r.order_date);
                                    const chat = chatUrl(r);
                                    return (
                                        <tr key={r.id} className="border-b border-border/60 align-top">
                                            <td className="py-2 pr-3 whitespace-nowrap">
                                                <div className="font-medium">{dmy(r.order_date)}</div>
                                                <Pill tone={d.tone}>{d.label}</Pill>
                                                {r.wanted && <div className="mt-1 max-w-[160px] whitespace-normal text-xs text-muted-foreground">Khách nói: “{r.wanted}”</div>}
                                            </td>
                                            <td className="py-2 pr-3">
                                                <div className="font-medium">{r.customer_name || "—"}</div>
                                                {chat && (
                                                    <a className="inline-flex items-center gap-1 text-xs text-orange-600 hover:underline" href={chat} target="_blank" rel="noreferrer">
                                                        Mở hội thoại <ExternalLink className="h-3 w-3" />
                                                    </a>
                                                )}
                                            </td>
                                            <td className="py-2 pr-3 whitespace-nowrap">
                                                {r.phone ? (
                                                    <button type="button" className="inline-flex items-center gap-1 font-mono hover:text-orange-600" onClick={() => copy(r.phone!)} title="Chép SĐT">
                                                        {r.phone} <Copy className="h-3 w-3" />
                                                    </button>
                                                ) : <Pill tone="amber">Chưa có SĐT</Pill>}
                                            </td>
                                            <td className="py-2 pr-3">
                                                <div className="space-y-0.5 text-xs">
                                                    {r.contact_name && <div><span className="text-muted-foreground">Tên: </span>{r.contact_name}</div>}
                                                    {r.address && <div><span className="text-muted-foreground">Địa chỉ: </span>{r.address}</div>}
                                                    {r.items && <div><span className="text-muted-foreground">Lấy: </span>{r.items}</div>}
                                                    {r.product && <div><span className="text-muted-foreground">Sản phẩm: </span>{r.product}</div>}
                                                    {!r.contact_name && !r.address && !r.items && <div className="text-muted-foreground">Chưa có thông tin — xem hội thoại</div>}
                                                </div>
                                            </td>
                                            <td className="py-2 pr-3">
                                                <a className="inline-flex items-center gap-1 hover:underline" href={`https://www.facebook.com/${encodeURIComponent(r.page_id)}`} target="_blank" rel="noreferrer">
                                                    {r.page_name || r.page_id} <ExternalLink className="h-3 w-3" />
                                                </a>
                                                {r.market && <div className="text-xs text-muted-foreground">{r.market}</div>}
                                            </td>
                                            <td className="py-2 pr-3 whitespace-nowrap text-xs text-muted-foreground">{fmtTime(r.updated_at)}</td>
                                            <td className="py-2 text-right">
                                                <button type="button" className={btnCls} onClick={() => remove(r)} title="Xoá hẳn">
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
