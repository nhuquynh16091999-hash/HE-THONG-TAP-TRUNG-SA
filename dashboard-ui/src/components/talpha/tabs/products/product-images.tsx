"use client";

// Ảnh sản phẩm + tag (21/12/2026, Tuân chốt): mỗi ảnh nhiều tag quyết định KHI NÀO gửi — Chào hàng, Mẫu (kèm tên mẫu), Feedback,
// Giấy chứng nhận; tag phụ Tất cả mẫu, Cận cảnh, Kích thước, Hộp, Nhắc khách; tag tự đặt kèm câu "gửi khi nào". Ảnh mặc định mọi nước,
// ảnh in giá thì chọn nước. Kéo thả để xếp thứ tự gửi. Gửi ảnh theo tag là việc của luồng chat (bước sau) — ở đây chỉ nhập.
import { useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ImagePlus, Trash2, X } from "lucide-react";
import SearchableSelect from "@/components/ui/searchable-select";
import { cn } from "@/lib/utils";
import { IMAGE_TAGS, imageTagLabel, type CustomImageTag, type ProfileInfo } from "@/lib/talpha/product-profile-fields";
import { ActionButton, Notice, Pill, api, btnCls, inputCls } from "../ai-chatbot/shared";
import { PROFILE_API, countryName, type Detail, type ProductImageRow } from "./profile-types";
import type { SkuRow } from "../../data/inventory";

type Suggest = { pos: string[]; landings: { page: string; images: string[]; error: string | null }[] };
type Props = { sku: SkuRow; d: Detail; info: ProfileInfo; set: (patch: Partial<ProfileInfo>) => void; reload: () => Promise<unknown> | void; onError: (t: string) => void };

const NONE = "__none__";

function TagChips({ tags, countries, d }: { tags: string[]; countries: string[]; d: Detail }) {
    return (
        <div className="flex flex-wrap gap-1 p-1">
            {tags.length ? tags.map((t) => <Pill key={t} tone={t === "certificate" ? "amber" : t === "feedback" ? "blue" : "slate"}>{imageTagLabel(t)}</Pill>)
                : <Pill tone="amber">Chưa gắn tag</Pill>}
            {countries.map((c) => <Pill key={c} tone="green">{countryName(d.countries, c)}</Pill>)}
        </div>
    );
}

