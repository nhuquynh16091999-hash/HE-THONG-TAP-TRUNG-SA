"use client";

// Chi tiết sản phẩm (20/12/2026) — bấm một dòng ở bảng SKU. Trái: số liệu thật (giá, combo, landing page) + ảnh; phải: hồ sơ người dùng
// điền. Hồ sơ ĐÃ DUYỆT mới vào kiến thức của AI Chatbot (api/talpha/product-profile).
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Check, Copy, ImagePlus, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { PROFILE_FIELDS, completeness, renderProfile, riskyClaims, type ProfileFieldId, type ProfileInfo } from "@/lib/talpha/product-profile-fields";
import { ActionButton, ErrorBox, Loading, Notice, Pill, api, btnCls, fmtNum, fmtTime, inputCls, useApi } from "../ai-chatbot/shared";
import type { SkuRow } from "../../data/inventory";

type Top = { value: string; orders: number };
type Detail = {
    info: ProfileInfo; status: "draft" | "approved" | "seed" | "empty"; updatedAt: string | null; updatedBy: string | null; approvedBy: string | null;
    products: { shop: string; market: string; flag: string; currency: string; name: string; price: number | null; image: string | null }[];
    facts: { shops: { shop: string; orders: number; qty: number; combos: Top[] }[]; landings: Top[]; soldAs: Top[] };
    images: { id: number; kind: "product" | "feedback"; title: string; source: string | null }[];
    can_approve: boolean; can_write: boolean;
};
type Suggest = { pos: string[]; landings: { page: string; images: string[]; error: string | null }[] };

const API = "/api/talpha/product-profile";
export const STATUS_PILL: Record<Detail["status"], { tone: "green" | "amber" | "blue" | "slate"; label: string }> = {
    approved: { tone: "green", label: "AI đang dùng" },
    draft: { tone: "blue", label: "Nháp, chưa duyệt" },
    seed: { tone: "amber", label: "Máy soạn, chưa duyệt" },
    empty: { tone: "slate", label: "Chưa có" },
};
const LONG = new Set<ProfileFieldId>(["description", "material", "benefits", "usage", "cautions", "pricing", "shipping", "faq", "forbidden", "evidence"]);

