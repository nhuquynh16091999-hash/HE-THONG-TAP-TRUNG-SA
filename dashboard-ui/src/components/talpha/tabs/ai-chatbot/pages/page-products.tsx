"use client";

// Cài đặt theo page → Sản phẩm & camp (21/12/2026 — gọn màn page, user: "rườm rà, khó dùng"): món mặc định của page + AI chào hàng
// tin đầu (lưu ngay khi đổi — action save_product, không đụng phần cài đặt khác) và các camp chạy về page này (camp-list.tsx —
// chọn món là lưu). Camp nhận theo tên page ghi trong tên camp (camp-match.ts → pageOfCamp); camp nhắn tin cùng nước mà tên không
// chỉ ra page nào nằm trong dòng gập "Camp nhắn tin chưa nhận ra page" (campUnmatched) — thay màn Camp → Sản phẩm riêng.
// Nút "Tải camp mới" (25/12/2026 — Tuân: camp vừa lên không thấy trong màn): hỏi Meta camp nhắn tin đang bật ngay lúc bấm
// (POST /api/talpha/ai-camps) — camp chưa chạy / chưa có khách cũng hiện để chọn món trước.
import { useEffect, useState } from "react";
import { Check, Loader2, RefreshCw } from "lucide-react";
import SearchableSelect from "@/components/ui/searchable-select";
import { Card, Empty, ErrorBox, Loading, api, btnCls, useApi } from "../shared";
import { CampList, type CampsData } from "../camp-list";
import type { PageItem } from "./types";

type ProductOpt = { key: string; name: string; approved: boolean };
type Flash = { ok: (t: string) => void; err: (e: unknown) => void };

export function PageProducts({ page, canEdit, flash }: { page: PageItem; canEdit: boolean; flash: Flash }) {
    return (
        <div className="space-y-3">
            <DefaultProduct pageId={page.page_id} canEdit={canEdit} flash={flash} />
            <PageCamps page={page} />
        </div>
    );
}

function DefaultProduct({ pageId, canEdit, flash }: { pageId: string; canEdit: boolean; flash: Flash }) {
    const [opts, setOpts] = useState<ProductOpt[] | null>(null);
    const [key, setKey] = useState("");
    const [greeting, setGreeting] = useState(false);
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);
    const [saved, setSaved] = useState(false);
    useEffect(() => {
        let cancelled = false;
        api<{ settings: { product?: { key?: string; greeting?: boolean } }; products?: ProductOpt[] }>(`/api/talpha/ai-chatbot/pages?settings=${encodeURIComponent(pageId)}`)
            .then((r) => {
                if (cancelled) return;
                setOpts(r.products || []);
                setKey(String(r.settings?.product?.key || ""));
                setGreeting(r.settings?.product?.greeting === true);
            })
            .catch((e) => { if (!cancelled) setErr(e instanceof Error ? e.message : String(e)); });
        return () => { cancelled = true; };
    }, [pageId]);
    useEffect(() => { if (!saved) return; const t = setTimeout(() => setSaved(false), 2500); return () => clearTimeout(t); }, [saved]);

    const save = async (k: string, g: boolean) => {
        const prev = { k: key, g: greeting };
        setKey(k); setGreeting(g); setBusy(true);
        try {
            await api("/api/talpha/ai-chatbot/pages", { json: { action: "save_product", page_id: pageId, product: { key: k, greeting: g } } });
            setSaved(true);
        } catch (e) { setKey(prev.k); setGreeting(prev.g); flash.err(e); }
        finally { setBusy(false); }
    };

    if (err) return <ErrorBox>{err}</ErrorBox>;
    if (!opts) return <Loading />;
    const cur = opts.find((p) => p.key === key);
    return (
        <Card title="Món của page">
            <p className="mb-2 text-xs text-muted-foreground">
                Khách nhắn thẳng page, hoặc từ camp chưa có món, thì AI chat món này. AI chỉ đọc hồ sơ đã duyệt của món (📦 Sản phẩm).
            </p>
            <div className="flex flex-wrap items-center gap-2">
                <SearchableSelect ariaLabel="Món mặc định của page" placeholder="Chưa chọn món" value={key} disabled={!canEdit || busy}
                    onChange={(v) => { if (v !== key) void save(v, greeting); }} buttonClassName="w-full max-w-md"
                    options={[{ value: "", label: "Chưa chọn món" },
                        ...opts.map((p) => ({ value: p.key, label: p.name, hint: p.approved ? p.key : `${p.key} · chưa duyệt` }))]} />
                {busy ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : saved ? <span className="flex items-center gap-1 text-xs text-emerald-600"><Check className="h-3.5 w-3.5" /> đã lưu</span> : null}
            </div>
            {cur && !cur.approved && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">Hồ sơ món này chưa duyệt — AI sẽ chuyển Sale thay vì trả lời.</p>}
            <label className="mt-3 flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={greeting} disabled={!canEdit || busy} onChange={(e) => void save(key, e.target.checked)} />
                <span>AI gửi tin chào hàng ở tin đầu của khách
                    <span className="block text-xs text-muted-foreground">Tin chào + ảnh tag Chào hàng trong hồ sơ món, gửi nguyên văn. Bật cái này thì tắt chào hàng trên Botcake.</span>
                </span>
            </label>
        </Card>
    );
}