/** Khung sửa tag của MỘT ảnh. Lưu ngay vào kho (không chờ nút Lưu của hồ sơ). */
function Editor({ im, d, info, set, variants, customs, busy, onSave, onMove, onDelete, onClose }: {
    im: ProductImageRow; d: Detail; info: ProfileInfo; set: Props["set"]; variants: string[]; customs: CustomImageTag[]; busy: boolean;
    onSave: (v: { tags: string[]; countries: string[]; title: string }) => void; onMove: (dir: -1 | 1) => void; onDelete: () => void; onClose: () => void;
}) {
    const [tags, setTags] = useState(im.tags);
    const [countries, setCountries] = useState(im.countries);
    const [title, setTitle] = useState(im.title);
    const toggle = (t: string) => setTags((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]));
    const mine = (prefix: string) => tags.filter((t) => t.startsWith(prefix)).map((t) => t.slice(prefix.length));
    const changed = JSON.stringify([tags, countries, title]) !== JSON.stringify([im.tags, im.countries, im.title]);
    const newCustom = (name: string) => {
        const n = name.trim().slice(0, 40);
        if (!n) return;
        if (!customs.some((c) => c.name.toLowerCase() === n.toLowerCase())) {
            const when = window.prompt(`Ảnh tag "${n}" gửi khi nào? (một câu, ví dụ: Khách hỏi bảng size)`) || "";
            set({ custom_tags: [...(info.custom_tags || []), { name: n, when: when.trim() }] });
        }
        toggle(`custom:${n}`);
    };
    const builtin = (main: boolean) => IMAGE_TAGS.filter((t) => t.main === main && t.id !== "variant");

    return (
        <div className="space-y-3 rounded-lg border border-orange-300 p-3 dark:border-orange-500/40">
            <div className="flex items-start gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- ảnh qua API có đăng nhập */}
                <img src={`${PROFILE_API}?image=${im.id}`} alt={im.title} className="h-20 w-20 shrink-0 rounded-md bg-muted object-cover" />
                <div className="min-w-0 flex-1 space-y-1.5">
                    <input aria-label="Tên ảnh" className={inputCls} maxLength={200} value={title} placeholder="Tên ảnh (để mình nhận ra)" onChange={(e) => setTitle(e.target.value)} />
                    <div className="flex flex-wrap gap-1.5">
                        <button type="button" className={cn(btnCls, "py-0.5 text-xs")} disabled={busy} onClick={() => onMove(-1)}><ArrowLeft className="h-3.5 w-3.5" /> Lên trước</button>
                        <button type="button" className={cn(btnCls, "py-0.5 text-xs")} disabled={busy} onClick={() => onMove(1)}>Ra sau <ArrowRight className="h-3.5 w-3.5" /></button>
                    </div>
                </div>
                <button type="button" onClick={onClose} aria-label="Đóng khung sửa ảnh" className="rounded-md p-1 text-muted-foreground hover:bg-muted"><X className="h-4 w-4" /></button>
            </div>

            {[true, false].map((main) => (
                <div key={String(main)}>
                    <div className="mb-1 text-[11px] font-medium text-muted-foreground">{main ? "Tag chính" : "Tag phụ"}</div>
                    <div className="flex flex-wrap gap-1.5">
                        {builtin(main).map((t) => (
                            <button key={t.id} type="button" title={t.when} onClick={() => toggle(t.id)} aria-pressed={tags.includes(t.id)}
                                className={cn("rounded-full border px-2.5 py-0.5 text-xs", tags.includes(t.id) ? "border-orange-400 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300" : "border-border text-foreground hover:bg-muted")}>
                                {tags.includes(t.id) && <Check className="mr-1 inline h-3 w-3" />}{t.label}
                            </button>
                        ))}
                    </div>
                </div>
            ))}
            <div className="grid gap-2 sm:grid-cols-2">
                <div>
                    <div className="mb-1 text-[11px] font-medium text-muted-foreground">Mẫu (gõ tên mẫu, ví dụ Tháng 9)</div>
                    <SearchableSelect multiple ariaLabel="Mẫu của ảnh" placeholder={mine("variant:").join(", ") || "Chọn / tạo mẫu"} searchPlaceholder="Gõ tên mẫu…"
                        options={[...new Set([...variants, ...mine("variant:")])].map((v) => ({ value: v, label: v }))} values={mine("variant:")}
                        onChange={(v) => toggle(`variant:${v}`)} onCreate={(v) => { if (v.trim()) toggle(`variant:${v.trim().slice(0, 40)}`); }} />
                </div>
                <div>
                    <div className="mb-1 text-[11px] font-medium text-muted-foreground">Tag tự đặt</div>
                    <SearchableSelect multiple ariaLabel="Tag tự đặt" placeholder={mine("custom:").join(", ") || "Chọn / tạo tag"} searchPlaceholder="Gõ tên tag…"
                        options={[...new Set([...customs.map((c) => c.name), ...mine("custom:")])].map((n) => ({ value: n, label: n, hint: customs.find((c) => c.name === n)?.when }))}
                        values={mine("custom:")} onChange={(n) => toggle(`custom:${n}`)} onCreate={newCustom} />
                </div>
            </div>
            <div>
                <div className="mb-1 text-[11px] font-medium text-muted-foreground">Chỉ gửi ở nước (bỏ trống = mọi nước; ảnh in giá thì chọn nước)</div>
                <SearchableSelect multiple ariaLabel="Nước của ảnh" placeholder={countries.length ? countries.map((c) => countryName(d.countries, c)).join(", ") : "Mọi nước"}
                    options={d.countries.map((c) => ({ value: c.code, label: `${c.flag} ${c.label}`.trim() }))} values={countries}
                    onChange={(c) => setCountries((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))} />
            </div>
            {tags.includes("certificate") && !info.evidence?.trim() && <Notice tone="warn">Ảnh Giấy chứng nhận chỉ được gửi khi ô Bằng chứng đã điền.</Notice>}
            <div className="flex flex-wrap gap-2">
                <button type="button" className={cn(btnCls, "border-orange-400")} disabled={busy || !changed} onClick={() => onSave({ tags, countries, title: title.trim() || im.title })}>
                    <Check className="h-4 w-4" /> Lưu ảnh này
                </button>
                <button type="button" className={cn(btnCls, "ml-auto text-rose-600")} disabled={busy} onClick={onDelete}><Trash2 className="h-4 w-4" /> Bỏ ảnh</button>
            </div>
        </div>
    );
}

