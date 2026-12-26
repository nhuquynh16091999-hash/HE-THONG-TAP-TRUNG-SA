"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, Check, Loader2, Lock, Pencil, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/utils";

// ═══════════════════════════════════════════════════════════════════
// /admin → Phân quyền (22/12/2026): bảng VAI TRÒ × MỤC. Tích ô nào thì vai đó thấy mục đó — lưu là có hiệu lực ngay,
// không phải sửa code hay deploy. Sỹ Anh chốt cùng ngày: chỉ HAI cấp — Giám đốc (thấy hết, cố định) và Nhân viên (tích ở
// đây). Máy chủ (access-rules.ts → normalizeRoles) vẫn nhận nhiều vai; muốn thêm cấp thì thêm nút tạo vai ở trang này.
//
//   • Vai trò  → thấy MỤC nào (bảng này).           Lưu ở kho `access_roles` (lib/talpha/access-roles-store.ts).
//   • Team     → thấy NƯỚC nào (Quản lý User).      Team gồm nước nào: /admin → Thị trường.
//   • Mục khoá 🔒 / mục ai cũng thấy: khai ở lib/talpha/nav-config.ts (`access`) — trang này chỉ hiện, không sửa.
//
// Trang chỉ để NHẬP; chặn thật ở máy chủ (proxy.ts + access-rules.ts), route /api/talpha/access-roles soát lại mọi thứ gửi lên.
// ═══════════════════════════════════════════════════════════════════

type Role = { key: string; label: string; desc: string; full: boolean; admin: boolean; tabs: string[]; protected: boolean };
type Tab = { id: string; label: string; access: "role" | "personal" | "director"; lock_note: string };
type Group = { id: string; label: string; emoji: string; tabs: Tab[] };
type Team = { key: string; name: string; markets: string[] };
type UserLite = { id: string; name: string; role: string; teams: string[]; status: string };
type Payload = {
    roles: Role[]; defaults: Role[]; customized: boolean; updated_at: string | null; updated_by: string | null;
    groups: Group[]; teams: Team[]; users: UserLite[];
};

/** Phần của vai trò gửi lên máy chủ — cũng là thứ đem so để biết có thay đổi chưa lưu. */
const editable = (roles: Role[]) => Object.fromEntries(roles.filter((r) => !r.protected).map((r) => [
    r.key, { label: r.label, desc: r.desc, full: r.full, admin: r.full && r.admin, tabs: r.full ? [] : [...r.tabs].sort() },
]));

const fmtTime = (iso: string | null) => {
    if (!iso) return "";
    const d = new Date(iso);
    return `${d.toLocaleDateString("vi-VN")} ${d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`;
};

