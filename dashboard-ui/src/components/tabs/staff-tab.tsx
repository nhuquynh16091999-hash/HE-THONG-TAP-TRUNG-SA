"use client";

import { useState, useEffect, useCallback } from "react";
import { UserPlus, Pencil, RotateCcw, Loader2, AlertCircle, CheckCircle2, X, Trash2, Check, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import SearchableSelect from "@/components/ui/searchable-select";

// Nhân sự (23/12/2026) — ai chạy quảng cáo, ai làm sale: tên, vai, mã ghi trên tên camp, tên tài khoản POS, ngày vào /
// ngừng chạy. Máy dựa vào bảng này để tính số cho từng người (vòng báo cáo, mọi tab, bot Telegram). Lưu ở kho
// `staff_directory`, phủ lên talpha_rules.json — xem lib/talpha/staff-directory.ts. Trang còn chỉ ra "tên lạ": mã người
// chạy trên camp đang tiêu tiền, tag POS, tài khoản lên đơn mà chưa có trong bảng — gán một lần là hết.

type Role = "mkt" | "sale";
type Person = {
    key: string; display: string; full: string; roles: Role[];
    base_tokens: string[]; tokens: string[]; base_pos_rules: string[]; pos_names: string[];
    joined: string | null; inactive_from: string | null;
    source: "config" | "sua_tren_trang" | "them_tren_trang"; locked_marketer: boolean;
};
type UnknownRunner = { token: string; label: string; spend_vnd: number; campaigns: number; markets: string[]; example: string; last_day: string };
type UnknownName = { name: string; orders: number; last_day: string; shops: string[] };
type StaffData = {
    people: Person[];
    unknown: { days: number; runners: UnknownRunner[]; pos_tags: UnknownName[]; sellers: UnknownName[] } | null;
    unknown_error: string | null;
    cho_khoi_dong_lai: boolean; updated_at: string | null; updated_by: string | null;
};
type RestartMode = "tu_dong" | "tay" | "khong_can";
type Form = { key: string; display: string; full: string; mkt: boolean; sale: boolean; camp_tokens: string; pos_names: string; joined: string; inactive_from: string };
type FormState = { isNew: boolean; f: Form; person: Person | null; prefilled: string };

const SOURCE_LABEL: Record<Person["source"], string> = {
    config: "theo cấu hình",
    sua_tren_trang: "đã sửa trên trang",
    them_tren_trang: "thêm trên trang",
};
const EMPTY_FORM: Form = { key: "", display: "", full: "", mkt: true, sale: false, camp_tokens: "", pos_names: "", joined: "", inactive_from: "" };
const formFromPerson = (p: Person): Form => ({
    key: p.key, display: p.display, full: p.full, mkt: p.roles.includes("mkt"), sale: p.roles.includes("sale"),
    camp_tokens: p.tokens.join(", "), pos_names: p.pos_names.join("\n"), joined: p.joined || "", inactive_from: p.inactive_from || "",
});
const NEW_PERSON = "__moi__";

const day = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
const money = (n: number) => (n >= 1_000_000
    ? `${(n / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} triệu`
    : `${Math.round(n).toLocaleString("vi-VN")}đ`);
const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

export default function StaffTab() {
    const [data, setData] = useState<StaffData | null>(null);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [form, setForm] = useState<FormState | null>(null);
    const [saving, setSaving] = useState(false);
    const [formErrors, setFormErrors] = useState<string[]>([]);

    const load = useCallback(async () => {
        try {
            const r = await fetch("/api/talpha/staff", { cache: "no-store" });
            const j = await r.json();
            if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
            setData(j);
            setError("");
        } catch (e) {
            setError(e instanceof Error ? e.message : "Không tải được danh bạ nhân sự");
        }
    }, []);
    useEffect(() => { load(); }, [load]);

    const onSaved = (j: StaffData & { khoi_dong_lai: RestartMode }, headline: string) => {
        setData(j);
        const numbers = "Số từng người đổi theo từ vòng báo cáo kế tiếp (phút 20 mỗi giờ).";
        setNotice(j.khoi_dong_lai === "tu_dong"
            ? `${headline} Dashboard đang khởi động lại để áp dụng — tải lại trang sau khoảng 15 giây. ${numbers}`
            : j.khoi_dong_lai === "khong_can"
                ? `${headline} Không có gì khác so với trước nên không cần khởi động lại.`
                : `${headline} Khởi động lại dashboard (dừng rồi chạy lại npm run dev) để áp dụng. ${numbers}`);
    };

    const saveForm = async () => {
        if (!form) return;
        setSaving(true);
        setFormErrors([]);
        try {
            const f = form.f;
            const r = await fetch("/api/talpha/staff", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    la_moi: form.isNew,
                    nguoi: {
                        key: f.key, display: f.display, full: f.full,
                        roles: [...(f.mkt ? ["mkt"] : []), ...(f.sale ? ["sale"] : [])],
                        camp_tokens: f.camp_tokens, pos_names: f.pos_names, joined: f.joined, inactive_from: f.inactive_from,
                    },
                }),
            });
            const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
            if (!r.ok) { setFormErrors(j.loi || [j.error || `HTTP ${r.status}`]); return; }
            onSaved(j, form.isNew ? `Đã thêm ${f.display}.` : `Đã lưu ${f.display}.`);
            setForm(null);
        } catch {
            setFormErrors(["Không gửi được — kiểm mạng rồi thử lại"]);
        } finally {
            setSaving(false);
        }
    };

    const removeEntry = async (p: Person) => {
        const text = p.source === "them_tren_trang"
            ? `Xoá ${p.display} khỏi danh bạ? Camp và đơn mang tên người này sẽ thành "tên lạ", không tính cho ai. Người đã có chi tiêu quảng cáo thì máy không cho xoá — muốn dừng tính số hãy nhập "Ngừng chạy từ".`
            : `Bỏ mọi chỗ đã sửa trên trang của ${p.display}, quay về đúng cấu hình gốc? Mã camp và tên tài khoản POS thêm trên trang của người này sẽ mất.`;
        if (!confirm(text)) return;
        setError("");
        setNotice("");
        const r = await fetch(`/api/talpha/staff?key=${encodeURIComponent(p.key)}`, { method: "DELETE" });
        const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
        if (!r.ok) setError(j.error || `HTTP ${r.status}`);
        else onSaved(j, p.source === "them_tren_trang" ? `Đã xoá ${p.display}.` : `Đã đưa ${p.display} về cấu hình gốc.`);
    };

    /** Gán một tên lạ: mở form của người được chọn (hoặc form người mới) với mã / tên đã điền sẵn — bấm Lưu là xong. */
    const assign = (target: string, kind: "camp" | "pos" | "seller", value: string) => {
        setFormErrors([]);
        setNotice("");
        const what = kind === "camp" ? `mã camp “${value}”` : `tài khoản POS “${value}”`;
        if (target === NEW_PERSON) {
            const f: Form = { ...EMPTY_FORM, display: value, mkt: kind !== "seller", sale: kind === "seller", joined: "" };
            if (kind === "camp") f.camp_tokens = value; else f.pos_names = value;
            setForm({ isNew: true, f, person: null, prefilled: `Đã điền sẵn ${what}. Sửa lại tên hiển thị cho đúng rồi bấm Thêm.` });
            return;
        }
        const p = data?.people.find((x) => x.key === target);
        if (!p) return;
        const f = formFromPerson(p);
        if (kind === "camp") {
            f.camp_tokens = [f.camp_tokens, value].filter(Boolean).join(", ");
            f.mkt = true;
        } else {
            f.pos_names = [f.pos_names, value].filter(Boolean).join("\n");
        }
        setForm({ isNew: false, f, person: p, prefilled: `Đã điền sẵn ${what} cho ${p.display} — bấm Lưu để nhận.` });
    };

    if (!data && !error) {
        return (
            <div className="flex items-center justify-center py-20">
                <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
            </div>
        );
    }

    const people = data?.people || [];
    const unknown = data?.unknown;
    const unknownCount = unknown ? unknown.runners.length + unknown.pos_tags.length + unknown.sellers.length : 0;
    const options = (onlyMarketers: boolean) => [
        { value: NEW_PERSON, label: "＋ Người mới", hint: "thêm vào danh bạ" },
        ...people.filter((p) => !onlyMarketers || p.roles.includes("mkt"))
            .map((p) => ({ value: p.key, label: p.display, hint: p.roles.map((r) => (r === "mkt" ? "MKT" : "Sale")).join(" + ") })),
    ];

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-2xl">
                    <h2 className="text-lg font-bold text-foreground">Nhân sự</h2>
                    <p className="text-sm text-slate-400">
                        Ai chạy quảng cáo, ai làm sale. Máy dựa vào bảng này để tính số cho từng người ở mọi tab và tin Telegram:
                        mã ghi trên tên camp cho biết camp của ai, tên tài khoản POS cho biết đơn của ai. Có người mới, đổi mã,
                        đổi tài khoản thì sửa ở đây — không cần sửa code.
                    </p>
                </div>
                <button
                    onClick={() => { setFormErrors([]); setNotice(""); setForm({ isNew: true, f: { ...EMPTY_FORM, joined: today() }, person: null, prefilled: "" }); }}
                    className="flex items-center gap-2 rounded-xl bg-indigo-500 hover:bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors shadow-lg shadow-indigo-500/25"
                >
                    <UserPlus className="h-4 w-4" />
                    Thêm người
                </button>
            </div>

            {notice && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{notice}</span>
                </div>
            )}
            {data?.cho_khoi_dong_lai && !notice && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-500">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>Danh bạ đã đổi nhưng dashboard chưa khởi động lại — các tab đang chạy bằng danh bạ cũ. Máy tự khởi động lại trong ít phút; chưa thấy thì báo người quản trị máy chủ.</span>
                </div>
            )}
            {error && (
                <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {form && (
                <StaffForm
                    form={form} saving={saving} errors={formErrors}
                    onChange={(f) => setForm({ ...form, f })} onSave={saveForm} onCancel={() => setForm(null)}
                />
            )}

            {unknown && unknownCount > 0 && (
                <section className="space-y-4 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4">
                    <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                        <div>
                            <h3 className="text-sm font-bold text-foreground">Tên máy chưa nhận ra — {unknown.days} ngày gần đây</h3>
                            <p className="text-xs text-slate-400">
                                Chọn người ở ô bên phải từng dòng: máy mở sẵn form của người đó với mã / tên đã điền, bấm Lưu là từ vòng báo cáo kế tiếp số về đúng người.
                            </p>
                        </div>
                    </div>

                    {unknown.runners.length > 0 && (
                        <UnknownBlock
                            title="Camp đang tiêu tiền mà máy không biết của ai"
                            note="Tiền quảng cáo của các camp này hiện KHÔNG vào báo cáo theo người và tin Telegram."
                        >
                            {unknown.runners.map((u) => (
                                <UnknownRow key={`c-${u.token}`}
                                    name={u.token ? u.label : "Tên camp không theo quy ước"}
                                    figures={`${money(u.spend_vnd)} · ${u.campaigns} camp${u.markets.length ? ` · ${u.markets.join(", ")}` : ""}`}
                                    detail={`${u.example}${u.last_day ? ` · chạy gần nhất ${day(u.last_day)}` : ""}`}
                                >
                                    {u.token
                                        ? <AssignSelect options={options(true)} label={`Gán mã camp ${u.label}`} onPick={(k) => assign(k, "camp", u.label)} />
                                        : <span className="text-xs text-slate-500">Không phải mã của ai — sửa tên camp trên Meta: Nước / Người chạy / …</span>}
                                </UnknownRow>
                            ))}
                        </UnknownBlock>
                    )}
                    {unknown.pos_tags.length > 0 && (
                        <UnknownBlock
                            title="Tên người chạy gắn trên đơn POS chưa có trong danh bạ"
                            note="Đơn có mã quảng cáo vẫn về chủ camp. Đơn KHÔNG có mã mà gắn tên này thì đang nằm ở “(không gán)”."
                        >
                            {unknown.pos_tags.map((u) => (
                                <UnknownRow key={`t-${u.name}`} name={u.name}
                                    figures={`${u.orders.toLocaleString("vi-VN")} đơn${u.shops.length ? ` · ${u.shops.join(", ")}` : ""}`}
                                    detail={u.last_day ? `đơn gần nhất ${day(u.last_day)}` : ""}
                                >
                                    <AssignSelect options={options(false)} label={`Gán tài khoản POS ${u.name}`} onPick={(k) => assign(k, "pos", u.name)} />
                                </UnknownRow>
                            ))}
                        </UnknownBlock>
                    )}
                    {unknown.sellers.length > 0 && (
                        <UnknownBlock
                            title="Tài khoản POS đang lên đơn chưa có trong danh bạ"
                            note="Chưa đổi số nào — khai để biết tài khoản nào là của ai (cần cho việc tính số của sale)."
                        >
                            {unknown.sellers.map((u) => (
                                <UnknownRow key={`s-${u.name}`} name={u.name}
                                    figures={`${u.orders.toLocaleString("vi-VN")} đơn${u.shops.length ? ` · ${u.shops.join(", ")}` : ""}`}
                                    detail={u.last_day ? `đơn gần nhất ${day(u.last_day)}` : ""}
                                >
                                    <AssignSelect options={options(false)} label={`Gán tài khoản POS ${u.name}`} onPick={(k) => assign(k, "seller", u.name)} />
                                </UnknownRow>
                            ))}
                        </UnknownBlock>
                    )}
                </section>
            )}
            {unknown && unknownCount === 0 && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.06] px-4 py-3 text-sm text-emerald-500">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{unknown.days} ngày gần đây không có tên lạ: mọi camp đang tiêu tiền, mọi tên gắn trên đơn, mọi tài khoản lên đơn đều có trong danh bạ.</span>
                </div>
            )}
            {data?.unknown_error && (
                <p className="text-xs text-amber-500">Chưa soát được tên lạ lúc này ({data.unknown_error}). Danh bạ bên dưới vẫn đúng.</p>
            )}

            <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-white/[0.02]">
                <table className="w-full min-w-[760px] text-sm">
                    <thead>
                        <tr className="border-b border-white/[0.08] text-left text-xs text-slate-500">
                            <th className="px-4 py-2.5 font-medium">Tên</th>
                            <th className="px-3 py-2.5 font-medium">Vai</th>
                            <th className="px-3 py-2.5 font-medium">Mã trên tên camp</th>
                            <th className="px-3 py-2.5 font-medium">Tài khoản POS</th>
                            <th className="px-3 py-2.5 font-medium">Tình trạng</th>
                            <th className="px-4 py-2.5" />
                        </tr>
                    </thead>
                    <tbody>
                        {people.map((p) => (
                            <tr key={p.key} className={cn("border-b border-white/[0.05] align-top last:border-0", p.inactive_from && "opacity-70")}>
                                <td className="px-4 py-3">
                                    <p className="font-semibold text-foreground">{p.display}</p>
                                    <p className="text-xs text-slate-500">
                                        {p.full && p.full !== p.display ? `${p.full} · ` : ""}{SOURCE_LABEL[p.source]}
                                    </p>
                                </td>
                                <td className="px-3 py-3">
                                    <div className="flex flex-wrap gap-1">
                                        {p.roles.includes("mkt") && <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-xs font-semibold text-indigo-400">MKT</span>}
                                        {p.roles.includes("sale") && <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-500">Sale</span>}
                                    </div>
                                </td>
                                <td className="px-3 py-3">
                                    <Chips base={p.base_tokens} added={p.tokens} empty={p.roles.includes("mkt") ? "chưa có mã — camp của người này sẽ là tên lạ" : "—"} warn={p.roles.includes("mkt")} />
                                </td>
                                <td className="px-3 py-3">
                                    <Chips base={p.base_pos_rules} added={p.pos_names} empty="—" />
                                </td>
                                <td className="px-3 py-3 text-xs">
                                    {p.inactive_from
                                        ? <span className="text-amber-500">Ngừng chạy từ {day(p.inactive_from)}<span className="block text-slate-500">số mang tên người này tính cho người cầm nước</span></span>
                                        : <span className="text-emerald-500">Đang làm</span>}
                                    {p.joined && <span className="block text-slate-500">vào {day(p.joined)}</span>}
                                </td>
                                <td className="px-4 py-3">
                                    <div className="flex justify-end gap-1.5">
                                        <button
                                            onClick={() => { setFormErrors([]); setNotice(""); setForm({ isNew: false, f: formFromPerson(p), person: p, prefilled: "" }); }}
                                            className="flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-foreground hover:bg-white/[0.06]">
                                            <Pencil className="h-3 w-3" /> Sửa
                                        </button>
                                        {p.source === "sua_tren_trang" && (
                                            <button onClick={() => removeEntry(p)} title="Bỏ sửa trên trang, về cấu hình gốc" aria-label={`Bỏ sửa trên trang của ${p.display}`}
                                                className="rounded-lg px-2 py-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-foreground">
                                                <RotateCcw className="h-3.5 w-3.5" />
                                            </button>
                                        )}
                                        {p.source === "them_tren_trang" && (
                                            <button onClick={() => removeEntry(p)} title="Xoá khỏi danh bạ" aria-label={`Xoá ${p.display} khỏi danh bạ`}
                                                className="rounded-lg px-2 py-1.5 text-rose-500 hover:bg-rose-500/10">
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                        )}
                                    </div>
                                </td>
                            </tr>
                        ))}
                        {!people.length && (
                            <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">Chưa có ai trong danh bạ.</td></tr>
                        )}
                    </tbody>
                </table>
            </div>

            <p className="text-xs text-slate-500">
                Ô xám = khai sẵn trong cấu hình (chỉ xem) · ô tím = thêm trên trang.
                {data?.updated_at
                    ? ` Sửa trên trang lần cuối: ${new Date(data.updated_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}${data.updated_by ? ` · ${data.updated_by}` : ""}.`
                    : ""}
            </p>
        </div>
    );
}

