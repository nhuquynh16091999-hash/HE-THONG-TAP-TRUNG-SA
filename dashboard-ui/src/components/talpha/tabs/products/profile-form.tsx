"use client";

// Ô nhập hồ sơ sản phẩm khuôn mới (21/12/2026, Tuân chốt): tên gọi, tên trong camp, từ khoá; MỘT ô nội dung chung; phần riêng từng
// nước ("+ Thêm nước" → chọn nước + ô chữ: giá từng set, thời gian giao…); bằng chứng nội bộ. AI chỉ đọc phần chung + phần của nước
// khách đang chat (product-profile-fields.ts → renderProfile).
import { useState, type ReactNode } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, Trash2 } from "lucide-react";
import SearchableSelect from "@/components/ui/searchable-select";
import { cn } from "@/lib/utils";
import {
    CONTENT_TEMPLATE, COUNTRY_PLACEHOLDER, PROFILE_AI_CHARS, PROFILE_LIMITS, renderProfile, riskyClaims, type ProfileInfo,
} from "@/lib/talpha/product-profile-fields";
import { Notice, Pill, btnCls, fmtNum, inputCls } from "../ai-chatbot/shared";
import { countryName, type Detail } from "./profile-types";

type Props = { d: Detail; info: ProfileInfo; set: (patch: Partial<ProfileInfo>) => void };