type LoadResult = { accounts: number; failed: number; camps: number; added: number; warnings: string[] };

function PageCamps({ page }: { page: PageItem }) {
    const { data, error, reload } = useApi<CampsData>(`/api/talpha/ai-camps?page_id=${encodeURIComponent(page.page_id)}`);
    const [loading, setLoading] = useState(false);
    const [loaded, setLoaded] = useState<LoadResult | null>(null);
    const [loadErr, setLoadErr] = useState("");
    // Hỏi Meta camp đang bật (mọi TKQC), xong thì đọc lại danh sách của page này.
    const loadFromMeta = async () => {
        setLoading(true); setLoadErr(""); setLoaded(null);
        try {
            setLoaded(await api<LoadResult>("/api/talpha/ai-camps", { method: "POST" }));
            await reload();
        } catch (e) { setLoadErr(e instanceof Error ? e.message : String(e)); }
        finally { setLoading(false); }
    };
    if (error) return <ErrorBox>{error}</ErrorBox>;
    if (!data) return <Loading />;
    return (
        <Card title={<>Camp chạy về page này <span className="text-xs font-normal text-muted-foreground">· có tin nhắn {data.days} ngày qua + camp mới tải</span></>}
            actions={<button type="button" className={btnCls} disabled={loading} onClick={loadFromMeta}
                title="Hỏi Meta ngay các camp nhắn tin đang bật — camp vừa lên, chưa có khách cũng hiện">
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} {loading ? "Đang hỏi Meta…" : "Tải camp mới"}
            </button>}>
            {loadErr && <p className="mb-2 text-xs text-rose-600 dark:text-rose-400">Không tải được camp từ Meta: {loadErr}</p>}
            {loaded && (
                <div className="mb-2 text-xs text-muted-foreground">
                    <p><Check className="mr-1 inline h-3.5 w-3.5 text-emerald-500" />Đã hỏi Meta {loaded.accounts} TKQC: {loaded.camps} camp nhắn tin đang bật
                        {loaded.added ? <>, <b className="text-foreground">{loaded.added} camp mới</b></> : ", không có camp nào mới"}.
                        {" "}Camp của page khác nằm ở tab page đó.</p>
                    {!!loaded.warnings.length && (
                        <details className="mt-1 text-amber-700 dark:text-amber-400">
                            <summary className="cursor-pointer">⚠ {loaded.failed ? `${loaded.failed} TKQC Meta không cho đọc — camp ở các TK này chưa tải được` : `${loaded.warnings.length} cảnh báo`}</summary>
                            {loaded.warnings.map((w) => <p key={w} className="ml-4">{w}</p>)}
                        </details>
                    )}
                </div>
            )}
            {data.camps.length ? (
                <>
                    <p className="mb-1 text-xs text-muted-foreground">Mỗi camp một món. Máy tự nhận theo tên camp — chưa nhận ra thì chọn, chọn là lưu.</p>
                    <CampList data={data} reload={reload} inPage />
                </>
            ) : (
                <Empty>Chưa thấy camp nhắn tin nào chạy về page này trong {data.days} ngày qua. Camp vừa lên thì bấm <b>Tải camp mới</b>. Máy nhận
                    camp theo tên page ghi trong tên camp (vd …/SET 9/<b>{page.name}</b>/19-12).</Empty>
            )}
            {!!data.unmatched?.length && (
                <details className="mt-3 rounded-lg border border-border/60 px-3 py-2">
                    <summary className="cursor-pointer text-sm">Camp nhắn tin chưa nhận ra page ({data.unmatched.length})
                        <span className="text-xs text-muted-foreground"> — cùng nước, tên page ghi trong camp không khớp page nào trên Pancake</span></summary>
                    <p className="mt-1 text-xs text-muted-foreground">Camp nào chạy về page này thì chọn món ở đây. Lần sau nhớ ghi tên page vào tên camp
                        (ô ngay sau ô sản phẩm) để máy tự nhận.</p>
                    <CampList data={data} reload={reload} inPage camps={data.unmatched} />
                </details>
            )}
        </Card>
    );
}