export function ProductImages({ sku, d, info, set, reload, onError }: Props) {
    const [suggest, setSuggest] = useState<Suggest | null>(null);
    const [busy, setBusy] = useState(false);
    const [editing, setEditing] = useState<number | null>(null);
    const [filter, setFilter] = useState<string | null>(null);
    const [uploadTags, setUploadTags] = useState<string[]>([]);
    const [dragId, setDragId] = useState<number | null>(null);
    const input = useRef<HTMLInputElement>(null);
    const have = new Set(d.images.map((i) => i.source));
    const customs = info.custom_tags || [];
    const variants = useMemo(() => [...new Set(d.images.flatMap((i) => i.tags.filter((t) => t.startsWith("variant:")).map((t) => t.slice(8))))], [d.images]);

    const counts = useMemo(() => {
        const m = new Map<string, number>();
        for (const im of d.images) for (const t of im.tags.length ? im.tags : [NONE]) m.set(t, (m.get(t) || 0) + 1);
        return [...m].sort((a, b) => (a[0] === NONE ? -1 : b[0] === NONE ? 1 : b[1] - a[1]));
    }, [d.images]);
    const shown = filter ? d.images.filter((im) => (filter === NONE ? !im.tags.length : im.tags.includes(filter))) : d.images;
    const editImage = d.images.find((i) => i.id === editing) || null;

    const run = async (jobs: (() => Promise<unknown>)[]) => {
        setBusy(true);
        const errs: string[] = [];
        for (const j of jobs) { try { await j(); } catch (e) { errs.push(e instanceof Error ? e.message : String(e)); } }
        setBusy(false); onError(errs.join(" · ")); await reload();
    };
    const upload = (files: FileList | null) => run(Array.from(files || []).slice(0, 20).map((file) => () => {
        const fd = new FormData();
        fd.append("key", sku.code); fd.append("tags", JSON.stringify(uploadTags)); fd.append("file", file);
        return api(PROFILE_API, { method: "POST", body: fd });
    }));
    const take = (url: string) => run([() => api(PROFILE_API, { json: { key: sku.code, url, tags: uploadTags, title: info.name || sku.name } })]);
    const reorder = (ids: number[]) => run([() => api(PROFILE_API, { method: "PATCH", json: { key: sku.code, order: ids } })]);
    const move = (id: number, to: number) => {
        const ids = d.images.map((i) => i.id).filter((x) => x !== id);
        ids.splice(Math.max(0, Math.min(ids.length, to)), 0, id);
        void reorder(ids);
    };
    const groups = suggest ? [{ page: "Ảnh trên POS", images: suggest.pos, error: null }, ...suggest.landings] : [];
    const uploadOptions = [
        ...IMAGE_TAGS.filter((t) => t.id !== "variant").map((t) => ({ value: t.id, label: t.label, hint: t.when })),
        ...variants.map((v) => ({ value: `variant:${v}`, label: `Mẫu · ${v}` })),
        ...customs.map((c) => ({ value: `custom:${c.name}`, label: c.name, hint: c.when })),
    ];
    const certNoEvidence = d.images.some((i) => i.tags.includes("certificate")) && !info.evidence?.trim();

    return (
        <section className="space-y-2">
            <h4 className="text-sm font-semibold text-foreground">Ảnh cho AI gửi khách ({d.images.length})</h4>
            {d.images.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => setFilter(null)} className={cn("rounded-full border px-2 py-0.5 text-[11px]", !filter ? "border-orange-400 text-orange-700 dark:text-orange-300" : "border-border text-muted-foreground")}>Tất cả {d.images.length}</button>
                    {counts.map(([t, n]) => (
                        <button key={t} type="button" onClick={() => setFilter(filter === t ? null : t)}
                            className={cn("rounded-full border px-2 py-0.5 text-[11px]", filter === t ? "border-orange-400 text-orange-700 dark:text-orange-300" : t === NONE ? "border-amber-300 text-amber-700 dark:text-amber-400" : "border-border text-muted-foreground")}>
                            {t === NONE ? "Chưa gắn tag" : imageTagLabel(t)} {n}
                        </button>
                    ))}
                </div>
            )}
            {certNoEvidence && <Notice tone="warn">Có ảnh Giấy chứng nhận mà ô Bằng chứng còn trống. Ảnh đó sẽ không được gửi.</Notice>}
            {editImage && d.can_write && (
                <Editor key={editImage.id} im={editImage} d={d} info={info} set={set} variants={variants} customs={customs} busy={busy}
                    onClose={() => setEditing(null)}
                    onSave={(v) => run([() => api(PROFILE_API, { method: "PATCH", json: { id: editImage.id, ...v } })])}
                    onMove={(dir) => move(editImage.id, d.images.findIndex((i) => i.id === editImage.id) + dir)}
                    onDelete={() => {
                        if (!window.confirm("Bỏ ảnh này? AI sẽ không gửi ảnh này nữa.")) return;
                        setEditing(null);
                        void run([() => api(`${PROFILE_API}?id=${editImage.id}`, { method: "DELETE" })]);
                    }} />
            )}
            {shown.length > 0 ? (
                <div className="grid grid-cols-3 gap-2">
                    {shown.map((im) => (
                        <button key={im.id} type="button" draggable={d.can_write && !busy}
                            onDragStart={() => setDragId(im.id)} onDragEnd={() => setDragId(null)}
                            onDragOver={(e) => { if (dragId !== null) e.preventDefault(); }}
                            onDrop={(e) => { e.preventDefault(); if (dragId !== null && dragId !== im.id) move(dragId, d.images.findIndex((i) => i.id === im.id)); setDragId(null); }}
                            onClick={() => d.can_write && setEditing(editing === im.id ? null : im.id)}
                            aria-label={`${im.title}${d.can_write ? ", bấm để sửa tag" : ""}`}
                            className={cn("overflow-hidden rounded-lg border text-left", editing === im.id ? "border-orange-400 ring-2 ring-orange-400/30" : "border-border", dragId === im.id && "opacity-40", d.can_write && "cursor-pointer")}>
                            {/* eslint-disable-next-line @next/next/no-img-element -- ảnh qua API có đăng nhập */}
                            <img src={`${PROFILE_API}?image=${im.id}`} alt="" loading="lazy" draggable={false} className="aspect-square w-full bg-muted object-cover" />
                            <TagChips tags={im.tags} countries={im.countries} d={d} />
                        </button>
                    ))}
                </div>
            ) : <p className="text-xs text-muted-foreground">{d.images.length ? "Không có ảnh nào gắn tag này." : "Chưa có ảnh nào."}</p>}
            {d.can_write && d.images.length > 1 && <p className="text-[11px] text-muted-foreground">Bấm một ảnh để gắn tag. Kéo thả để đổi thứ tự gửi.</p>}
            {d.can_write && (
                <div className="space-y-2 rounded-lg border border-dashed border-border p-2">
                    <div className="flex flex-wrap items-center gap-2">
                        <SearchableSelect multiple ariaLabel="Tag cho ảnh sắp thêm" values={uploadTags} options={uploadOptions}
                            placeholder={uploadTags.length ? `Tag: ${uploadTags.map(imageTagLabel).join(", ")}` : "Tag cho ảnh sắp thêm"}
                            onChange={(t) => setUploadTags((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]))} />
                        <button type="button" className={btnCls} disabled={busy} onClick={() => input.current?.click()}><ImagePlus className="h-4 w-4" /> {busy ? "Đang xử lý…" : "Tải ảnh lên"}</button>
                        <ActionButton onClick={async () => { try { setSuggest(await api<Suggest>(`${PROFILE_API}?key=${encodeURIComponent(sku.code)}&suggest=1`)); } catch (e) { onError(String(e)); } }}>Tìm ảnh có sẵn</ActionButton>
                        <input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" aria-label="Chọn ảnh"
                            onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
                    </div>
                    {uploadTags.includes("feedback") && <Notice tone="warn">Che tên, ảnh đại diện và số điện thoại của khách trước khi tải lên.</Notice>}
                </div>
            )}
            {customs.length > 0 && (
                <div className="space-y-1">
                    <div className="text-[11px] font-medium text-muted-foreground">Tag tự đặt: gửi khi nào</div>
                    {customs.map((c, i) => (
                        <label key={c.name} className="flex items-center gap-2 text-xs">
                            <span className="w-28 shrink-0 truncate text-foreground">{c.name}</span>
                            <input className={cn(inputCls, "py-1 text-xs")} maxLength={300} value={c.when} disabled={!d.can_write} placeholder="Gửi khi khách…"
                                onChange={(e) => set({ custom_tags: customs.map((x, j) => (j === i ? { ...x, when: e.target.value } : x)) })} />
                        </label>
                    ))}
                    <p className="text-[11px] text-muted-foreground">Câu “gửi khi nào” lưu cùng hồ sơ (nút Lưu bên dưới).</p>
                </div>
            )}
            {suggest && (
                <div className="mt-3 space-y-3 rounded-lg border border-border p-2">
                    <p className="text-xs text-muted-foreground">Bấm vào ảnh đúng sản phẩm để thêm (kèm tag đang chọn ở trên). Ảnh landing page có thể in chữ quảng cáo, xem kỹ trước khi lấy.</p>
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