function Counter({ n, max }: { n: number; max: number }) {
    return <span className={cn("text-[11px] tabular-nums", n > max * 0.9 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")}>{fmtNum(n)} / {fmtNum(max)}</span>;
}

/** Ô chữ dài tự giãn theo số dòng (trong khoảng min–max dòng). */
function Area({ value, onChange, max, min, maxRows, placeholder, disabled, label }: {
    value: string; onChange: (v: string) => void; max: number; min: number; maxRows: number; placeholder?: string; disabled: boolean; label: string;
}) {
    const rows = Math.min(maxRows, Math.max(min, value.split("\n").length + Math.ceil(value.length / 90)));
    return <textarea aria-label={label} className={cn(inputCls, "resize-y font-[inherit] leading-relaxed")} rows={rows} maxLength={max}
        placeholder={placeholder} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
}

function Field({ label, hint, right, children }: { label: string; hint?: ReactNode; right?: ReactNode; children: ReactNode }) {
    return (
        <div className="block">
            <div className="mb-1 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-foreground">{label}</span>
                {right && <span className="ml-auto flex items-center gap-2">{right}</span>}
            </div>
            {children}
            {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
        </div>
    );
}

function Fold({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
    const [open, setOpen] = useState(defaultOpen);
    return (
        <div className="rounded-lg border border-border">
            <button type="button" onClick={() => setOpen((x) => !x)} aria-expanded={open} className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-xs font-medium text-foreground hover:bg-muted/50">
                {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />} {title}
            </button>
            {open && <div className="border-t border-border p-3">{children}</div>}
        </div>
    );
}

function Countries({ d, info, set }: Props) {
    const parts = info.countries || {};
    const codes = Object.keys(parts);
    const setPart = (code: string, text: string) => set({ countries: { ...parts, [code]: text } });
    const remove = (code: string) => {
        if (parts[code]?.trim() && !window.confirm(`Bỏ phần riêng ${countryName(d.countries, code)}? Chữ trong ô sẽ mất khi lưu.`)) return;
        const drop = (m?: Record<string, string>) => Object.fromEntries(Object.entries(m || {}).filter(([c]) => c !== code));
        set({ countries: Object.fromEntries(codes.filter((c) => c !== code).map((c) => [c, parts[c]])), greetings: drop(info.greetings), reminders: drop(info.reminders) });
    };
    const setMsg = (k: "greetings" | "reminders", code: string, text: string) => set({ [k]: { ...(info[k] || {}), [code]: text } });
    const missing = d.selling.filter((c) => !parts[c]?.trim());
    const addable = d.countries.filter((c) => !codes.includes(c.code));

    return (
        <section className="space-y-3">
            <div>
                <h5 className="text-xs font-semibold text-foreground">Riêng từng nước</h5>
                <p className="text-[11px] text-muted-foreground">Giá từng set, thời gian giao, cách thanh toán… AI chỉ đọc phần của nước khách đang chat; khác phần chung thì phần nước thắng.</p>
            </div>
            {codes.map((code) => {
                const c = d.countries.find((x) => x.code === code);
                const others = codes.filter((x) => x !== code && parts[x]?.trim());
                return (
                    <div key={code} className="space-y-1.5 rounded-lg border border-border p-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-foreground">{countryName(d.countries, code)}</span>
                            {c?.currency && <span className="text-[11px] text-muted-foreground">{c.currency}</span>}
                            {d.selling.includes(code) ? <Pill tone="green">đang bán</Pill> : <Pill>chưa bán trên POS</Pill>}
                            <span className="ml-auto flex items-center gap-1.5">
                                <Counter n={(parts[code] || "").length} max={PROFILE_LIMITS.country} />
                                {d.can_write && others.length > 0 && (
                                    <SearchableSelect ariaLabel={`Chép sang ${code} từ nước khác`} placeholder="Chép từ nước khác" searchPlaceholder="Tìm nước…"
                                        options={others.map((x) => ({ value: x, label: countryName(d.countries, x) }))} align="right"
                                        buttonClassName="py-1 text-xs"
                                        onChange={(from) => {
                                            if (parts[code]?.trim() && !window.confirm(`Ghi đè phần ${code} bằng chữ của ${from}?`)) return;
                                            setPart(code, parts[from]);
                                        }} />
                                )}
                                {d.can_write && (
                                    <button type="button" onClick={() => remove(code)} aria-label={`Bỏ phần riêng ${code}`} className="rounded-md p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10">
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                )}
                            </span>
                        </div>
                        <Area label={`Phần riêng ${code}`} value={parts[code] || ""} onChange={(v) => setPart(code, v)} max={PROFILE_LIMITS.country} min={4} maxRows={14}
                            placeholder={COUNTRY_PLACEHOLDER.replace("…\n+ 2", `… ${c?.currency || ""}\n+ 2`)} disabled={!d.can_write} />
                        <div className="grid gap-2 sm:grid-cols-2">
                            <div>
                                <div className="mb-0.5 flex items-center text-[11px] font-medium text-foreground">Tin chào <span className="ml-auto font-normal"><Counter n={(info.greetings?.[code] || "").length} max={PROFILE_LIMITS.greeting} /></span></div>
                                <Area label={`Tin chào ${code}`} value={info.greetings?.[code] || ""} onChange={(v) => setMsg("greetings", code, v)} max={PROFILE_LIMITS.greeting} min={3} maxRows={12}
                                    placeholder={"Gửi nguyên văn ở tin đầu của khách khi page bật \"AI chào hàng\".\nDòng --- tách tin, dòng [ảnh] là chỗ gửi ảnh tag Chào hàng."} disabled={!d.can_write} />
                            </div>
                            <div>
                                <div className="mb-0.5 flex items-center text-[11px] font-medium text-foreground">Tin nhắc <span className="ml-1 font-normal text-muted-foreground">(chưa tự gửi)</span><span className="ml-auto font-normal"><Counter n={(info.reminders?.[code] || "").length} max={PROFILE_LIMITS.reminder} /></span></div>
                                <Area label={`Tin nhắc ${code}`} value={info.reminders?.[code] || ""} onChange={(v) => setMsg("reminders", code, v)} max={PROFILE_LIMITS.reminder} min={3} maxRows={8}
                                    placeholder="Nhắc khách chưa chốt trong 24 giờ sau tin cuối của khách" disabled={!d.can_write} />
                            </div>
                        </div>
                    </div>
                );
            })}
            {missing.length > 0 && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                    Chưa có phần riêng cho nước đang bán: {missing.map((m) => countryName(d.countries, m)).join(", ")}. Khách nước đó hỏi giá thì AI chưa có giá để báo.
                </p>
            )}
            {d.can_write && addable.length > 0 && (
                <SearchableSelect ariaLabel="Thêm nước" placeholder="+ Thêm nước" searchPlaceholder="Tìm nước…"
                    options={[...addable].sort((a, b) => Number(d.selling.includes(b.code)) - Number(d.selling.includes(a.code)))
                        .map((c) => ({ value: c.code, label: `${c.flag} ${c.label}`.trim(), hint: d.selling.includes(c.code) ? "đang bán món này" : undefined }))}
                    onChange={(code) => setPart(code, "")} />
            )}
        </section>
    );
}

function Preview({ d, info }: { d: Detail; info: ProfileInfo }) {
    const choices = [...new Set([...d.selling, ...Object.keys(info.countries || {})])];
    const [code, setCode] = useState(choices[0] || "");
    const text = renderProfile(info, code || undefined);
    return (
        <div className="space-y-2">
            {choices.length > 0 && (
                <div className="flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground">Khách nước:</span>
                    <SearchableSelect ariaLabel="Xem như khách nước" placeholder="Chọn nước" value={code} buttonClassName="py-1 text-xs"
                        options={choices.map((c) => ({ value: c, label: countryName(d.countries, c) }))} onChange={setCode} />
                </div>
            )}
            <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted/50 p-2 text-[11px] leading-relaxed text-foreground">{text || "Chưa có gì."}</pre>
            <p className={cn("text-[11px]", text.length > PROFILE_AI_CHARS ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
                {fmtNum(text.length)} ký tự. {text.length > PROFILE_AI_CHARS
                    ? `AI hiện đọc ${fmtNum(PROFILE_AI_CHARS)} ký tự đầu, phần cuối đang bị cắt. Điều cấm nói và phần riêng nước luôn đứng đầu nên không mất.`
                    : `AI hiện đọc tối đa ${fmtNum(PROFILE_AI_CHARS)} ký tự đầu.`}
            </p>
        </div>
    );
}

export function ProfileForm({ d, info, set }: Props) {
    const risky = riskyClaims(info);
    const content = info.content || "";
    return (
        <section className="space-y-4">
            <h4 className="text-sm font-semibold text-foreground">Thông tin cho AI</h4>
            {d.status === "seed" && <Notice tone="warn">Máy soạn sẵn từ ảnh bao bì và landing page. Đọc lại, sửa chỗ sai rồi mới duyệt. AI chưa dùng bản này.</Notice>}
            {d.oldForm && d.status !== "seed" && (
                <Notice tone="warn">Hồ sơ còn khuôn 17 ô cũ. Máy đã gộp vào ô nội dung chung và tách giá, giao hàng theo nước như dưới đây. Đọc lại rồi bấm Lưu.</Notice>
            )}
            {d.unsure.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                    <div className="font-medium">Dòng cũ không rõ thuộc nước nào, đang để ở phần chung. Chuyển sang đúng nước nếu cần:</div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5">{d.unsure.map((u, i) => <li key={i}>{u}</li>)}</ul>
                </div>
            )}
            {risky.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                    <div className="flex items-center gap-1.5 font-medium"><AlertTriangle className="h-4 w-4" /> Câu nói mạnh, soát lại trước khi duyệt (không bắt buộc bằng chứng)</div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5">{risky.map((r, i) => <li key={i}>{r.field}: {r.text}</li>)}</ul>
                </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Tên gọi với khách" right={!info.name && <span className="text-[11px] text-amber-600 dark:text-amber-400">còn trống</span>}>
                    <input className={inputCls} maxLength={PROFILE_LIMITS.name} placeholder="Tên khách hiểu, không phải mã kho" value={info.name || ""}
                        disabled={!d.can_write} onChange={(e) => set({ name: e.target.value })} />
                </Field>
                <Field label="Tên gọi trong camp" hint="Chữ ở ô sản phẩm của tên camp, cách nhau dấu phẩy. Dùng để tự nối camp với món này.">
                    <input className={inputCls} maxLength={PROFILE_LIMITS.camp_names} placeholder="SET 9, BIRTHSTONE" value={info.camp_names || ""}
                        disabled={!d.can_write} onChange={(e) => set({ camp_names: e.target.value })} />
                </Field>
            </div>
            <Field label="Từ khoá khách hay gọi" hint="Cách nhau dấu phẩy. Ghi cả tiếng Anh, tiếng nước đó.">
                <input className={inputCls} maxLength={PROFILE_LIMITS.aliases} placeholder="birthstone necklace, dây chuyền đá tháng sinh" value={info.aliases || ""}
                    disabled={!d.can_write} onChange={(e) => set({ aliases: e.target.value })} />
            </Field>

            <Field label="Nội dung chung — mọi nước"
                right={<>
                    {d.can_write && !content.trim() && <button type="button" className={cn(btnCls, "py-0.5 text-xs")} onClick={() => set({ content: CONTENT_TEMPLATE })}>Chèn khung gợi ý</button>}
                    <Counter n={content.length} max={PROFILE_LIMITS.content} />
                </>}
                hint={<>Mô tả, trong hộp có gì, chất liệu, kịch bản chat, khách hay hỏi… Mỗi mục mở bằng một dòng <code>## Tên mục</code>. Mục <code>## KHÔNG ĐƯỢC NÓI</code> luôn được đưa lên đầu cho AI. Giá và thời gian giao ghi ở phần riêng từng nước bên dưới.</>}>
                <Area label="Nội dung chung" value={content} onChange={(v) => set({ content: v })} max={PROFILE_LIMITS.content} min={12} maxRows={30}
                    placeholder={"## Mô tả\nDây chuyền mặt đá theo tháng sinh…\n\n## Khách hay hỏi\nH: Có bị đen không?\nĐ: …\n\n## KHÔNG ĐƯỢC NÓI\n…"} disabled={!d.can_write} />
            </Field>

            <Countries d={d} info={info} set={set} />

            <Field label="Bằng chứng (nội bộ, AI không thấy)" hint="Giấy kiểm định, phiếu công bố, hoá đơn nhà cung cấp… Không bắt buộc, chỉ lưu nội bộ.">
                <Area label="Bằng chứng" value={info.evidence || ""} onChange={(v) => set({ evidence: v })} max={PROFILE_LIMITS.evidence} min={2} maxRows={6} disabled={!d.can_write} />
            </Field>

            <Fold title="Xem AI đọc gì"><Preview d={d} info={info} /></Fold>
        </section>
    );
}