function Chips({ base, added, empty, warn = false }: { base: string[]; added: string[]; empty: string; warn?: boolean }) {
    if (!base.length && !added.length) return <span className={cn("text-xs", warn ? "text-amber-500" : "text-slate-500")}>{empty}</span>;
    return (
        <div className="flex max-w-[260px] flex-wrap gap-1">
            {base.map((t) => <span key={`b-${t}`} className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-slate-300">{t}</span>)}
            {added.map((t) => <span key={`a-${t}`} className="rounded-md bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[11px] text-indigo-300">{t}</span>)}
        </div>
    );
}

function UnknownBlock({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
    return (
        <div className="space-y-1.5">
            <p className="text-xs font-semibold text-foreground">{title}</p>
            <p className="text-[11px] text-slate-500">{note}</p>
            <ul className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-background/40">{children}</ul>
        </div>
    );
}

function UnknownRow({ name, figures, detail, children }: { name: string; figures: string; detail: string; children: React.ReactNode }) {
    return (
        <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2">
            <div className="min-w-0 flex-1">
                <p className="text-sm">
                    <span className="font-mono font-semibold text-foreground">{name}</span>
                    <span className="ml-2 text-xs tabular-nums text-slate-400">{figures}</span>
                </p>
                {detail && <p className="truncate text-[11px] text-slate-500" title={detail}>{detail}</p>}
            </div>
            <div className="w-44 shrink-0">{children}</div>
        </li>
    );
}

function AssignSelect({ options, label, onPick }: { options: { value: string; label: string; hint?: string }[]; label: string; onPick: (key: string) => void }) {
    return (
        <SearchableSelect ariaLabel={label} placeholder="Của ai?" searchPlaceholder="Gõ tên để tìm…" align="right"
            options={options} onChange={onPick}
        />
    );
}

function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
    return (
        <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">{label}</span>
            {children}
            {hint && <span className="block text-[11px] leading-snug text-slate-500">{hint}</span>}
        </label>
    );
}

const INPUT_CLASS = "w-full rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-sm text-foreground placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60";

function StaffForm({ form, saving, errors, onChange, onSave, onCancel }: {
    form: FormState; saving: boolean; errors: string[];
    onChange: (f: Form) => void; onSave: () => void; onCancel: () => void;
}) {
    const { isNew, f, person, prefilled } = form;
    const text = (k: "key" | "display" | "full" | "camp_tokens" | "pos_names" | "joined" | "inactive_from") => ({
        id: `ns-${k}`,
        value: f[k],
        onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ ...f, [k]: e.target.value }),
    });
    // Esc là đóng (trừ lúc đang lưu — đóng giữa chừng không biết đã lưu hay chưa).
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape" && !saving) onCancel(); };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [saving, onCancel]);
    const lockedMkt = !!person?.locked_marketer;
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
            <div role="dialog" aria-modal="true" aria-labelledby="ns-tieu-de"
                className="dark mx-3 flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#24211C] text-foreground shadow-2xl [color-scheme:dark]">
                <div className="flex shrink-0 items-center justify-between border-b border-white/[0.06] px-6 py-4">
                    <h3 id="ns-tieu-de" className="text-lg font-bold text-white">{isNew ? "Thêm người" : `Sửa ${person?.display || f.display}`}</h3>
                    <button onClick={onCancel} disabled={saving} aria-label="Đóng"
                        className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50">
                        <X className="h-5 w-5" />
                    </button>
                </div>
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
                    {prefilled && (
                        <p className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-300">{prefilled}</p>
                    )}
                    <div className="grid gap-4 sm:grid-cols-2">
                        <Field label="Tên hiển thị" hint="Tên ngắn hiện trên mọi báo cáo và tin Telegram (vd Hường, Sỹ Anh).">
                            <input {...text("display")} placeholder="Hường" autoFocus={isNew} className={INPUT_CLASS} />
                        </Field>
                        <Field label="Họ tên đầy đủ" hint="Không bắt buộc.">
                            <input {...text("full")} placeholder="Nguyễn Thị Hường" className={INPUT_CLASS} />
                        </Field>
                    </div>

                    <div className="space-y-1.5">
                        <span className="text-xs font-medium text-slate-300">Vai</span>
                        <div className="grid gap-2 sm:grid-cols-2">
                            <RoleBox checked={f.mkt} disabled={lockedMkt} onChange={(v) => onChange({ ...f, mkt: v })}
                                title="MKT — chạy quảng cáo"
                                note={lockedMkt ? "Có sẵn trong cấu hình nên không bỏ được. Muốn dừng tính số: nhập “Ngừng chạy từ”." : "Camp mang mã của người này và đơn từ camp đó tính cho họ."} />
                            <RoleBox checked={f.sale} onChange={(v) => onChange({ ...f, sale: v })}
                                title="Sale — chốt đơn"
                                note="Tài khoản POS của người này là tài khoản lên đơn. Người chỉ làm Sale thì tên họ gắn trên đơn không tính thành số quảng cáo." />
                        </div>
                    </div>

                    <Field label="Mã trên tên camp"
                        hint={<>Chữ ghi ở ô người chạy, ngay sau ô nước: <span className="font-mono">TW/<b>HUONG</b>/PHI/…</span> Nhiều mã cách nhau dấu phẩy; viết hoa hay thường, có dấu chấm hay không đều như nhau. Chỉ người có vai MKT mới có mã.</>}>
                        {!!person?.base_tokens.length && (
                            <span className="flex flex-wrap items-center gap-1 pb-1 text-[11px] text-slate-500">
                                Có sẵn trong cấu hình:
                                {person.base_tokens.map((t) => <span key={t} className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-slate-300">{t}</span>)}
                            </span>
                        )}
                        <input {...text("camp_tokens")} disabled={!f.mkt} placeholder={person?.base_tokens.length ? "Mã thêm (nếu có)" : "HUONG, HƯỜNG"} className={cn(INPUT_CLASS, "font-mono uppercase")} />
                    </Field>

                    <Field label="Tên tài khoản POS"
                        hint="Tên đúng như hiện trên POS (ở ô người chạy / người lên đơn), mỗi tên một dòng. Máy so nguyên tên, không phân biệt hoa thường.">
                        {!!person?.base_pos_rules.length && (
                            <span className="flex flex-wrap items-center gap-1 pb-1 text-[11px] text-slate-500">
                                Cấu hình đang nhận tên có chứa:
                                {person.base_pos_rules.map((t) => <span key={t} className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-slate-300">{t}</span>)}
                            </span>
                        )}
                        <textarea {...text("pos_names")} rows={3} placeholder={"Lê Xuyến Nguyên\nToasty's Weird"} className={cn(INPUT_CLASS, "resize-y")} />
                    </Field>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <Field label="Ngày vào" hint="Để ghi nhớ, không làm đổi số.">
                            <input {...text("joined")} type="date" className={INPUT_CLASS} />
                        </Field>
                        <Field label="Ngừng chạy từ"
                            hint="Người nghỉ / thôi chạy quảng cáo: từ ngày này số mang tên họ tính cho người cầm nước. Số trước ngày đó giữ nguyên. Bỏ trống = đang chạy.">
                            <input {...text("inactive_from")} type="date" disabled={!f.mkt} className={INPUT_CLASS} />
                        </Field>
                    </div>

                    {isNew && (
                        <Field label="Mã người (không bắt buộc)" hint="Chữ không dấu, bắt đầu bằng chữ, 2–24 ký tự. Bỏ trống thì máy tự đặt từ tên hiển thị. Không đổi được sau khi lưu.">
                            <input {...text("key")} placeholder="tự đặt" className={cn(INPUT_CLASS, "font-mono sm:max-w-xs")} />
                        </Field>
                    )}
                </div>
                {/* Lỗi nằm NGOÀI phần cuộn, ngay trên hàng nút: form dài, để trong phần cuộn thì bấm Lưu xong không thấy gì đổi. */}
                {errors.length > 0 && (
                    <ul role="alert" className="mx-6 mb-3 max-h-32 shrink-0 space-y-1 overflow-y-auto rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-xs text-red-400">
                        {errors.map((x) => <li key={x}>{x}</li>)}
                    </ul>
                )}
                <div className="flex shrink-0 items-center justify-end gap-3 border-t border-white/[0.06] px-6 py-4">
                    <button onClick={onCancel} disabled={saving}
                        className="rounded-xl px-4 py-2.5 text-sm font-medium text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white">
                        Huỷ
                    </button>
                    <button onClick={onSave} disabled={saving}
                        className="flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition-colors hover:bg-indigo-600 disabled:opacity-50">
                        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                        {saving ? "Đang soát…" : isNew ? "Thêm" : "Lưu"}
                    </button>
                </div>
            </div>
        </div>
    );
}

function RoleBox({ checked, disabled = false, onChange, title, note }: {
    checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; title: string; note: string;
}) {
    return (
        <label className={cn("flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors",
            checked ? "border-indigo-500/50 bg-indigo-500/10" : "border-white/[0.1] bg-white/[0.02]", disabled && "cursor-not-allowed opacity-80")}>
            <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-500" />
            <span>
                <span className="block text-sm font-semibold text-foreground">{title}</span>
                <span className="block text-[11px] leading-snug text-slate-500">{note}</span>
            </span>
        </label>
    );
}