function Images({ sku, d, reload, onError }: { sku: SkuRow; d: Detail; reload: () => void; onError: (t: string) => void }) {
    const [kind, setKind] = useState<"product" | "feedback">("product");
    const [suggest, setSuggest] = useState<Suggest | null>(null);
    const [busy, setBusy] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    const have = new Set(d.images.map((i) => i.source));

    const run = async (jobs: (() => Promise<unknown>)[]) => {
        setBusy(true);
        const errs: string[] = [];
        for (const j of jobs) { try { await j(); } catch (e) { errs.push(e instanceof Error ? e.message : String(e)); } }
        setBusy(false); onError(errs.join(" · ")); reload();
    };
    const upload = (files: FileList | null) => run(Array.from(files || []).slice(0, 20).map((file) => () => {
        const fd = new FormData();
        fd.append("key", sku.code); fd.append("kind", kind); fd.append("file", file);
        return api(API, { method: "POST", body: fd });
    }));
    const take = (url: string) => run([() => api(API, { json: { key: sku.code, url, kind: "product", title: d.info.name || sku.name } })]);
    const groups = suggest ? [{ page: "Ảnh trên POS", images: suggest.pos, error: null }, ...suggest.landings] : [];

    return (
        <section>
            <h4 className="mb-2 text-sm font-semibold text-foreground">Ảnh cho AI gửi khách ({d.images.length})</h4>
            {d.images.length > 0 ? (
                <div className="grid grid-cols-3 gap-2">
                    {d.images.map((im) => (
                        <div key={im.id} className="relative overflow-hidden rounded-lg border border-border">
                            {/* eslint-disable-next-line @next/next/no-img-element -- ảnh qua API có đăng nhập */}
                            <img src={`${API}?image=${im.id}`} alt={im.title} loading="lazy" className="aspect-square w-full bg-muted object-cover" />
                            {im.kind === "feedback" && <span className="absolute left-1 top-1"><Pill tone="blue">Phản hồi</Pill></span>}
                            {d.can_write && (
                                <button type="button" disabled={busy} aria-label={`Bỏ ảnh ${im.title}`} className="absolute right-1 top-1 rounded-md bg-background/90 p-1 text-rose-600 hover:bg-background"
                                    onClick={() => { if (window.confirm("Bỏ ảnh này? AI sẽ không gửi ảnh này nữa.")) void run([() => api(`${API}?id=${im.id}`, { method: "DELETE" })]); }}>
                                    <Trash2 className="h-3.5 w-3.5" />
                                </button>
                            )}
                        </div>
                    ))}
                </div>
            ) : <p className="text-xs text-muted-foreground">Chưa có ảnh nào.</p>}
            {d.can_write && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                    <select aria-label="Loại ảnh" value={kind} onChange={(e) => setKind(e.target.value as "product" | "feedback")} className={cn(inputCls, "w-auto")}>
                        <option value="product">Ảnh sản phẩm</option>
                        <option value="feedback">Ảnh phản hồi của khách</option>
                    </select>
                    <button type="button" className={btnCls} disabled={busy} onClick={() => input.current?.click()}><ImagePlus className="h-4 w-4" /> {busy ? "Đang xử lý…" : "Tải ảnh lên"}</button>
                    <ActionButton onClick={async () => { try { setSuggest(await api<Suggest>(`${API}?key=${encodeURIComponent(sku.code)}&suggest=1`)); } catch (e) { onError(String(e)); } }}>Tìm ảnh có sẵn</ActionButton>
                    <input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" aria-label="Chọn ảnh"
                        onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
                </div>
            )}
            {kind === "feedback" && <div className="mt-2"><Notice tone="warn">Che tên, ảnh đại diện và số điện thoại của khách trước khi tải lên.</Notice></div>}
            {suggest && (
                <div className="mt-3 space-y-3 rounded-lg border border-border p-2">
                    <p className="text-xs text-muted-foreground">Bấm vào ảnh đúng sản phẩm để thêm. Ảnh landing page có thể in chữ quảng cáo, xem kỹ trước khi lấy.</p>
                    {groups.map((g) => (
                        <div key={g.page}>
                            <div className="mb-1 truncate text-xs font-medium text-foreground">{g.page}</div>
                            {g.images.length ? (
                                <div className="grid grid-cols-5 gap-1.5">
                                    {g.images.map((u) => (
                                        <button key={u} type="button" disabled={busy || have.has(u)} onClick={() => take(u)} aria-label={have.has(u) ? "Đã thêm" : "Thêm ảnh này"}
                                            className={cn("relative overflow-hidden rounded-md border border-border hover:border-orange-400", have.has(u) && "opacity-50")}>
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src={u} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-square w-full bg-muted object-cover" />
                                            {have.has(u) && <Check className="absolute right-1 top-1 h-4 w-4 rounded bg-background text-emerald-600" />}
                                        </button>
                                    ))}
                                </div>
                            ) : <p className="text-xs text-muted-foreground">{g.error ? `Không đọc được: ${g.error}` : "Không có ảnh"}</p>}
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
}

function Facts({ d, sku }: { d: Detail; sku: SkuRow }) {
    const shops = [...new Map(d.products.map((p) => [p.shop, p])).values()];
    return (
        <section className="space-y-3 text-sm">
            <h4 className="font-semibold text-foreground">Số liệu thật (60 ngày)</h4>
            <table className="w-full text-xs">
                <thead><tr className="border-b border-border text-muted-foreground"><th className="py-1 text-left font-medium">Shop</th><th className="py-1 text-right font-medium">Giá POS</th><th className="py-1 text-right font-medium">Đơn</th><th className="py-1 text-right font-medium">Số món</th></tr></thead>
                <tbody>
                    {shops.map((p) => {
                        const f = d.facts.shops.find((s) => s.shop === p.shop);
                        const prices = [...new Set(d.products.filter((x) => x.shop === p.shop && x.price).map((x) => x.price!))];
                        return (
                            <tr key={p.shop} className="border-b border-border/50">
                                <td className="py-1.5 text-foreground">{p.flag} {p.market}</td>
                                <td className="py-1.5 text-right tabular-nums">{prices.length ? `${prices.map(fmtNum).join(" / ")} ${p.currency}` : "—"}</td>
                                <td className="py-1.5 text-right tabular-nums">{fmtNum(f?.orders ?? 0)}</td>
                                <td className="py-1.5 text-right tabular-nums">{fmtNum(f?.qty ?? 0)}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            <p className="text-xs text-muted-foreground">Tồn {fmtNum(sku.total)} · bán {sku.perDay !== null ? sku.perDay.toFixed(1) : "0"} món một ngày{sku.mkt ? ` · người chạy: ${sku.mkt}` : ""}</p>
            {d.facts.shops.filter((s) => s.combos.length).map((s) => (
                <div key={s.shop}>
                    <div className="text-xs font-medium text-foreground">Combo khách đã đặt, {shops.find((p) => p.shop === s.shop)?.market || s.shop}</div>
                    <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">{s.combos.map((c) => <li key={c.value} className="flex justify-between gap-3"><span>{c.value}</span><span className="shrink-0 tabular-nums">{c.orders} đơn</span></li>)}</ul>
                </div>
            ))}
            {d.facts.soldAs.length > 0 && (
                <div>
                    <div className="text-xs font-medium text-foreground">Tên trên landing page khách đặt</div>
                    <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">{d.facts.soldAs.map((c) => <li key={c.value} className="flex justify-between gap-3"><span>{c.value}</span><span className="shrink-0 tabular-nums">{c.orders} đơn</span></li>)}</ul>
                </div>
            )}
            {d.facts.landings.length > 0 && (
                <div>
                    <div className="text-xs font-medium text-foreground">Landing page</div>
                    <ul className="mt-1 space-y-0.5 text-xs">{d.facts.landings.map((c) => <li key={c.value} className="flex justify-between gap-3"><a href={c.value} target="_blank" rel="noreferrer" className="truncate text-blue-600 hover:underline dark:text-blue-400">{c.value.replace("https://www.", "")}</a><span className="shrink-0 tabular-nums text-muted-foreground">{c.orders} đơn</span></li>)}</ul>
                </div>
            )}
        </section>
    );
}

export function ProductDetail({ sku, onClose, onSaved }: { sku: SkuRow; onClose: () => void; onSaved: () => void }) {
    const { data: d, error, reload } = useApi<Detail>(`${API}?key=${encodeURIComponent(sku.code)}`);
    // Chỉ giữ ô người dùng ĐÃ SỬA: thêm ảnh tải lại dữ liệu không làm mất chữ đang gõ.
    const [edits, setEdits] = useState<ProfileInfo>({});
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
    const info = useMemo(() => ({ ...(d?.info || {}), ...edits }), [d, edits]);
    const dirty = Object.entries(edits).some(([k, v]) => (d?.info[k as ProfileFieldId] || "") !== v);
    const close = () => { if (!dirty || window.confirm("Chưa lưu. Đóng và bỏ phần vừa sửa?")) onClose(); };
    const closeRef = useRef(close);
    useEffect(() => { closeRef.current = close; });
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
        window.addEventListener("keydown", onKey);
        const before = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = before; };
    }, []);

    const save = async (approve: boolean) => {
        setMsg(null);
        if (!approve && d?.status === "approved" && !window.confirm("Hồ sơ này AI đang dùng. Lưu nháp sẽ rút nó khỏi AI cho tới khi duyệt lại. Tiếp tục?")) return;
        try {
            await api(API, { method: "PUT", json: { key: sku.code, info, approve } });
            await reload();
            setEdits({});
            setMsg({ ok: true, text: approve ? "Đã duyệt. Kiến thức của AI Chatbot đang cập nhật, mất khoảng một phút." : "Đã lưu nháp." });
            onSaved();
        } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); }
    };
    const done = completeness(info);
    const risky = riskyClaims(info);

    // Đưa ra ngoài body: khung tab có khoảng cách giữa các khối, nằm trong đó thì lớp phủ bị đẩy xuống.
    return createPortal(
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
            <div role="dialog" aria-modal="true" aria-label={`Chi tiết ${sku.name}`} className="flex h-full w-full max-w-5xl flex-col bg-background shadow-xl">
                <header className="flex items-start gap-3 border-b border-border px-4 py-3">
                    <div className="min-w-0 flex-1">
                        <h3 className="truncate text-base font-semibold text-foreground">{info.name || sku.name}</h3>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <span>Tên kho: {sku.name}</span>
                            {d && <Pill tone={STATUS_PILL[d.status].tone}>{STATUS_PILL[d.status].label}</Pill>}
                            {d && <span>Đã điền {done.filled}/{done.total} ô chính</span>}
                            {d?.updatedAt && <span>{d.updatedBy} sửa {fmtTime(d.updatedAt)}</span>}
                        </div>
                    </div>
                    <button type="button" onClick={close} aria-label="Đóng" className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="h-5 w-5" /></button>
                </header>
                {error ? <div className="p-4"><ErrorBox>{error}</ErrorBox></div> : !d ? <div className="p-4"><Loading /></div> : (
                    <>
                        <div className="grid flex-1 gap-6 overflow-y-auto p-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                            <div className="space-y-6"><Images sku={sku} d={d} reload={reload} onError={(t) => setMsg(t ? { ok: false, text: t } : null)} /><Facts d={d} sku={sku} /></div>
                            <section className="space-y-3">
                                <h4 className="text-sm font-semibold text-foreground">Thông tin cho AI</h4>
                                {d.status === "seed" && <Notice tone="warn">Máy soạn sẵn từ ảnh bao bì và landing page. Đọc lại, sửa chỗ sai rồi mới duyệt. AI chưa dùng bản này.</Notice>}
                                {risky.length > 0 && (
                                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                                        <div className="flex items-center gap-1.5 font-medium"><AlertTriangle className="h-4 w-4" /> Câu cần bằng chứng trước khi duyệt</div>
                                        <ul className="mt-1 list-disc space-y-0.5 pl-5">{risky.map((r, i) => <li key={i}>{r.field}: {r.text}</li>)}</ul>
                                    </div>
                                )}
                                {PROFILE_FIELDS.map((f) => (
                                    <label key={f.id} className="block">
                                        <span className="mb-1 block text-xs font-medium text-foreground">{f.label}{f.core && !info[f.id] && <span className="ml-1.5 font-normal text-amber-600 dark:text-amber-400">còn trống</span>}</span>
                                        {LONG.has(f.id)
                                            ? <textarea className={cn(inputCls, "resize-y")} rows={Math.min(8, Math.max(2, Math.ceil((info[f.id] || "").length / 70) + (info[f.id] || "").split("\n").length - 1))} maxLength={f.max}
                                                placeholder={f.hint} value={info[f.id] || ""} disabled={!d.can_write} onChange={(e) => setEdits((x) => ({ ...x, [f.id]: e.target.value }))} />
                                            : <input className={inputCls} maxLength={f.max} placeholder={f.hint} value={info[f.id] || ""} disabled={!d.can_write} onChange={(e) => setEdits((x) => ({ ...x, [f.id]: e.target.value }))} />}
                                    </label>
                                ))}
                            </section>
                        </div>
                        <footer className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
                            <button type="button" className={btnCls} onClick={async () => {
                                try { await navigator.clipboard.writeText(`${info.name || sku.name}\n${renderProfile(info)}`); setMsg({ ok: true, text: "Đã chép." }); }
                                catch { setMsg({ ok: false, text: "Trình duyệt không cho chép." }); }
                            }}><Copy className="h-4 w-4" /> Chép nội dung</button>
                            {msg && <p role="status" className={cn("min-w-0 flex-1 text-xs", msg.ok ? "text-emerald-600" : "text-rose-600")}>{msg.text}</p>}
                            <div className="ml-auto flex gap-2">
                                {d.can_write && <ActionButton onClick={() => save(false)}>Lưu nháp</ActionButton>}
                                {d.can_approve && <ActionButton primary onClick={() => save(true)}>Duyệt cho AI dùng</ActionButton>}
                            </div>
                        </footer>
                    </>
                )}
            </div>
        </div>,
        document.body,
    );
}
