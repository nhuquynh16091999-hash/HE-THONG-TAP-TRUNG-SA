"use client";

// Cài đặt theo page → mục "AI tự lên đơn": bật / tắt, phí ship, sản phẩm page bán + tên gọi với khách + GIÁ THEO SỐ LƯỢNG (giá combo).
// Tiền của đơn không qua AI: giá lẻ lấy từ POS, giá combo CHỈ lấy từ bảng khai ở đây (lib/ai-chatbot/order-rules.ts → checkOrder).
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import SearchableSelect from "@/components/ui/searchable-select";
import { inputCls } from "../shared";

export type PosProduct = { id: number; title: string; currency: string | null; variants: { name: string; price: number | null }[] | null };
/** Một mức giá đang gõ (chuỗi — ô trống chưa tính). */
export type TierRow = { qty: string; total: string };
export type OrderProductForm = { id: number; name: string; tiers: TierRow[] };
export type OrdersGeneral = { enabled: boolean; shipping_fee: number; status: number; max_turns: number; min_combo_ratio?: number; reorder_block_hours?: number; confirm_valid_minutes?: number };

const posLabel = (p: PosProduct) => `${p.title}${p.variants?.[0]?.price != null ? ` — ${p.variants[0].price} ${p.currency || ""}` : ""}${(p.variants?.length || 0) > 1 ? ` · ${p.variants!.length} biến thể` : ""}`;

/** Cài đặt đã lưu → dòng đang gõ. */
export function toProductForms(v: unknown): OrderProductForm[] {
    if (!Array.isArray(v)) return [];
    return v.filter((p) => p && Number.isInteger(Number(p.id))).map((p) => ({
        id: Number(p.id), name: typeof p.name === "string" ? p.name : "",
        tiers: (Array.isArray(p.tiers) ? p.tiers : []).map((t: { qty?: unknown; total?: unknown }) => ({ qty: String(t?.qty ?? ""), total: String(t?.total ?? "") })),
    }));
}

/** Dòng đang gõ → cài đặt gửi lưu (dòng trống cả hai ô thì bỏ; dòng gõ dở để máy chủ báo lỗi). */
export function fromProductForms(rows: OrderProductForm[]) {
    return rows.map((p) => ({
        id: p.id, name: p.name.trim(),
        tiers: p.tiers.filter((t) => t.qty.trim() !== "" || t.total.trim() !== "").map((t) => ({ qty: Number(t.qty), total: Number(t.total) })),
    }));
}

/** Mức giá gõ có ổn không so với giá lẻ POS — cùng phép soát với lúc AI lên đơn (sai thì đơn số lượng đó chuyển Sale). */
function tierProblem(t: TierRow, unit: number | null, ratio: number): string {
    if (t.qty.trim() === "" && t.total.trim() === "") return "";
    const qty = Number(t.qty), total = Number(t.total);
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) return "số lượng 1–99";
    if (!Number.isFinite(total) || total <= 0) return "tổng tiền > 0";
    if (unit === null) return "";
    if (total > unit * qty) return `cao hơn giá lẻ (${unit} × ${qty} = ${unit * qty})`;
    if (total < ratio * unit * qty) return `thấp bất thường so với giá lẻ ${unit * qty} — gõ thiếu số?`;
    return "";
}