export default function PermissionsTab() {
    const [data, setData] = useState<Payload | null>(null);
    const [roles, setRoles] = useState<Role[]>([]);
    const [error, setError] = useState("");
    const [saveError, setSaveError] = useState("");
    const [saving, setSaving] = useState(false);
    const [savedAt, setSavedAt] = useState(0);
    /** Khung đổi tên / mô tả một vai trò. */
    const [form, setForm] = useState<{ key: string; label: string; desc: string } | null>(null);
    const [formError, setFormError] = useState("");

    const accept = useCallback((p: Payload) => { setData(p); setRoles(p.roles.map((r) => ({ ...r, tabs: [...r.tabs] }))); }, []);

    useEffect(() => {
        fetch("/api/talpha/access-roles", { cache: "no-store" })
            .then(async (r) => { if (!r.ok) throw new Error((await r.json()).error || "Lỗi"); return r.json(); })
            .then(accept)
            .catch((e) => setError(e.message || "Không tải được phân quyền"));
    }, [accept]);

    const dirty = useMemo(
        () => !!data && JSON.stringify(editable(roles)) !== JSON.stringify(editable(data.roles)), [roles, data]);

    // Rời trang khi còn thay đổi chưa lưu thì trình duyệt hỏi lại.
    useEffect(() => {
        if (!dirty) return;
        const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [dirty]);

    const patch = (key: string, change: (r: Role) => Role) => {
        setSaveError("");
        setRoles((prev) => prev.map((r) => (r.key === key && !r.protected ? change(r) : r)));
    };

    const toggleTab = (key: string, tab: string) => patch(key, (r) => ({
        ...r, tabs: r.tabs.includes(tab) ? r.tabs.filter((t) => t !== tab) : [...r.tabs, tab],
    }));

    /** Bấm tên mục lớn: tích / bỏ cả mục cho một vai. */
    const toggleGroup = (key: string, g: Group) => patch(key, (r) => {
        const ids = g.tabs.filter((t) => t.access === "role").map((t) => t.id);
        const all = ids.every((t) => r.tabs.includes(t));
        return { ...r, tabs: all ? r.tabs.filter((t) => !ids.includes(t)) : [...new Set([...r.tabs, ...ids])] };
    });

    const usersOf = (key: string) => (data?.users || []).filter((u) => u.role === key);

    const submitForm = (e: React.FormEvent) => {
        e.preventDefault();
        if (!form) return;
        const label = form.label.trim();
        if (!label) return setFormError("Nhập tên vai trò");
        if (roles.some((r) => r.key !== form.key && r.label.trim().toLowerCase() === label.toLowerCase())) {
            return setFormError(`Đã có vai trò tên "${label}"`);
        }
        patch(form.key, (r) => ({ ...r, label, desc: form.desc.trim() }));
        setSaveError("");
        setForm(null);
    };

    const send = async (method: "PUT" | "DELETE") => {
        setSaving(true);
        setSaveError("");
        try {
            const r = await fetch("/api/talpha/access-roles", {
                method,
                headers: { "Content-Type": "application/json" },
                ...(method === "PUT" ? { body: JSON.stringify({ roles: editable(roles) }) } : {}),
            });
            const j = await r.json();
            if (!r.ok) throw new Error(j.error || "Không lưu được");
            accept(j);
            setSavedAt(Date.now());
            setTimeout(() => setSavedAt(0), 4000);   // dòng "Đã lưu" tự ẩn
        } catch (e) {
            setSaveError(e instanceof Error ? e.message : "Không lưu được");
        } finally {
            setSaving(false);
        }
    };

    const resetDefaults = () => {
        if (!confirm("Khôi phục phân quyền MẶC ĐỊNH?\n\nMọi ô tích đã sửa trên trang này sẽ mất, quay về bản gốc của hệ thống.")) return;
        send("DELETE");
    };

    if (error) {
        return <div className="flex items-center justify-center py-20 text-red-400"><AlertCircle className="mr-2 h-5 w-5" />{error}</div>;
    }
    if (!data) {
        return <div className="flex items-center justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-indigo-500" /></div>;
    }

    const teamName = (u: UserLite) => {
        if (roles.find((r) => r.key === u.role)?.full) return "mọi nước";
        if (u.teams.includes("*")) return "mọi team";
        return u.teams.map((k) => data.teams.find((t) => t.key === k)?.name || k).join(" · ") || "chưa giao team";
    };
    const unknownRoleUsers = data.users.filter((u) => !roles.some((r) => r.key === u.role));
    const justSaved = !dirty && savedAt > 0;

    return (
        <div className="space-y-6 pb-20">
            {/* Cách đọc */}
            <div className="rounded-xl border border-border bg-card/60 p-4 text-sm text-muted-foreground">
                <p className="mb-2 font-semibold text-foreground">Hai cấp: Giám đốc thấy hết · Nhân viên thấy mục được tích</p>
                <ul className="space-y-1">
                    <li><b className="text-foreground">Nhân viên thấy mục nào.</b> Tích ô ở bảng dưới rồi bấm Lưu — có hiệu lực ngay ở lượt bấm kế tiếp của người đó.</li>
                    <li><b className="text-foreground">Nhân viên thấy nước nào.</b> Theo team của từng người — giao cấp và team cho từng tài khoản ở{" "}
                        <Link href="/admin/users" className="text-indigo-400 hover:underline">Quản lý User</Link>; team gồm nước nào sửa ở{" "}
                        <Link href="/admin/markets" className="text-indigo-400 hover:underline">Thị trường</Link>.</li>
                    <li><Lock className="mr-1 inline h-3.5 w-3.5" /><b className="text-foreground">Mục khoá</b> là số chung cả công ty (chưa tách theo nước) — chỉ Giám đốc thấy. Vào Quản trị cũng chỉ Giám đốc.</li>
                </ul>
            </div>

            {/* Thanh công cụ */}
            <div className="flex flex-wrap items-center gap-3">
                <p className="text-xs text-muted-foreground">
                    {data.customized
                        ? <>Sửa lần cuối {fmtTime(data.updated_at)}{data.updated_by ? <> · {data.updated_by}</> : null}</>
                        : "Đang dùng bản mặc định của hệ thống"}
                </p>
                {data.customized && (
                    <button onClick={resetDefaults} disabled={saving}
                        className="ml-auto flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50">
                        <RotateCcw className="h-3.5 w-3.5" /> Khôi phục mặc định
                    </button>
                )}
            </div>

            {/* Bảng vai trò × mục */}
            <div className="overflow-x-auto rounded-xl border border-border bg-card/40">
                <table className="w-full border-collapse text-sm">
                    <thead>
                        <tr className="border-b border-border">
                            <th className="sticky left-0 z-10 min-w-[270px] bg-card px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">Mục</th>
                            {roles.map((r) => (
                                <th key={r.key} className="min-w-[112px] px-3 py-3 text-center align-top">
                                    <p className="text-sm font-semibold text-foreground" title={r.desc || undefined}>{r.label}</p>
                                    <p className="mt-0.5 text-[11px] font-normal text-muted-foreground">{usersOf(r.key).length} tài khoản</p>
                                    {r.protected ? (
                                        <p className="mt-1 text-[11px] font-normal text-muted-foreground" title="Giám đốc luôn thấy hết và vào được Quản trị — không sửa được, để không ai lỡ tay tự khoá cửa"><Lock className="mr-0.5 inline h-3 w-3" />cố định</p>
                                    ) : (
                                        <div className="mt-1 flex justify-center gap-1">
                                            <button title="Đổi tên / mô tả" onClick={() => { setFormError(""); setForm({ key: r.key, label: r.label, desc: r.desc }); }}
                                                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><Pencil className="h-3.5 w-3.5" /></button>
                                        </div>
                                    )}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {data.groups.map((g) => (
                            <Fragment key={g.id}>
                                <tr className="border-b border-border/60 bg-muted/40">
                                    <td className="sticky left-0 z-10 bg-muted px-4 py-1.5 text-xs font-semibold text-foreground">{g.emoji} {g.label}</td>
                                    {roles.map((r) => {
                                        const can = !r.protected && !r.full && g.tabs.length > 1 && g.tabs.some((t) => t.access === "role");
                                        return (
                                            <td key={r.key} className="px-3 py-1.5 text-center">
                                                {can && (
                                                    <button onClick={() => toggleGroup(r.key, g)} className="text-[11px] text-muted-foreground hover:text-indigo-400 hover:underline">
                                                        cả mục
                                                    </button>
                                                )}
                                            </td>
                                        );
                                    })}
                                </tr>
                                {g.tabs.map((t) => (
                                    <tr key={t.id} className="border-b border-border/40 hover:bg-muted/20">
                                        <td className="sticky left-0 z-10 bg-card px-4 py-2 pl-7">
                                            <span className="text-foreground">{t.label}</span>
                                            {t.access === "director" && (
                                                <span className="ml-2 inline-flex items-center gap-0.5 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-500" title={t.lock_note}>
                                                    <Lock className="h-2.5 w-2.5" /> khoá
                                                </span>
                                            )}
                                            {t.access === "personal" && (
                                                <span className="ml-2 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-500">ai cũng thấy</span>
                                            )}
                                            {t.access === "director" && t.lock_note && <p className="text-[11px] text-muted-foreground">{t.lock_note}</p>}
                                        </td>
                                        {roles.map((r) => (
                                            <td key={r.key} className="px-3 py-2 text-center">
                                                {t.access === "personal" || r.full
                                                    ? <Check className="mx-auto h-4 w-4 text-emerald-500/70" aria-label="Thấy" />
                                                    : t.access === "director"
                                                        ? <Lock className="mx-auto h-3.5 w-3.5 text-muted-foreground/40" aria-label="Khoá" />
                                                        : <Box checked={r.tabs.includes(t.id)} onChange={() => toggleTab(r.key, t.id)} label={`${t.label} — ${r.label}`} />}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </Fragment>
                        ))}
                    </tbody>
                </table>
            </div>

            {/* Ai đang mang vai nào */}
            <div className="rounded-xl border border-border bg-card/40 p-4">
                <div className="mb-3 flex items-center justify-between">
                    <p className="text-sm font-semibold text-foreground">Tài khoản theo vai trò</p>
                    <Link href="/admin/users" className="text-xs text-indigo-400 hover:underline">Đổi vai / team ở Quản lý User →</Link>
                </div>
                <div className="space-y-2.5">
                    {roles.map((r) => (
                        <div key={r.key} className="flex items-baseline gap-2 text-sm">
                            <span className="w-40 shrink-0 font-medium text-foreground">{r.label}</span>
                            <div className="flex min-w-0 flex-1 flex-wrap gap-x-2 gap-y-1.5">
                                {usersOf(r.key).length === 0 && <span className="text-xs text-muted-foreground">— chưa có ai —</span>}
                                {usersOf(r.key).map((u) => (
                                    <span key={u.id} className={cn("rounded-lg border border-border px-2 py-0.5 text-xs", u.status === "pending" ? "text-muted-foreground line-through" : "text-foreground")}>
                                        {u.name} <span className="text-muted-foreground">· {teamName(u)}</span>
                                    </span>
                                ))}
                            </div>
                        </div>
                    ))}
                    {unknownRoleUsers.length > 0 && (
                        <p className="rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                            Tài khoản mang vai không còn tồn tại (đăng nhập vào không thấy gì): {unknownRoleUsers.map((u) => `${u.name} (${u.role})`).join(", ")}
                        </p>
                    )}
                </div>
            </div>

            {/* Thanh lưu — dính đáy khi có thay đổi */}
            {(dirty || saveError || justSaved) && (
                <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/95 px-4 py-3 backdrop-blur md:left-64">
                    <div className="flex flex-wrap items-center gap-3">
                        {saveError
                            ? <p className="flex items-center gap-1.5 text-sm text-red-400"><AlertCircle className="h-4 w-4 shrink-0" />{saveError}</p>
                            : dirty
                                ? <p className="text-sm text-foreground">Có thay đổi chưa lưu</p>
                                : <p className="flex items-center gap-1.5 text-sm text-emerald-500"><Check className="h-4 w-4" />Đã lưu — có hiệu lực ngay</p>}
                        {dirty && (
                            <div className="ml-auto flex gap-2">
                                <button onClick={() => { setRoles(data.roles.map((r) => ({ ...r, tabs: [...r.tabs] }))); setSaveError(""); }} disabled={saving}
                                    className="rounded-xl px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50">
                                    Bỏ thay đổi
                                </button>
                                <button onClick={() => send("PUT")} disabled={saving}
                                    className="flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:opacity-50">
                                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Lưu phân quyền
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Khung thêm / đổi tên vai trò */}
            {form && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
                    <div className="mx-3 w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#24211C] shadow-2xl [color-scheme:dark]">
                        <div className="flex items-center justify-between border-b border-white/[0.06] px-6 py-4">
                            <h3 className="text-lg font-bold text-white">Đổi tên vai trò</h3>
                            <button onClick={() => setForm(null)} className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button>
                        </div>
                        <form onSubmit={submitForm} className="space-y-4 p-6">
                            {formError && (
                                <div className="flex items-center gap-2 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
                                    <AlertCircle className="h-4 w-4 shrink-0" />{formError}
                                </div>
                            )}
                            <div>
                                <label className="mb-1.5 block text-sm font-medium text-slate-300">Tên vai trò</label>
                                <input autoFocus value={form.label} maxLength={40} onChange={(e) => setForm({ ...form, label: e.target.value })}
                                    placeholder="vd: Kế toán, CSKH, Thực tập sinh"
                                    className="w-full rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 py-2.5 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/40" />
                            </div>
                            <div>
                                <label className="mb-1.5 block text-sm font-medium text-slate-300">Mô tả <span className="font-normal text-slate-500">(hiện khi chọn vai cho tài khoản)</span></label>
                                <input value={form.desc} maxLength={200} onChange={(e) => setForm({ ...form, desc: e.target.value })}
                                    className="w-full rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 py-2.5 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/40" />
                            </div>
                            <div className="flex justify-end gap-3 pt-2">
                                <button type="button" onClick={() => setForm(null)} className="rounded-xl px-4 py-2.5 text-sm font-medium text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white">Hủy</button>
                                <button type="submit" className="rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-600">
                                    Xong
                                </button>
                            </div>
                            <p className="text-[11px] text-slate-500">Tên mới chỉ được ghi khi bấm “Lưu phân quyền” ở bảng.</p>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}

/** Ô tích của bảng. */
function Box({ checked, disabled, onChange, label }: { checked: boolean; disabled?: boolean; onChange: () => void; label: string }) {
    return (
        <input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} aria-label={label}
            className="h-4 w-4 cursor-pointer rounded border-border accent-indigo-500 disabled:cursor-not-allowed disabled:opacity-60" />
    );
}
