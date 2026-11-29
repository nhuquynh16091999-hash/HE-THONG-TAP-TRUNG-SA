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
    return (
        <>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={on} onChange={(e) => onChange({ ordersOn: e.target.checked })} />
                Khách chốt đơn → AI tự hỏi tên, SĐT, địa chỉ, soát lại, đọc đơn cho khách xác nhận rồi <b>tạo đơn trên POS</b></label>
            {on && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                    <label className="flex items-center gap-1">Phí ship thu của khách
                        <input type="number" min={0} className={cn(inputCls, "w-28")} value={shipFee} onChange={(e) => onChange({ shipFee: e.target.value })}
                            placeholder={`chung: ${general.shipping_fee}`} /> (tiền của nước; 0 = miễn phí)</label>
                </div>
            )}
            {on && (
                <div className="mt-3 rounded-lg bg-muted/40 p-2">
                    <div className="mb-1 text-sm font-medium">Sản phẩm page này bán</div>
                    <SearchableSelect multiple ariaLabel="Sản phẩm page này bán" placeholder={posProducts.length ? "Chọn sản phẩm trên POS…" : "Chưa có sản phẩm POS — đồng bộ ở tab Kiến thức"}
                        values={products.map((p) => String(p.id))} className="max-w-md"
                        options={posProducts.map((p) => ({ value: String(p.id), label: posLabel(p) }))}
                        onChange={(v) => {
                            const id = Number(v);
                            onChange({ products: products.some((p) => p.id === id) ? products.filter((p) => p.id !== id) : [...products, { id, name: "", tiers: [] }] });
                        }} />
                    {products.map((p) => {
                        const pos = posProducts.find((x) => x.id === p.id);
                        const unit = pos?.variants?.[0]?.price ?? null;
                        return (
                            <div key={p.id} className="mt-2 rounded-md border border-border/60 bg-background/60 p-2">
                                <label className="flex flex-wrap items-center gap-2 text-sm">
                                    <span className="w-44 truncate text-xs text-muted-foreground" title={pos ? posLabel(pos) : ""}>{pos ? posLabel(pos) : `mục #${p.id} (không còn trên POS)`}</span>
                                    <input className={cn(inputCls, "min-w-[220px] flex-1")} value={p.name} maxLength={120} placeholder="Tên gọi với khách, vd: Set 18K Saudi Gold Heart (dây chuyền + bông tai)"
                                        onChange={(e) => setProduct(p.id, { name: e.target.value })} />
                                </label>
                                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                                    <span className="text-muted-foreground">Giá khi mua nhiều (combo):</span>
                                    {p.tiers.map((t, i) => {
                                        const problem = tierProblem(t, unit, ratio);
                                        const setTier = (patch: Partial<TierRow>) => setProduct(p.id, { tiers: p.tiers.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                                        return (
                                            <span key={i} className="flex items-center gap-1">
                                                <input type="number" min={1} max={99} aria-label="Số lượng" className={cn(inputCls, "w-14 px-1.5 py-1 text-xs")} value={t.qty} placeholder="SL" onChange={(e) => setTier({ qty: e.target.value })} />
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
                                        <button type="button" className="flex items-center gap-1 rounded-md border border-dashed border-border px-2 py-0.5 hover:bg-muted"
                                            onClick={() => setProduct(p.id, { tiers: [...p.tiers, { qty: "", total: "" }] })}><Plus className="h-3 w-3" /> Thêm mức giá</button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                    <p className="mt-1.5 text-[11px] text-muted-foreground">Tên sản phẩm trên POS thường chỉ là mã (“093”) — <b>đặt tên gọi với khách</b> để AI đọc lại đơn cho dễ hiểu (đơn gửi POS vẫn dùng đúng sản phẩm POS).
                        <b>Phải chọn ít nhất một sản phẩm</b> thì AI mới lên đơn — bản đọc lại đơn dùng tên này để khách soát đúng món.</p>
                    {!products.length && <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">Chưa chọn sản phẩm nào — AI chưa lên đơn, khách chốt đơn vẫn chuyển Sale.</p>}
                    <p className="mt-1 text-[11px] text-muted-foreground"><b>Giá combo phải khai ở đây</b> (vd 2 cái = 15999) — AI không tự lấy giá khuyến mãi từ kiến thức để tính tiền đơn. Sản phẩm đã có bảng giá mà khách đặt
                        số lượng không có trong bảng (vd bảng có 2, khách lấy 3) → chuyển Sale. Không khai mức nào = giá lẻ POS × số lượng.</p>
                </div>
            )}
            {on && !(market && orderMarkets.includes(market)) && (
                <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">Page {market ? `nước ${market}` : "chưa gán nước"} chưa có luật SĐT / địa chỉ (talpha_rules.json → ai_chatbot.order_countries) — AI chưa lên đơn được, khách chốt đơn vẫn chuyển Sale.</p>
            )}
            {on && !telegramOn && (
                <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">Telegram báo Sale đang TẮT (Cài đặt chung → Telegram): đơn AI vừa lên, đơn POS báo lỗi / không rõ đã tạo chưa sẽ <b>không ai được báo</b> —
                    nên bật trước khi cho AI lên đơn thật.</p>
            )}
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[11px] text-muted-foreground">
                <li>Đơn tạo ở trạng thái <b>“{general.status === 0 ? "Mới" : general.status === 17 ? "Chờ xác nhận" : "Đã xác nhận"}”</b> kèm ghi chú AI lên đơn — Sale nhận Telegram, kiểm tra rồi xác nhận trên POS.</li>
                <li>AI soát SĐT + các phần địa chỉ bắt buộc theo nước, tên tỉnh theo danh mục của POS; chỗ nghi sai thì hỏi lại khách “có phải … không”.</li>
                {market && postalMarkets.includes(market)
                    ? <li><b>Mã bưu chính máy tự tra</b> từ địa chỉ khách đưa (dữ liệu chính thức của bưu điện) — khách không cần nhớ mã. Gõ sai nhẹ tên khu thì AI đề xuất tên đúng và hỏi xác nhận; tra không ra thì đơn vẫn lên, Telegram ghi Sale tra giúp.</li>
                    : <li>Mã bưu chính (nước có dùng): AI hỏi khách và soát đúng dạng.</li>}
                <li>Bảng đơn đọc lại cho khách (món, tổng tiền, tên, SĐT, địa chỉ) do máy dựng từ đúng dữ liệu sẽ gửi POS. Chỉ lên đơn khi khách xác nhận <b>ngay sau</b> bản đọc lại đó và đơn không đổi gì.</li>
                <li>Giá lẻ = giá sản phẩm trên POS × số lượng — cần <b>đồng bộ sản phẩm POS</b> (tab Kiến thức → mục dùng chung).</li>
                <li>Khách “ok” chỉ tính trong {general.confirm_valid_minutes ?? 180} phút sau bản đọc lại; quá thì AI đọc lại đơn (tránh lên trùng đơn Sale đã tự lên).</li>
                <li>Mỗi hội thoại AI chỉ lên <b>một đơn</b>: {(general.reorder_block_hours ?? 24) > 0 ? `trong ${general.reorder_block_hours ?? 24} giờ sau khi đã có đơn (hoặc Sale đã tiếp nhận), ` : ""}khách nhắn đặt thêm / sửa đơn → chuyển Sale.</li>
                <li>Chế độ thử / Chạy thử: đi đủ các bước nhưng <b>không tạo đơn POS</b>. Hết hàng, POS lỗi, hỏi quá {general.max_turns} lượt chưa xong → chuyển Sale kèm câu “đợi em lên đơn”.</li>
                <li>Lần đầu bật: đặt chế độ gửi thật cho MỘT hội thoại thử, đặt thử một đơn rồi xem đơn trong POS (kho, giá, tiền thu hộ, người phụ trách) trước khi mở cho mọi khách.</li>
            </ul>
        </>
    );
}