export function PageOrdersSection({ on, shipFee, products, posProducts, general, market, orderMarkets, postalMarkets, telegramOn, onChange }: {
    on: boolean; shipFee: string; products: OrderProductForm[]; posProducts: PosProduct[]; general: OrdersGeneral; market: string | null; orderMarkets: string[];
    /** Nước máy tự tra mã bưu chính từ địa chỉ · Telegram báo Sale đang bật không. */
    postalMarkets: string[]; telegramOn: boolean;
    onChange: (patch: { ordersOn?: boolean; shipFee?: string; products?: OrderProductForm[] }) => void;
}) {
    const ratio = general.min_combo_ratio ?? 0.3;
    const setProduct = (id: number, patch: Partial<OrderProductForm>) => onChange({ products: products.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
    const posOf = (id: number) => posProducts.find((x) => x.id === id);
    // Còn thiếu gì để AI lên đơn được — một dòng, thay cho mấy đoạn giải thích dài.
    const missing = [
        ...(!products.length ? ["chọn sản phẩm page bán"] : []),
        ...products.filter((p) => !p.name.trim()).map((p) => `đặt tên gọi với khách cho “${posOf(p.id)?.title || `#${p.id}`}”`),
    ];
    const noRule = !(market && orderMarkets.includes(market));
    return (
        <>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={on} onChange={(e) => onChange({ ordersOn: e.target.checked })} />
                Bật — khách chốt đơn thì AI tự hỏi thông tin, đọc lại đơn, khách xác nhận là <b>tạo đơn “Mới” trên POS</b></label>
            {on && (
                <div className="mt-2 space-y-2">
                    <SearchableSelect multiple ariaLabel="Sản phẩm page này bán" className="max-w-md"
                        placeholder={posProducts.length ? "Chọn sản phẩm page bán (trên POS)…" : "Chưa có sản phẩm POS — đồng bộ ở tab Kiến thức"}
                        values={products.map((p) => String(p.id))}
                        options={posProducts.map((p) => ({ value: String(p.id), label: posLabel(p) }))}
                        onChange={(v) => {
                            const id = Number(v);
                            onChange({ products: products.some((p) => p.id === id) ? products.filter((p) => p.id !== id) : [...products, { id, name: "", tiers: [] }] });
                        }} />
                    {products.map((p) => {
                        const pos = posOf(p.id);
                        const unit = pos?.variants?.[0]?.price ?? null;
                        return (
                            <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-border/60 bg-muted/30 p-2 text-sm">
                                <span className="w-36 shrink-0 truncate text-xs text-muted-foreground" title={pos ? posLabel(pos) : ""}>{pos ? posLabel(pos) : `#${p.id} (không còn trên POS)`}</span>
                                <input className={cn(inputCls, "min-w-[220px] flex-1")} value={p.name} maxLength={120} aria-label="Tên gọi với khách"
                                    placeholder="Tên gọi với khách, vd: Set 18K Saudi Gold Heart" onChange={(e) => setProduct(p.id, { name: e.target.value })} />
                                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                                    {p.tiers.map((t, i) => {
                                        const problem = tierProblem(t, unit, ratio);
                                        const setTier = (patch: Partial<TierRow>) => setProduct(p.id, { tiers: p.tiers.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                                        return (
                                            <span key={i} className="flex items-center gap-1" title={problem || undefined}>
                                                <input type="number" min={1} max={99} aria-label="Số lượng" className={cn(inputCls, "w-12 px-1.5 py-1 text-xs")} value={t.qty} placeholder="SL" onChange={(e) => setTier({ qty: e.target.value })} />
                                                cái =
                                                <input type="number" min={0} aria-label="Tổng tiền" className={cn(inputCls, "w-24 px-1.5 py-1 text-xs", problem && "border-rose-400")} value={t.total} placeholder="tổng tiền"
                                                    onChange={(e) => setTier({ total: e.target.value })} />
                                                {pos?.currency || ""}
                                                <button type="button" aria-label="Bỏ mức giá" className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                                    onClick={() => setProduct(p.id, { tiers: p.tiers.filter((_, j) => j !== i) })}><X className="h-3.5 w-3.5" /></button>
                                                {problem && <span className="text-rose-600 dark:text-rose-400">{problem}</span>}
                                            </span>
                                        );
                                    })}
                                    {p.tiers.length < 10 && (
                                        <button type="button" className="flex items-center gap-1 rounded-md border border-dashed border-border px-2 py-0.5 text-muted-foreground hover:bg-muted"
                                            title="Giá khi khách mua nhiều — vd 2 cái = 15999. Không khai = giá POS × số lượng."
                                            onClick={() => setProduct(p.id, { tiers: [...p.tiers, { qty: "", total: "" }] })}><Plus className="h-3 w-3" /> {p.tiers.length ? "mức" : "Giá combo"}</button>
                                    )}
                                </span>
                            </div>
                        );
                    })}
                    {noRule
                        ? <p className="text-xs text-rose-600 dark:text-rose-400">Nước {market || "(chưa gán)"} chưa có luật SĐT / địa chỉ — AI chưa lên đơn được (báo kỹ thuật).</p>
                        : missing.length
                            ? <p className="text-xs text-amber-700 dark:text-amber-400">Chưa đủ để AI tự tạo đơn POS — AI vẫn hỏi đủ tên, SĐT, địa chỉ của khách, khách xác nhận xong thì gửi Sale (Telegram) lên đơn tay. Để AI tự tạo đơn: {missing.join(" · ")}.</p>
                            : <p className="text-xs text-emerald-700 dark:text-emerald-400">✓ Đủ để AI tự tạo đơn POS. Page chào giá combo (vd 2 cái rẻ hơn) thì bấm “Giá combo” — không khai thì AI tính giá POS × số lượng; số lượng không có giá combo thì AI vẫn hỏi thông tin rồi gửi Sale lên đơn tay.</p>}
                    {!telegramOn && <p className="text-xs text-amber-700 dark:text-amber-400">Telegram báo Sale đang tắt (Cài đặt chung) — đơn AI lên / đơn lỗi sẽ không ai được báo.</p>}
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                        <details open={shipFee.trim() !== "" || undefined}>
                            <summary className="cursor-pointer text-muted-foreground">Tuỳ chọn{shipFee.trim() !== "" ? ` · phí ship ${shipFee}` : ""}</summary>
                            <label className="mt-1 flex items-center gap-1 text-sm">Phí ship thu của khách
                                <input type="number" min={0} className={cn(inputCls, "w-28")} value={shipFee} onChange={(e) => onChange({ shipFee: e.target.value })}
                                    placeholder={`chung: ${general.shipping_fee}`} /> (để trống = theo cài đặt chung, 0 = miễn phí)</label>
                        </details>
                        <details>
                            <summary className="cursor-pointer text-muted-foreground">AI lên đơn hoạt động thế nào?</summary>
                            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[11px] text-muted-foreground">
                                <li>Đơn tạo ở trạng thái <b>“{general.status === 0 ? "Mới" : general.status === 17 ? "Chờ xác nhận" : "Đã xác nhận"}”</b> kèm ghi chú AI lên đơn — Sale nhận Telegram, kiểm tra rồi xác nhận trên POS.</li>
                                <li>Tên sản phẩm trên POS thường chỉ là mã (“093”) — tên gọi với khách dùng trong bản đọc lại đơn; đơn gửi POS vẫn đúng sản phẩm POS.</li>
                                <li>Giá = giá POS × số lượng; giá combo chỉ lấy từ ô ở trên (AI không tự lấy giá khuyến mãi). Khách đặt số lượng không có trong bảng combo → chuyển Sale.</li>
                                <li>AI soát SĐT + các phần địa chỉ bắt buộc theo nước; chỗ nghi sai thì hỏi lại “có phải … không”.{market && postalMarkets.includes(market) ? " Mã bưu chính máy tự tra từ địa chỉ — khách không cần nhớ mã." : ""}</li>
                                <li>Bảng đơn đọc lại (món, tổng tiền, tên, SĐT, địa chỉ) do máy dựng; chỉ lên đơn khi khách xác nhận ngay sau đó (trong {general.confirm_valid_minutes ?? 180} phút) và đơn không đổi.</li>
                                <li>Mỗi hội thoại AI lên <b>một đơn</b>; khách đặt thêm / sửa đơn sau đó → chuyển Sale. Hết hàng, POS lỗi, hỏi quá {general.max_turns} lượt → chuyển Sale kèm câu chờ.</li>
                                <li>Chế độ thử / Chạy thử không tạo đơn POS. Lần đầu bật: gửi thật cho MỘT hội thoại thử, đặt một đơn rồi xem trong POS.</li>
                            </ul>
                        </details>
                    </div>
                </div>
            )}
        </>
    );
}
