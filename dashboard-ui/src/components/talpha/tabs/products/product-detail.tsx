"use client";

// Chi tiết sản phẩm (20/12/2026) — bấm một dòng ở bảng SKU. Trái: ảnh + tag (product-images.tsx), số liệu thật (giá, combo, landing
// page); phải: hồ sơ người dùng điền (profile-form.tsx — khuôn mới 21/12/2026: một ô nội dung chung + phần riêng từng nước). Hồ sơ ĐÃ
// DUYỆT mới vào kiến thức của AI Chatbot (api/talpha/product-profile). Combo tạo trên dashboard (21/12/2026): cột trái là món lẻ trong
// combo (combo-parts.tsx) thay cho số liệu POS.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { completeness, renderProfile, type ProfileInfo } from "@/lib/talpha/product-profile-fields";
import { ActionButton, ErrorBox, Loading, Pill, api, btnCls, fmtNum, fmtTime, useApi } from "../ai-chatbot/shared";
import type { SkuRow } from "../../data/inventory";
import { ProfileForm } from "./profile-form";
import { ProductImages } from "./product-images";
import { ComboParts } from "./combo-parts";
import { PROFILE_API as API, type Detail } from "./profile-types";
export const STATUS_PILL: Record<Detail["status"], { tone: "green" | "amber" | "blue" | "slate"; label: string }> = {
    approved: { tone: "green", label: "AI đang dùng" },
    draft: { tone: "blue", label: "Nháp, chưa duyệt" },
    seed: { tone: "amber", label: "Máy soạn, chưa duyệt" },
    empty: { tone: "slate", label: "Chưa có" },
};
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
    const set = (patch: Partial<ProfileInfo>) => setEdits((x) => ({ ...x, ...patch }));
    const dirty = (Object.keys(edits) as (keyof ProfileInfo)[]).some((k) => JSON.stringify(edits[k] || "") !== JSON.stringify(d?.info[k] || ""));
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
            // Duyệt có tác dụng NGAY: page chat theo sản phẩm đọc thẳng hồ sơ; kiến thức cũ đồng bộ nền trong vài giây (21/12/2026 — câu cũ
            // "đang cập nhật, mất khoảng một phút" đứng yên mãi nên người dùng tưởng chưa duyệt xong).
            const at = new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
            setMsg({ ok: true, text: approve ? `Đã duyệt lúc ${at} — AI Chatbot dùng bản này ngay.` : "Đã lưu nháp." });
            onSaved();
        } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); }
    };
    const done = completeness(info, d?.selling || []);

    // Đưa ra ngoài body: khung tab có khoảng cách giữa các khối, nằm trong đó thì lớp phủ bị đẩy xuống.
    return createPortal(
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
            <div role="dialog" aria-modal="true" aria-label={`Chi tiết ${sku.name}`} className="flex h-full w-full max-w-5xl flex-col bg-background shadow-xl">
                <header className="flex items-start gap-3 border-b border-border px-4 py-3">
                    <div className="min-w-0 flex-1">
                        <h3 className="truncate text-base font-semibold text-foreground">{info.name || sku.name}</h3>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <span>{d?.combo ? `Combo trên dashboard: ${sku.name}` : `Tên kho: ${sku.name}`}</span>
                            {d && <Pill tone={STATUS_PILL[d.status].tone}>{STATUS_PILL[d.status].label}</Pill>}
                            {d && <span title={done.missing.length ? `Còn thiếu: ${done.missing.join(", ")}` : undefined}>Đã điền {done.filled}/{done.total} mục</span>}
                            {d?.updatedAt && <span>{d.updatedBy} sửa {fmtTime(d.updatedAt)}</span>}
                        </div>
                    </div>
                    <button type="button" onClick={close} aria-label="Đóng" className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="h-5 w-5" /></button>
                </header>
                {error ? <div className="p-4"><ErrorBox>{error}</ErrorBox></div> : !d ? <div className="p-4"><Loading /></div> : (
                    <>
                        <div className="grid flex-1 gap-6 overflow-y-auto p-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                            <div className="space-y-6">
                                <ProductImages sku={sku} d={d} info={info} set={set} reload={reload} onError={(t) => setMsg(t ? { ok: false, text: t } : null)} />
                                {d.combo
                                    ? <ComboParts combo={d.combo} canWrite={d.can_write} onSaved={onSaved} onRemoved={() => { onSaved(); onClose(); }} />
                                    : <Facts d={d} sku={sku} />}
                            </div>
                            <ProfileForm d={d} info={info} set={set} />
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
