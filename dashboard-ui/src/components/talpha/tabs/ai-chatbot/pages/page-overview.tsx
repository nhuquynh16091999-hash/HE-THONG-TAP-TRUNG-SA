"use client";

// Cài đặt theo page → Tổng quan: trạng thái, token page (bản che + xem + chép + dán tay), lượt AI 7 ngày, kiến thức theo loại.
import { useState } from "react";
import { Check, Copy, Eye, EyeOff, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import SearchableSelect from "@/components/ui/searchable-select";
import { ActionButton, Card, Stat, api, fmtTime, inputCls } from "../shared";
import { KIND_LABELS, type PageItem } from "./types";

/** Token page: bản che + con mắt (lấy token thật khi bấm — máy chủ ghi log ai xem) + chép. Tải lại trang là che. */
export function PageTokenReveal({ pageId, masked }: { pageId: string; masked: string }) {
    const [token, setToken] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [copied, setCopied] = useState(false);
    const toggle = async () => {
        if (token !== null) { setToken(null); setCopied(false); return; }
        setLoading(true); setError("");
        try {
            const r = await api<{ token: string }>("/api/talpha/ai-chatbot/pages", { json: { action: "reveal_token", page_id: pageId } });
            setToken(r.token || "");
            if (!r.token) setError("Chưa có token");
        } catch (e) { setError(e instanceof Error ? e.message : "Không xem được token"); }
        finally { setLoading(false); }
    };
    const copy = async () => {
        if (!token) return;
        try { await navigator.clipboard.writeText(token); setCopied(true); setTimeout(() => setCopied(false), 1500); }
        catch { setError("Trình duyệt không cho chép — bôi đen để chép"); }
    };
    const iconBtn = "shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-50";
    return (
        <span className="block">
            <span className="inline-flex max-w-full items-center gap-1">
                <span className={cn("font-mono text-xs", token ? "break-all text-foreground" : "text-muted-foreground")}>{token || masked}</span>
                <button type="button" onClick={toggle} disabled={loading} className={iconBtn}
                    aria-label={token !== null ? "Che token" : "Xem token"} title={token !== null ? "Che token" : "Xem token (máy chủ ghi lại ai xem)"}>
                    {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : token !== null ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
                {!!token && (
                    <button type="button" onClick={copy} className={iconBtn} aria-label="Chép token" title="Chép token">
                        {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                )}
            </span>
            {error && <span className="block text-[11px] text-rose-500">{error}</span>}
        </span>
    );
}

/** Ô "Nước" của page: tự gán theo tên camp quảng cáo, hoặc chọn tay (thắng luật tự gán — camp đặt tên lệch quy ước vẫn gán được). */
function PageMarketPicker({ page, codes, onChanged, flash }: {
    page: PageItem; codes: { code: string; name: string }[]; onChanged: () => void; flash: { ok: (t: string) => void; err: (e: unknown) => void };
}) {
    const [saving, setSaving] = useState(false);
    const AUTO = "__auto__";
    const options = [
        { value: AUTO, label: "Tự gán theo tên camp quảng cáo", hint: !page.market_manual && page.market ? `đang: ${page.market}` : undefined },
        ...codes.map((c) => ({ value: c.code, label: `${c.code} — ${c.name}` })),
    ];
    const save = async (v: string) => {
        const market = v === AUTO ? null : v;
        if (market === (page.market_manual ? page.market : null)) return;
        setSaving(true);
        try {
            const r = await api<{ inbox_sync_queued?: boolean }>("/api/talpha/ai-chatbot/pages", { json: { action: "set_market", page_id: page.page_id, market } });
            flash.ok(market ? `Đã gán nước ${market} cho page` : `Đã chuyển về tự gán theo tên camp${r.inbox_sync_queued ? " — máy đang kéo lại hộp thư để gán" : ""}`);
            onChanged();
        } catch (e) { flash.err(e); }
        finally { setSaving(false); }
    };
    return (
        <span className="flex flex-wrap items-center gap-2">
            <SearchableSelect ariaLabel="Nước của page" className="w-64" placeholder="Chọn nước" searchPlaceholder="Tìm nước…"
                options={options} value={page.market_manual ? page.market || AUTO : AUTO} onChange={save} disabled={saving} />
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        </span>
    );
}

export function PageOverview({ page, canToken, marketCodes, onChanged, flash }: {
    page: PageItem; canToken: boolean; marketCodes: { code: string; name: string }[]; onChanged: () => void;
    flash: { ok: (t: string) => void; err: (e: unknown) => void };
}) {
    const [pasting, setPasting] = useState(false);
    const [token, setToken] = useState("");
    const r7 = page.runs7 || { received: 0, answered: 0, shadow: 0, escalated: 0, skipped: 0, error: 0 };
    const kinds = Object.entries(page.kb_by_kind || {}).sort((a, b) => b[1] - a[1]);
    const saveToken = async () => {
        try {
            await api("/api/talpha/ai-chatbot/pages", { json: { action: "save_token", page_id: page.page_id, token: token.trim() } });
            flash.ok("Đã lưu token page"); setPasting(false); setToken(""); onChanged();
        } catch (e) { flash.err(e); }
    };
    return (
        <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                <Stat label="Tin khách 7 ngày" value={r7.received} />
                <Stat label="AI trả lời" value={r7.answered} tone="green" />
                <Stat label="Thử (không gửi)" value={r7.shadow} tone="blue" />
                <Stat label="Chuyển Sale" value={r7.escalated} tone="amber" />
                <Stat label="Bỏ qua / lỗi" value={r7.skipped + r7.error} hint={page.last_run_at ? `gần nhất ${fmtTime(page.last_run_at)}` : undefined} />
            </div>
            <Card title="Kết nối">
                <dl className="grid gap-x-4 gap-y-2 text-sm md:grid-cols-[160px_1fr]">
                    <dt className="text-muted-foreground">Mã page</dt><dd className="font-mono text-xs">{page.page_id}{page.platform ? ` · ${page.platform}` : ""}</dd>
                    <dt className="text-muted-foreground">Nước</dt>
                    <dd>
                        {canToken && marketCodes.length ? <PageMarketPicker page={page} codes={marketCodes} onChanged={onChanged} flash={flash} />
                            : <span>{page.market || "—"}</span>}
                        {!page.market ? (
                            <span className="mt-1 block text-xs text-amber-600 dark:text-amber-400">Chưa gán nước — AI chỉ dùng kiến thức chung + của page (chưa có sản phẩm POS, luật lên đơn theo nước), leader chưa thấy page. Nước tự gán theo tên camp quảng cáo (NƯỚC/MARKETER/…/TÊN TRANG/…); camp đặt tên lệch quy ước thì chọn tay ở đây.</span>
                        ) : (
                            <span className="mt-1 block text-xs text-muted-foreground">{page.market_manual ? "Chọn tay — thắng luật tự gán theo tên camp." : "Tự gán theo tên camp quảng cáo / đuôi tên page."} Nước quyết định sản phẩm POS, luật SĐT / địa chỉ khi lên đơn, giờ địa phương của AI và leader nào thấy page.</span>
                        )}
                    </dd>
                    <dt className="text-muted-foreground">Token page</dt>
                    <dd>
                        {page.has_page_token
                            ? (canToken ? <PageTokenReveal pageId={page.page_id} masked={page.page_token_masked || "••••"} /> : <span className="font-mono text-xs">{page.page_token_masked}</span>)
                            : <span className="text-amber-600 dark:text-amber-400">Chưa có — máy tự đọc mỗi 30 phút từ tài khoản Pancake là admin của page; chưa có thì AI chỉ chạy thử (không gửi được).</span>}
                        {canToken && (pasting ? (
                            <span className="mt-1 flex gap-1"><input type="password" className={cn(inputCls, "max-w-xs")} value={token} onChange={(e) => setToken(e.target.value)} placeholder="page_access_token" />
                                <ActionButton primary onClick={saveToken} disabled={token.trim().length < 10}>Thử + lưu</ActionButton>
                                <button type="button" className="text-xs underline" onClick={() => setPasting(false)}>Huỷ</button></span>
                        ) : <button type="button" className="ml-1 text-[11px] text-muted-foreground underline" onClick={() => setPasting(true)}>dán tay</button>)}
                    </dd>
                    <dt className="text-muted-foreground">Quét tin gần nhất</dt><dd>{page.last_poll_at ? fmtTime(page.last_poll_at) : "—"}</dd>
                    <dt className="text-muted-foreground">Chọn lúc</dt><dd>{page.selected_at ? `${fmtTime(page.selected_at)}${page.selected_by ? ` · ${page.selected_by}` : ""}` : "—"}</dd>
                </dl>
                {page.health_detail && <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">Lỗi gần nhất: {page.health_detail}</p>}
            </Card>
            <Card title={`Kiến thức riêng của page (${page.kb_total || 0} mục đang bật)`}>
                {kinds.length ? (
                    <div className="flex flex-wrap gap-2 text-sm">{kinds.map(([k, n]) => <span key={k} className="rounded-lg bg-muted px-2 py-1">{KIND_LABELS[k] || k}: <b>{n}</b></span>)}</div>
                ) : <p className="text-sm text-muted-foreground">Chưa có — vào tab <b>Kiến thức</b> để tải trả lời nhanh Pancake hoặc thêm sản phẩm, chính sách, FAQ…</p>}
                <p className="mt-2 text-xs text-muted-foreground">Trả lời nhanh Pancake: {page.qr_active || 0} câu đang dùng{page.qr_last_upload_at ? ` · tải ${fmtTime(page.qr_last_upload_at)}` : ""} · tự học từ tin nhắn: {page.chat_kb || 0} mục.
                    Ngoài ra page dùng chung kiến thức theo nước {page.market || "(chưa gán)"} + kiến thức chung.</p>
            </Card>
        </div>
    );
}
