"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Loader2, Plus, RotateCcw, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
    comboGoodsVnd, computeMargin, parseAmount, weightMarketFees,
    type CodTier, type FreightLeg, type MarginPreset, type MarginPresets, type MarginResult, type WeightFeeResult, type WeightFees,
    type WeightKind,
} from "@/lib/talpha/margin-calc";

// ═══════════════════════════════════════════════════════════════════
// Tab 🧮 Tính biên lợi nhuận (Sỹ Anh yêu cầu 28/11/2026, trong mục Kế toán từ 23/12/2026).
// Bảng tính một combo COD TRƯỚC khi chạy — không đọc số bán thật:
//   1. Giá bán theo nước + tỷ giá → VNĐ          3. Tỷ lệ giao hàng ước tính
//   2. Phí FFM (đóng hàng, ship, VAT, thu hộ,     4. Tiền hàng theo số lượng trong combo
//      đơn hoàn)                                     (+ quảng cáo, không bắt buộc: tiền một đơn HOẶC tỉ lệ ads GTC)
// → biên lợi nhuận, lãi bình quân một đơn gửi đi, trần quảng cáo, tỷ lệ giao hoà vốn.
// Công thức: lib/talpha/margin-calc.ts (thuần, có test). Số mặc định từng nước: /api/talpha/margin-calc
// (talpha_rules.json → markets + shipping_fees + margin_calculator). Mỗi nước một bảng riêng; số người dùng gõ
// chỉ lưu ở trình duyệt của họ (localStorage) — không ghi về máy chủ, người khác không thấy.
// NHẬT BẢN (08/12/2026, báo giá NAZA Sỹ Anh gửi): bảng phí THEO CÂN (preset.weight_fees) — khung phí FFM đổi thành
// loại hàng · tỷ giá tệ · cân 1 sản phẩm + bao bì · phí từ chối nhận · % đơn vùng xa; cước (tệ, bậc 0,5 kg) và phí ủy
// thác thu hộ (bậc tiền COD) tự tính cho TỪNG combo; đơn hoàn vẫn mất cước + thu hộ, cộng phí từ chối nhận.
// ĐÀI LOAN + SINGAPORE (23/12/2026, sheet báo giá 3PL "VẬN HÀNH CEO" Sỹ Anh chỉ): cùng khung phí theo cân đó — Đài chọn
// KÊNH GIAO (cửa hàng tiện lợi / HCT / Yamato), cước 1 kg đầu + mỗi kg tiếp, đóng gói hộ 3 tệ, không thu phí thu hộ;
// Singapore chọn loại hàng, chặng đầu mỗi 0,1 kg + chặng cuối 2 kg đầu, gửi lẻ 3 tệ, thu hộ 4% (tối thiểu 8 tệ) chỉ đơn
// giao được, đơn hoàn thêm nhập kho hàng hoàn 3 tệ. Trước đó hai nước này phải tự gõ phí bình quân một đơn.
// ═══════════════════════════════════════════════════════════════════

/** `weight` = cân tính cước (kg) gõ riêng cho combo — chỉ nước có bảng phí theo cân dùng; để trống = tự tính từ cân sản phẩm. */
type ComboForm = { id: string; name: string; qty: string; price: string; goods: string; weight: string };
type SheetForm = {
    rate: string; unit_cost: string; extra_cost: string; delivery: string;
    /** Quảng cáo nhập MỘT trong hai: tiền cho một đơn gửi đi (ads) hoặc tỉ lệ ads GTC, % doanh thu giao thành công (ads_pct). */
    ads: string; ads_pct: string;
    packing: string; ship: string; vat: string; cod_flat: string; cod_pct: string; return_ship: string;
    /**
     * Nước có bảng phí THEO CÂN (Nhật, Đài Loan, Singapore): loại hàng / kênh giao (`kind`), tỷ giá tiền bảng cước (tệ) → đ,
     * cân 1 sản phẩm + bao bì (gam), phí riêng của đơn hoàn (`refusal` — Nhật: phí từ chối nhận bằng yên; Singapore: nhập kho
     * hàng hoàn bằng tệ; Đài: 0), % đơn vùng xa. Ô riêng, KHÔNG dùng lại `return_ship`: bảng Nhật lưu ở trình duyệt từ trước
     * 08/12/2026 có `return_ship` rỗng (hồi đó phải tự nhập) — dùng lại thì phí từ chối nhận của người đã mở tab ra 0 thay vì 800 ¥.
     */
    kind: string; fee_rate: string; unit_weight: string; pack_weight: string; refusal: string; remote_pct: string;
    combos: ComboForm[]; selected: string;
};
const TEXT_KEYS = [
    "rate", "unit_cost", "extra_cost", "delivery", "ads", "ads_pct", "packing", "ship", "vat", "cod_flat", "cod_pct", "return_ship",
    "kind", "fee_rate", "unit_weight", "pack_weight", "refusal", "remote_pct",
] as const;
const STORAGE_KEY = "talpha-margin-calc-v1";
const SAVE_VERSION = 4;
/** Ô của bảng phí theo cân có số mặc định lấy từ bảng giá — xem readSaved(). */
const WEIGHT_DEFAULT_KEYS = ["kind", "fee_rate", "refusal"] as const;

const pctText = (v: number) => String(Math.round(v * 1e6) / 1e4);
const defaultSheet = (m: MarginPreset): SheetForm => ({
    rate: m.rate_vnd ? String(m.rate_vnd) : "",
    unit_cost: "", extra_cost: "", ads: "", ads_pct: "",
    delivery: pctText(m.delivery_rate),
    packing: m.fees ? String(m.fees.packing) : "",
    ship: m.fees ? String(m.fees.ship) : "",
    vat: m.fees ? pctText(m.fees.ship_vat_pct) : "",
    cod_flat: m.fees ? String(m.fees.cod_flat) : "",
    cod_pct: m.fees ? pctText(m.fees.cod_pct) : "",
    return_ship: m.fees ? String(m.fees.return_ship) : "",
    kind: m.weight_fees?.kinds[0]?.key || "",
    fee_rate: m.weight_fees ? String(m.weight_fees.freight_rate_vnd) : "",
    unit_weight: "", pack_weight: "", remote_pct: "",
    refusal: m.weight_fees ? String(m.weight_fees.return_fee) : "",
    combos: [1, 2, 3].map((q) => ({
        id: `c${q}`, name: `Mua ${q}`, qty: String(q), price: q === 1 && m.sample_price ? String(m.sample_price) : "", goods: "", weight: "",
    })),
    selected: "c1",
});

/** Bảng đã lưu ở trình duyệt phủ lên bảng mặc định — ô lạ / hỏng thì bỏ, không làm vỡ trang. */
function mergeSaved(base: SheetForm, saved: unknown): SheetForm {
    if (!saved || typeof saved !== "object") return base;
    const s = saved as Record<string, unknown>;
    const out: SheetForm = { ...base };
    for (const k of TEXT_KEYS) if (typeof s[k] === "string") out[k] = s[k] as string;
    if (Array.isArray(s.combos)) {
        const combos = (s.combos as unknown[])
            .filter((c): c is Record<string, unknown> => !!c && typeof c === "object" && typeof (c as { id?: unknown }).id === "string")
            .map((c) => ({
                id: String(c.id), name: String(c.name ?? ""), qty: String(c.qty ?? ""), price: String(c.price ?? ""),
                goods: String(c.goods ?? ""), weight: String(c.weight ?? ""),
            }));
        if (combos.length) out.combos = combos;
    }
    out.selected = typeof s.selected === "string" && out.combos.some((c) => c.id === s.selected) ? s.selected : out.combos[0].id;
    return out;
}

/**
 * Ô "Phí ship đơn hoàn" = TOÀN BỘ phí ship một đơn hoàn phải trả (bản lưu v1 28/11/2026 và v3 cùng nghĩa này — đọc thẳng).
 * Riêng bản lưu v2 (sáng 29/11/2026) từng cộng thêm ship chiều đi vào đơn hoàn nên ô đó chỉ còn "phí chiều về" — Việt Nam
 * lưu 0 thay vì 16.000đ. Sỹ Anh bỏ cách tính đó ngay trong ngày → bỏ số v2 của riêng ô này để lấy lại mặc định (giữ thì
 * đơn hoàn Việt Nam ra 0đ). Các ô khác và các dòng combo giữ nguyên.
 * Bản lưu v1–v3 (trước 23/12/2026): Đài Loan và Singapore hồi đó chưa có bảng phí theo cân nên ba ô `kind` / `fee_rate` /
 * `refusal` của hai nước lưu RỖNG — giữ nguyên thì tỷ giá tệ ra 0, cước ra 0 đồng. Bản cũ có ô nào trong ba ô đó rỗng thì bỏ
 * để lấy mặc định theo bảng giá (Nhật đã lưu số thật thì giữ); từ v4 trở đi đọc thẳng. Giá bán, combo, giá vốn giữ nguyên.
 */
function readSaved(): { market?: string; sheets?: Record<string, unknown> } {
    try {
        const j = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
        if (!j || typeof j !== "object") return {};
        if (j.v === SAVE_VERSION) return j;
        if (j.v !== 1 && j.v !== 2 && j.v !== 3) return {};
        const sheets: Record<string, unknown> = {};
        for (const [code, sheet] of Object.entries(j.sheets && typeof j.sheets === "object" ? j.sheets : {})) {
            if (!sheet || typeof sheet !== "object") continue;
            const rest = { ...(sheet as Record<string, unknown>) };
            if (j.v === 2) delete rest.return_ship;
            for (const k of WEIGHT_DEFAULT_KEYS) if (typeof rest[k] !== "string" || !(rest[k] as string).trim()) delete rest[k];
            sheets[code] = rest;
        }
        return { market: typeof j.market === "string" ? j.market : undefined, sheets };
    } catch { return {}; }
}

/** Nước mở lần đầu: nước có giá mẫu (đang cân nhắc) → nước có sẵn bảng phí → nước đầu danh sách. */
const firstMarket = (list: MarginPreset[]) =>
    (list.find((m) => m.sample_price) || list.find((m) => m.fees) || list[0])?.code || "";

const fmtVnd = (n: number) => `${Math.round(n).toLocaleString("vi-VN")} đ`;
const fmtLocal = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
const fmtPct = (v: number | null, digits = 1) =>
    v === null ? "—" : `${(v * 100).toLocaleString("vi-VN", { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
const tone = (n: number | null) =>
    n === null || n === 0 ? "text-foreground" : n > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400";

const fmtInt = (n: number) => Math.round(n).toLocaleString("vi-VN");
/** Tên một bậc phí thu hộ theo tiền COD: "dưới 10.000 ¥" · "10.000 – 29.999 ¥". */
const codTierLabel = (tiers: CodTier[], i: number, cur: string) =>
    i <= 0 ? `dưới ${fmtInt(tiers[0].max_cod + 1)} ${cur}` : `${fmtInt(tiers[i - 1].max_cod + 1)} – ${fmtInt(tiers[i].max_cod)} ${cur}`;

/** Tên gọi tiền của bảng cước trong câu chữ: RMB → "tệ". */
const freightUnit = (w: WeightFees) => (w.freight_currency === "RMB" ? "tệ" : w.freight_currency);
/** "0,5 kg" · "kg" (bậc 1 kg không ghi số). */
const stepText = (kg: number) => (kg === 1 ? "kg" : `${fmtLocal(kg)} kg`);
/** Một chặng cước thành chữ: "45 tệ 0,5 kg đầu, +9 tệ mỗi 0,5 kg tiếp" · "2,8 tệ mỗi 0,1 kg" · "27 tệ 1 kg đầu, +15 tệ mỗi kg tiếp (kiện từ 3 kg: +19 tệ)". */
const legText = (leg: FreightLeg, unit: string) => {
    if (!(leg.base_kg > 0)) return `${fmtLocal(leg.extra)} ${unit} mỗi ${stepText(leg.step_kg)}`;
    const heavy = leg.heavy ? ` (kiện từ ${fmtLocal(leg.heavy.from_kg)} kg: +${fmtLocal(leg.heavy.extra)} ${unit})` : "";
    return `${fmtLocal(leg.base)} ${unit} ${fmtLocal(leg.base_kg)} kg đầu, +${fmtLocal(leg.extra)} ${unit} mỗi ${stepText(leg.step_kg)} tiếp${heavy}`;
};
const kindText = (k: WeightKind, unit: string) =>
    k.legs.map((l) => `${k.legs.length > 1 ? `${l.label} ` : ""}${legText(l, unit)}`).join(" · ");
/** Một đơn hoàn của nước có bảng phí theo cân mất những khoản nào: "cước + phí thu hộ + phí từ chối nhận". */
const returnLossText = (w: WeightFees, hasReturnFee: boolean, hasRemote = false) => [
    "cước", w.parcel_fee > 0 ? w.parcel_fee_label.toLowerCase() : "", hasRemote ? "phụ thu vùng xa" : "",
    w.cod_on_return ? "phí thu hộ" : "", hasReturnFee ? w.return_fee_label.toLowerCase() : "",
].filter(Boolean).join(" + ");

const NO_SPIN = "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";
const CARD = "rounded-xl border border-border bg-card p-4 md:p-5";

function NumField({ label, value, onChange, suffix, hint, placeholder, className }: {
    label: string; value: string; onChange: (v: string) => void; suffix?: string; hint?: React.ReactNode; placeholder?: string; className?: string;
}) {
    return (
        <label className={cn("block", className)}>
            <span className="mb-1 block text-xs font-medium text-muted-foreground">{label}</span>
            <span className="flex items-center rounded-lg border border-border bg-background focus-within:border-orange-400">
                <input
                    type="number" inputMode="decimal" min={0} step="any" value={value} placeholder={placeholder}
                    onChange={(e) => onChange(e.target.value)}
                    onWheel={(e) => e.currentTarget.blur()}
                    className={cn("w-full min-w-0 bg-transparent px-3 py-2 text-sm tabular-nums text-foreground outline-none placeholder:text-muted-foreground/50", NO_SPIN)}
                />
                {suffix && <span className="shrink-0 whitespace-nowrap pr-3 text-xs text-muted-foreground">{suffix}</span>}
            </span>
            {hint && <span className="mt-1 block text-[11px] leading-snug text-muted-foreground">{hint}</span>}
        </label>
    );
}

function CellInput({ value, onChange, ariaLabel, placeholder, text, className }: {
    value: string; onChange: (v: string) => void; ariaLabel: string; placeholder?: string; text?: boolean; className?: string;
}) {
    return (
        <input
            type={text ? "text" : "number"} inputMode={text ? undefined : "decimal"} min={text ? undefined : 0} step={text ? undefined : "any"}
            value={value} placeholder={placeholder} aria-label={ariaLabel}
            onChange={(e) => onChange(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onWheel={text ? undefined : (e) => e.currentTarget.blur()}
            className={cn(
                "w-full min-w-0 rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground outline-none placeholder:text-muted-foreground/50 focus:border-orange-400",
                !text && "text-right tabular-nums", !text && NO_SPIN, className,
            )}
        />
    );
}

export default function MarginCalcTab() {
    const [presets, setPresets] = useState<MarginPresets | null>(null);
    const [error, setError] = useState("");
    const [sheets, setSheets] = useState<Record<string, SheetForm>>({});
    const [market, setMarket] = useState("");
    const [ready, setReady] = useState(false);

    useEffect(() => {
        let cancelled = false;
        fetch("/api/talpha/margin-calc", { cache: "no-store" })
            .then(async (r) => {
                const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
                if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
                return j as MarginPresets;
            })
            .then((p) => {
                if (cancelled) return;
                const saved = readSaved();
                setPresets(p);
                setSheets(Object.fromEntries(p.markets.map((m) => [m.code, mergeSaved(defaultSheet(m), saved.sheets?.[m.code])])));
                setMarket(saved.market && p.markets.some((m) => m.code === saved.market) ? saved.market : firstMarket(p.markets));
                setReady(true);
            })
            .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : "Không tải được số mặc định"); });
        return () => { cancelled = true; };
    }, []);

    // Lưu ở trình duyệt mỗi lần đổi — tắt trang mở lại vẫn còn bảng đang tính dở.
    useEffect(() => {
        if (!ready) return;
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: SAVE_VERSION, market, sheets })); } catch { /* trình duyệt chặn lưu: vẫn tính được */ }
    }, [ready, market, sheets]);

    const preset = presets?.markets.find((m) => m.code === market) || null;
    const sheet = sheets[market] || null;

    const patch = useCallback((p: Partial<SheetForm>) => {
        setSheets((all) => (all[market] ? { ...all, [market]: { ...all[market], ...p } } : all));
    }, [market]);
    const patchCombo = (id: string, p: Partial<ComboForm>) => {
        if (sheet) patch({ combos: sheet.combos.map((c) => (c.id === id ? { ...c, ...p } : c)) });
    };
    const addCombo = () => {
        if (!sheet) return;
        const qty = sheet.combos.reduce((mx, c) => Math.max(mx, Math.floor(parseAmount(c.qty))), 0) + 1;
        const id = `c${Date.now().toString(36)}`;
        patch({ combos: [...sheet.combos, { id, name: `Mua ${qty}`, qty: String(qty), price: "", goods: "", weight: "" }], selected: id });
    };
    const removeCombo = (id: string) => {
        if (!sheet || sheet.combos.length <= 1) return;
        const combos = sheet.combos.filter((c) => c.id !== id);
        patch({ combos, selected: sheet.selected === id ? combos[0].id : sheet.selected });
    };
    const reset = () => {
        if (preset && window.confirm(`Xoá số đang nhập của ${preset.display} và điền lại theo bảng phí mặc định?`)) {
            setSheets((all) => ({ ...all, [preset.code]: defaultSheet(preset) }));
        }
    };

    const weightFees = preset?.weight_fees || null;
    const rows = useMemo(() => {
        if (!sheet) return [];
        // Bảng phí theo cân tra lại từ state `presets` ngay trong này: `preset` ở ngoài còn đi vào defaultSheet() (nút Đặt lại)
        // nên React Compiler không cho lấy nó làm phụ thuộc của useMemo.
        const byWeight = presets?.markets.find((m) => m.code === market)?.weight_fees || null;
        const fees = {
            packing: parseAmount(sheet.packing), ship: parseAmount(sheet.ship), ship_vat_pct: parseAmount(sheet.vat) / 100,
            cod_flat: parseAmount(sheet.cod_flat), cod_pct: parseAmount(sheet.cod_pct) / 100, return_ship: parseAmount(sheet.return_ship),
        };
        // Gõ tỉ lệ ads GTC thì tiền quảng cáo từng combo tính theo doanh thu giao được của combo đó; không thì dùng ô tiền.
        const adsRatio = parseAmount(sheet.ads_pct) / 100;
        return sheet.combos.map((c) => {
            const autoGoods = comboGoodsVnd(parseAmount(c.qty), parseAmount(sheet.unit_cost), parseAmount(sheet.extra_cost));
            const goods = c.goods.trim() ? parseAmount(c.goods) : autoGoods;
            // Bảng phí theo cân (Nhật, Đài Loan, Singapore): cước theo cân của combo này, thu hộ theo giá bán của combo này.
            const autoKg = (parseAmount(c.qty) * parseAmount(sheet.unit_weight) + parseAmount(sheet.pack_weight)) / 1000;
            const wf = byWeight ? weightMarketFees(byWeight, {
                weight_kg: c.weight.trim() ? parseAmount(c.weight) : autoKg, price: parseAmount(c.price), kind_key: sheet.kind,
                freight_rate_vnd: parseAmount(sheet.fee_rate), rate_vnd: parseAmount(sheet.rate),
                return_fee: parseAmount(sheet.refusal), remote_share: parseAmount(sheet.remote_pct) / 100,
            }) : null;
            const result = computeMargin({
                price: parseAmount(c.price), rate_vnd: parseAmount(sheet.rate), goods_vnd: goods, fees: wf ? wf.fees : fees,
                delivery_rate: parseAmount(sheet.delivery) / 100, ads_vnd: adsRatio > 0 ? 0 : parseAmount(sheet.ads), ads_gtc_ratio: adsRatio,
            });
            return { combo: c, autoGoods, goods, result, filled: parseAmount(c.price) > 0, autoKg, wf };
        });
    }, [sheet, presets, market]);

    if (error) {
        return (
            <div className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
            </div>
        );
    }
    if (!presets || !ready) {
        return <div className="flex items-center justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-orange-500" /></div>;
    }
    if (!preset || !sheet) {
        return <p className={cn(CARD, "text-sm text-muted-foreground")}>Tài khoản chưa được giao thị trường nào để tính.</p>;
    }

    const cur = preset.symbol;
    const p = Math.min(1, parseAmount(sheet.delivery) / 100);
    const delivered = Math.round(p * 100);
    const adsRatio = parseAmount(sheet.ads_pct) / 100;
    const adsByRatio = adsRatio > 0;
    const adsByCost = !adsByRatio && parseAmount(sheet.ads) > 0;
    const hasAds = adsByRatio || adsByCost;
    const hasRate = parseAmount(sheet.rate) > 0;
    const selected = rows.find((r) => r.combo.id === sheet.selected) || rows[0];
    const returnTotal = selected.result.returned.total;
    // Hai ô quảng cáo quy đổi qua lại theo combo đang chọn — cần giá bán + tỷ giá mới quy được.
    const sel = selected.result;
    const canConvertAds = selected.filled && hasRate;
    const selName = `“${selected.combo.name || "combo"}”`;

    return (
        <div className="space-y-4">
            {/* ── Chọn nước ── */}
            <div className="flex flex-wrap items-center gap-2">
                <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-muted/40 p-1" role="tablist" aria-label="Thị trường">
                    {presets.markets.map((m) => (
                        <button
                            key={m.code} type="button" role="tab" aria-selected={m.code === market}
                            onClick={() => setMarket(m.code)}
                            className={cn(
                                "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-all",
                                m.code === market ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {m.flag && <span aria-hidden>{m.flag}</span>}
                            {m.display}
                            {m.planned && <span className="rounded bg-amber-100 px-1 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">đang cân nhắc</span>}
                        </button>
                    ))}
                </div>
                <button type="button" onClick={reset}
                    className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted">
                    <RotateCcw className="h-3.5 w-3.5" /> Đặt lại theo bảng phí
                </button>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
                {/* ── Thông số chung: tỷ giá, tỷ lệ giao, giá vốn, quảng cáo ── */}
                <section className={CARD}>
                    <h2 className="text-base font-semibold text-foreground">Thông số chung</h2>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <NumField
                            label={`Tỷ giá — 1 ${preset.currency} bằng`} value={sheet.rate} onChange={(v) => patch({ rate: v })} suffix="đ"
                            hint={preset.rate_vnd ? `Đang khai trong luật: ${preset.rate_vnd.toLocaleString("vi-VN")} đ` : "Nước này chưa khai tỷ giá — nhập tay"}
                        />
                        <div>
                            <NumField label="Tỷ lệ giao hàng ước tính" value={sheet.delivery} onChange={(v) => patch({ delivery: v })} suffix="%" />
                            <input
                                type="range" min={0} max={100} step={1} value={delivered} aria-label="Tỷ lệ giao hàng ước tính"
                                onChange={(e) => patch({ delivery: e.target.value })}
                                className="mt-2 w-full accent-orange-500"
                            />
                            <span className="block text-[11px] leading-snug text-muted-foreground">
                                100 đơn gửi đi → {delivered} đơn giao thành công · {100 - delivered} đơn hoàn
                            </span>
                        </div>
                        <NumField
                            label="Giá vốn 1 sản phẩm" value={sheet.unit_cost} onChange={(v) => patch({ unit_cost: v })} suffix="đ" placeholder="0"
                            hint="Tiền hàng của combo = số lượng × giá vốn này"
                        />
                        <NumField
                            label="Kèm theo mỗi đơn (hộp, quà…)" value={sheet.extra_cost} onChange={(v) => patch({ extra_cost: v })} suffix="đ" placeholder="0"
                            hint="Cộng một lần cho mỗi đơn, không nhân số lượng"
                        />
                        {/* Quảng cáo: gõ MỘT trong hai ô, gõ ô này thì xoá ô kia — ô kia hiện số quy đổi (mờ) của combo đang chọn. */}
                        <NumField
                            label="Chi phí quảng cáo cho 1 đơn" value={sheet.ads} suffix="đ"
                            onChange={(v) => patch(v.trim() ? { ads: v, ads_pct: "" } : { ads: v })}
                            placeholder={adsByRatio && canConvertAds ? Math.round(sel.ads_vnd).toLocaleString("vi-VN") : "0"}
                        />
                        <NumField
                            label="Tỉ lệ ads GTC" value={sheet.ads_pct} suffix="%"
                            onChange={(v) => patch(v.trim() ? { ads_pct: v, ads: "" } : { ads_pct: v })}
                            placeholder={adsByCost && canConvertAds && sel.ads_per_revenue !== null ? fmtLocal(sel.ads_per_revenue * 100) : "0"}
                        />
                        <p className="-mt-1.5 text-[11px] leading-snug text-muted-foreground sm:col-span-2">
                            {!hasAds ? (
                                <>Không bắt buộc — nhập MỘT trong hai ô, ô kia tự tính (hiện số mờ). Tỉ lệ ads GTC = quảng cáo ÷ doanh thu giao thành công. Để trống cả hai: biên lợi nhuận là số TRƯỚC quảng cáo, kèm trần quảng cáo được phép tiêu cho mỗi đơn.</>
                            ) : !canConvertAds ? (
                                <>Nhập giá bán của {selName} để quy đổi giữa tiền quảng cáo và tỉ lệ ads GTC.</>
                            ) : adsByCost ? (
                                <>{selName}: {fmtVnd(sel.ads_vnd)} ÷ doanh thu giao thành công {fmtVnd(sel.revenue_vnd)} (giao {fmtPct(p, 0)}) = tỉ lệ ads GTC <strong className="font-semibold text-foreground">{fmtPct(sel.ads_per_revenue)}</strong> · bằng {fmtPct(sel.ads_per_price)} giá bán.</>
                            ) : (
                                <>{selName}: {fmtPct(adsRatio)} × doanh thu giao thành công {fmtVnd(sel.revenue_vnd)} (giao {fmtPct(p, 0)}) = <strong className="font-semibold text-foreground">{fmtVnd(sel.ads_vnd)}</strong> quảng cáo cho mỗi đơn gửi đi · bằng {fmtPct(sel.ads_per_price)} giá bán.</>
                            )}
                        </p>
                    </div>
                </section>

                {/* ── Chi phí FFM một đơn ── */}
                <section className={CARD}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <h2 className="text-base font-semibold text-foreground">Chi phí FFM một đơn <span className="font-normal text-muted-foreground">({preset.currency})</span></h2>
                        {preset.partner && <span className="text-xs text-muted-foreground">{preset.partner}</span>}
                    </div>
                    {preset.fee_note && (
                        <p className={cn("mt-2 rounded-lg px-3 py-2 text-xs leading-snug",
                            preset.fees || weightFees ? "bg-muted/50 text-muted-foreground" : "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300")}>
                            {preset.fee_note}
                        </p>
                    )}
                    {weightFees && selected.wf ? (
                        <WeightFeeFields
                            w={weightFees} wf={selected.wf} sheet={sheet} patch={patch} cur={cur} selName={selName}
                            filled={selected.filled} returnTotal={returnTotal} rate={parseAmount(sheet.rate)}
                        />
                    ) : (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                            <NumField label="Phí đóng hàng (đơn hoàn cũng mất)" value={sheet.packing} onChange={(v) => patch({ packing: v })} suffix={`${cur} / đơn`} placeholder="0" />
                            {preset.packing_tiers.length > 1 && (
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                    {preset.packing_tiers.map((t) => (
                                        <button
                                            key={t.max_orders_per_day} type="button" onClick={() => patch({ packing: String(t.fee) })}
                                            className={cn(
                                                "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
                                                parseAmount(sheet.packing) === t.fee
                                                    ? "border-orange-300 bg-orange-50 text-orange-700 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-300"
                                                    : "border-border text-muted-foreground hover:text-foreground",
                                            )}
                                        >
                                            Dưới {t.max_orders_per_day} đơn/ngày · {fmtLocal(t.fee)} {cur}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                        <NumField label="Phí ship đơn giao thành công" value={sheet.ship} onChange={(v) => patch({ ship: v })} suffix={`${cur} / đơn`} placeholder="0" />
                        <NumField label="VAT trên phí ship" value={sheet.vat} onChange={(v) => patch({ vat: v })} suffix="%" placeholder="0" />
                        <NumField label="Phí thu hộ COD — cố định" value={sheet.cod_flat} onChange={(v) => patch({ cod_flat: v })} suffix={`${cur} / đơn`} placeholder="0" />
                        <NumField label="Phí thu hộ COD — theo % tiền COD" value={sheet.cod_pct} onChange={(v) => patch({ cod_pct: v })} suffix="% COD" placeholder="0" />
                        <NumField
                            className="sm:col-span-2"
                            label="Phí ship đơn hoàn" value={sheet.return_ship} onChange={(v) => patch({ return_ship: v })} suffix={`${cur} / đơn`} placeholder="0"
                            hint={`Một đơn hoàn mất: đóng hàng + ship đơn hoàn = ${fmtLocal(returnTotal)} ${cur}${hasRate && preset.currency !== "VND" ? ` (${fmtVnd(returnTotal * parseAmount(sheet.rate))})` : ""} — không tính phí ship của đơn giao thành công.`}
                        />
                    </div>
                    )}
                </section>
            </div>

            {/* ── Giá bán & tiền hàng theo combo + kết quả từng dòng ── */}
            <section className={CARD}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <h2 className="text-base font-semibold text-foreground">Giá bán &amp; tiền hàng theo combo</h2>
                    <span className="text-xs text-muted-foreground">
                        Biên lợi nhuận {hasAds ? "sau quảng cáo" : "trước quảng cáo"} · tính trên doanh thu thực thu, giao {fmtPct(p, 0)}
                    </span>
                </div>
                <div className="-mx-4 mt-3 overflow-x-auto px-4 md:-mx-5 md:px-5">
                    <table className={cn("w-full border-separate border-spacing-0 text-sm", weightFees ? "min-w-[1060px]" : "min-w-[940px]")}>
                        <thead>
                            <tr className="text-left text-xs font-medium text-muted-foreground">
                                <th className="w-8 pb-2" />
                                <th className="min-w-[9rem] pb-2 pr-2">Combo</th>
                                <th className="w-20 pb-2 pr-2 text-right">Số lượng</th>
                                {weightFees && <th className="w-32 pb-2 pr-2 text-right">Cân tính cước (kg)</th>}
                                <th className="w-32 pb-2 pr-2 text-right">Giá bán ({preset.currency})</th>
                                <th className="w-32 pb-2 pr-3 text-right">Quy ra VNĐ</th>
                                <th className="w-36 pb-2 pr-3 text-right">Tiền hàng (đ)</th>
                                <th className="w-36 pb-2 pr-3 text-right">Lãi / đơn gửi đi</th>
                                <th className="w-28 pb-2 pr-2 text-right">Biên lợi nhuận</th>
                                <th className="w-8 pb-2" />
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(({ combo: c, autoGoods, result: r, filled, wf }) => {
                                const active = c.id === selected.combo.id;
                                return (
                                    <tr key={c.id} onClick={() => patch({ selected: c.id })}
                                        className={cn("cursor-pointer", active ? "bg-orange-50/70 dark:bg-orange-500/[0.07]" : "hover:bg-muted/40")}>
                                        <td className="rounded-l-lg py-1.5 pl-2">
                                            <input type="radio" name="combo-chi-tiet" checked={active} onChange={() => patch({ selected: c.id })}
                                                aria-label={`Xem chi tiết ${c.name || "combo"}`} className="accent-orange-500" />
                                        </td>
                                        <td className="py-1.5 pr-2"><CellInput text value={c.name} onChange={(v) => patchCombo(c.id, { name: v })} ariaLabel="Tên combo" placeholder="Tên combo" /></td>
                                        <td className="py-1.5 pr-2"><CellInput value={c.qty} onChange={(v) => patchCombo(c.id, { qty: v })} ariaLabel={`Số lượng — ${c.name}`} placeholder="0" /></td>
                                        {wf && (
                                            <td className="py-1.5 pr-2">
                                                <CellInput value={c.weight} onChange={(v) => patchCombo(c.id, { weight: v })} ariaLabel={`Cân tính cước — ${c.name}`}
                                                    placeholder={fmtLocal(wf.charged_kg)} />
                                            </td>
                                        )}
                                        <td className="py-1.5 pr-2"><CellInput value={c.price} onChange={(v) => patchCombo(c.id, { price: v })} ariaLabel={`Giá bán — ${c.name}`} placeholder="0" /></td>
                                        <td className="py-1.5 pr-3 text-right tabular-nums text-foreground">{filled && hasRate ? fmtVnd(r.price_vnd) : "—"}</td>
                                        <td className="py-1.5 pr-3">
                                            <CellInput value={c.goods} onChange={(v) => patchCombo(c.id, { goods: v })} ariaLabel={`Tiền hàng — ${c.name}`}
                                                placeholder={Math.round(autoGoods).toLocaleString("vi-VN")} />
                                        </td>
                                        <td className={cn("py-1.5 pr-3 text-right font-medium tabular-nums", filled && hasRate ? tone(r.profit_vnd) : "text-muted-foreground")}>
                                            {filled && hasRate ? fmtVnd(r.profit_vnd) : "—"}
                                        </td>
                                        <td className={cn("py-1.5 pr-2 text-right text-base font-semibold tabular-nums", filled && hasRate ? tone(r.margin) : "text-muted-foreground")}>
                                            {filled && hasRate ? fmtPct(r.margin) : "—"}
                                        </td>
                                        <td className="rounded-r-lg py-1.5 pr-1 text-right">
                                            <button type="button" disabled={rows.length <= 1} aria-label={`Xoá ${c.name || "combo"}`}
                                                onClick={(e) => { e.stopPropagation(); removeCombo(c.id); }}
                                                className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-rose-600 disabled:opacity-30">
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <button type="button" onClick={addCombo}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted">
                        <Plus className="h-3.5 w-3.5" /> Thêm combo
                    </button>
                    <span className="text-[11px] text-muted-foreground">
                        Ô Tiền hàng để trống = số lượng × giá vốn + phần kèm theo (số mờ trong ô); gõ số vào là dùng số đó cho riêng combo ấy.
                        {weightFees && <> Ô Cân tính cước để trống = số lượng × cân 1 sản phẩm + bao bì, làm tròn lên bậc {fmtLocal(weightFees.step_kg)} kg (số mờ trong ô).</>}
                    </span>
                </div>
            </section>

            {/* ── Chi tiết combo đang chọn ── */}
            {!hasRate ? (
                <p className={cn(CARD, "text-sm text-muted-foreground")}>Nhập tỷ giá để quy giá bán ra VNĐ.</p>
            ) : !selected.filled ? (
                <p className={cn(CARD, "text-sm text-muted-foreground")}>Nhập giá bán của “{selected.combo.name || "combo"}” để xem chi tiết.</p>
            ) : (
                <Detail
                    name={selected.combo.name || "combo"} r={selected.result} goods={selected.goods} currency={preset.currency}
                    rate={parseAmount(sheet.rate)} p={p} hasAds={hasAds} adsByRatio={adsByRatio}
                    vatPct={parseAmount(sheet.vat)} codPct={parseAmount(sheet.cod_pct)} codFlat={parseAmount(sheet.cod_flat)}
                    w={weightFees} wf={selected.wf} remotePct={Math.min(100, parseAmount(sheet.remote_pct))}
                    returnFeeInput={parseAmount(sheet.refusal)}
                />
            )}

            <p className="text-[11px] leading-relaxed text-muted-foreground">
                Mọi số tính bình quân trên MỘT ĐƠN GỬI ĐI: đơn hoàn không ra tiền nhưng vẫn mất {weightFees ? returnLossText(weightFees, selected.result.returned.return_ship > 0, (selected.wf?.remote_local || 0) > 0) : "phí đóng hàng + phí ship đơn hoàn"}, đơn giao được phải gánh.
                Hàng hoàn coi như về kho bán tiếp nên không mất tiền hàng. Số bạn nhập chỉ lưu trên trình duyệt này.
            </p>
        </div>
    );
}

const CHIP = "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors";
const CHIP_ON = "border-orange-300 bg-orange-50 text-orange-700 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-300";
const CHIP_OFF = "border-border text-muted-foreground";

/**
 * Ô nhập phí FFM của nước có bảng phí THEO CÂN (NAZA Nhật 08/12/2026 · NAZA Đài Loan, Singapore 23/12/2026): loại hàng /
 * kênh giao · tỷ giá tiền cước · cân 1 sản phẩm + bao bì · phí riêng của đơn hoàn · % đơn vùng xa (bảng có phụ thu mới hiện).
 * Cước và phí thu hộ KHÔNG có ô nhập — tính cho từng combo theo cân và giá bán của combo đó; khung này chỉ hiện bảng giá
 * và số của combo đang chọn.
 */
function WeightFeeFields({ w, wf, sheet, patch, cur, selName, filled, returnTotal, rate }: {
    w: WeightFees; wf: WeightFeeResult; sheet: SheetForm; patch: (p: Partial<SheetForm>) => void; cur: string; selName: string;
    filled: boolean; returnTotal: number; rate: number;
}) {
    const unit = freightUnit(w);
    const step = fmtLocal(w.step_kg);
    const kindKey = wf.kind?.key || "";
    const hasTiers = w.cod_tiers.length > 0;
    const hasPctCod = w.cod_pct > 0 || w.cod_min > 0;
    const surchargeKinds = w.kinds.filter((k) => k.cod_surcharge);
    const codRule = hasTiers ? "tự chọn bậc theo giá bán từng combo"
        : hasPctCod ? `${fmtLocal(w.cod_pct * 100)}% tiền thu hộ${w.cod_min > 0 ? `, tối thiểu ${fmtLocal(w.cod_min)} ${unit} / đơn` : ""}`
            : surchargeKinds.length > 0 ? "bảng giá không thu, trừ đơn COD lớn" : "bảng giá không thu";
    const codWhen = w.cod_on_return ? ", đơn hoàn vẫn thu" : hasTiers || hasPctCod ? " — chỉ đơn giao thành công" : "";
    const returnUnit = w.return_fee_unit === "freight" ? unit : cur;
    return (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">{w.kind_title} — cước theo cân, bằng {unit}</span>
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={w.kind_title}>
                    {w.kinds.map((k) => (
                        <button key={k.key} type="button" role="radio" aria-checked={k.key === kindKey} onClick={() => patch({ kind: k.key })}
                            className={cn(CHIP, "max-w-full text-left", k.key === kindKey ? CHIP_ON : cn(CHIP_OFF, "hover:text-foreground"))}>
                            <span className="block text-xs">{k.label}</span>
                            <span className="block font-normal">{kindText(k, unit)}</span>
                        </button>
                    ))}
                </div>
                {w.parcel_fee > 0 && (
                    <span className="mt-1.5 block text-[11px] leading-snug text-muted-foreground">
                        Cộng {w.parcel_fee_label.toLowerCase()} {fmtLocal(w.parcel_fee)} {unit} / đơn — đơn hoàn cũng mất.
                    </span>
                )}
            </div>
            <NumField
                label={`Tỷ giá cước — 1 ${w.freight_currency} bằng`} value={sheet.fee_rate} onChange={(v) => patch({ fee_rate: v })} suffix="đ"
                hint={`Đang khai trong luật: ${w.freight_rate_vnd.toLocaleString("vi-VN")} đ`}
            />
            <NumField
                label={`${w.return_fee_label} (đơn hoàn)`} value={sheet.refusal} onChange={(v) => patch({ refusal: v })}
                suffix={`${returnUnit} / đơn`} placeholder="0"
                hint={`Bảng giá: ${w.return_fee > 0 ? `${fmtLocal(w.return_fee)} ${returnUnit} / đơn` : "miễn phí"}`}
            />
            <NumField label="Cân nặng 1 sản phẩm" value={sheet.unit_weight} onChange={(v) => patch({ unit_weight: v })} suffix="g" placeholder="0" />
            <NumField label="Bao bì, hộp mỗi đơn" value={sheet.pack_weight} onChange={(v) => patch({ pack_weight: v })} suffix="g" placeholder="0" />
            {w.remote_surcharge > 0 && (
                <NumField
                    className="sm:col-span-2" label="Đơn giao vùng xa" value={sheet.remote_pct} onChange={(v) => patch({ remote_pct: v })} suffix="% số đơn" placeholder="0"
                    hint={`${w.remote_areas ? `${w.remote_areas}: phụ thu` : "Phụ thu"} ${fmtInt(w.remote_surcharge)} ${cur} / kiện — nhập phần đơn rơi vào vùng xa; để trống = chưa tính.`}
                />
            )}
            <div className="sm:col-span-2">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">{w.cod_label} — {codRule}{codWhen}</span>
                {hasTiers && (
                    <div className="flex flex-wrap gap-1.5">
                        {w.cod_tiers.map((t, i) => (
                            <span key={t.max_cod} className={cn(CHIP, filled && wf.cod_tier_index === i ? CHIP_ON : CHIP_OFF)}>
                                COD {codTierLabel(w.cod_tiers, i, cur)} · {fmtInt(t.fee)} {cur}
                            </span>
                        ))}
                    </div>
                )}
                {surchargeKinds.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                        {surchargeKinds.map((k) => (k.cod_surcharge ? (
                            <span key={k.key} className={cn(CHIP, filled && k.key === kindKey && wf.cod_surcharge_local > 0 ? CHIP_ON : CHIP_OFF)}>
                                {k.label}: COD trên {fmtInt(k.cod_surcharge.over_cod)} {cur} phụ thu {fmtLocal(k.cod_surcharge.pct * 100)}%
                            </span>
                        ) : null))}
                    </div>
                )}
                {hasPctCod && filled && rate > 0 && (
                    <span className="block text-[11px] leading-snug text-muted-foreground">
                        {selName}: {wf.cod_at_min ? `chạm mức tối thiểu ${fmtLocal(w.cod_min)} ${unit}` : `${fmtLocal(w.cod_pct * 100)}% × giá bán`} = {fmtLocal(wf.cod_fee)} {cur} một đơn giao được.
                    </span>
                )}
                {filled && wf.cod_surcharge_local > 0 && wf.kind?.cod_surcharge && (
                    <span className="mt-1 block text-[11px] leading-snug text-muted-foreground">
                        {selName}: giá bán vượt {fmtInt(wf.kind.cod_surcharge.over_cod)} {cur} → phụ thu {fmtLocal(wf.kind.cod_surcharge.pct * 100)}% = {fmtLocal(wf.cod_surcharge_local)} {cur} một đơn giao được.
                    </span>
                )}
            </div>
            <p className="text-[11px] leading-snug text-muted-foreground sm:col-span-2">
                Cân tính cước của combo = số lượng × cân 1 sản phẩm + bao bì, làm tròn lên bậc {step} kg (tối thiểu {step} kg).
                {w.volumetric_divisor ? <> Kiện cồng kềnh tính theo cân thể tích D × R × C (cm) ÷ {fmtInt(w.volumetric_divisor)} nếu lớn hơn cân thật — khi đó gõ thẳng số kg vào cột “Cân tính cước” của combo.</> : null}
                {" "}{selName}: {fmtLocal(wf.charged_kg)} kg → cước {fmtLocal(wf.freight)} {unit}
                {wf.parcel_fee > 0 ? <> + {w.parcel_fee_label.toLowerCase()} {fmtLocal(wf.parcel_fee)} {unit}</> : null}
                {rate > 0 ? <> = {fmtLocal(wf.freight_local + wf.parcel_local)} {cur}</> : null}.
                {filled && rate > 0 ? <> Một đơn hoàn mất {returnLossText(w, wf.return_local > 0, wf.remote_local > 0)} = <strong className="font-semibold text-foreground">{fmtLocal(returnTotal)} {cur}</strong> ({fmtVnd(returnTotal * rate)}).</> : null}
            </p>
        </div>
    );
}

function Stat({ label, value, sub, valueClass }: { label: string; value: string; sub?: React.ReactNode; valueClass?: string }) {
    return (
        <div className="rounded-lg border border-border bg-background p-3">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className={cn("mt-1 text-xl font-semibold tabular-nums", valueClass || "text-foreground")}>{value}</p>
            {sub && <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{sub}</p>}
        </div>
    );
}

function Detail({ name, r, goods, currency, rate, p, hasAds, adsByRatio, vatPct, codPct, codFlat, w, wf, remotePct, returnFeeInput }: {
    name: string; r: MarginResult; goods: number; currency: string; rate: number; p: number; hasAds: boolean; adsByRatio: boolean;
    vatPct: number; codPct: number; codFlat: number;
    /** Nước có bảng phí theo cân (Nhật, Đài Loan, Singapore): bảng phí + phần đã tính cho combo đang chọn; nước phí cố định thì null. */
    w: WeightFees | null; wf: WeightFeeResult | null; remotePct: number;
    /** Phí riêng của đơn hoàn người dùng đang nhập, theo đơn vị của bảng phí theo cân (tệ hoặc tiền nước bán). */
    returnFeeInput: number;
}) {
    const share = (v: number) => (r.revenue_vnd > 0 ? fmtPct(v / r.revenue_vnd) : "—");
    const pctP = fmtPct(p, 0);
    const pctQ = fmtPct(1 - p, 0);
    const flow: { label: string; how: string; value: number; minus?: boolean; total?: boolean }[] = [
        { label: "Doanh thu thực thu", how: `${pctP} × ${fmtVnd(r.price_vnd)}`, value: r.revenue_vnd },
        { label: "Tiền hàng", how: `${pctP} × ${fmtVnd(goods)}`, value: r.goods_vnd, minus: true },
        { label: "FFM đơn giao thành công", how: `${pctP} × ${fmtLocal(r.success.total)} ${currency}`, value: r.ffm_success_vnd, minus: true },
        { label: "FFM đơn hoàn", how: `${pctQ} × ${fmtLocal(r.returned.total)} ${currency}`, value: r.ffm_return_vnd, minus: true },
        ...(hasAds ? [{
            label: "Quảng cáo", value: r.ads_vnd, minus: true,
            how: adsByRatio ? `tỉ lệ ads GTC ${fmtPct(r.ads_per_revenue)} × doanh thu thực thu` : `mỗi đơn gửi đi · tỉ lệ ads GTC ${fmtPct(r.ads_per_revenue)}`,
        }] : []),
        { label: "Lợi nhuận", how: hasAds ? "sau quảng cáo" : "trước quảng cáo", value: r.profit_vnd, total: true },
    ];
    const codHow = [codFlat > 0 ? `${fmtLocal(codFlat)} ${currency}` : "", codPct > 0 ? `${fmtLocal(codPct)}% COD` : ""].filter(Boolean).join(" + ") || "—";
    // Bảng phí theo cân (Nhật, Đài Loan, Singapore): cước (từng chặng) + phí cố định một kiện + phụ thu vùng xa mất ở CẢ đơn
    // giao được lẫn đơn hoàn; thu hộ chỉ đơn giao được, trừ bảng thu cả đơn hoàn (Nhật); đơn hoàn thêm phí riêng của nó.
    type Row = [string, string, number];
    const unit = w ? freightUnit(w) : "";
    // Chặng đồng giá cho mấy kg đầu (chặng cuối Singapore: 28 tệ tới 2 kg): kiện nhẹ hơn mức đó thì ghi "2 kg đầu", không ghi
    // như thể kiện nặng 2 kg.
    const legKg = (i: number, chargedKg: number) => {
        const leg = wf?.kind?.legs[i];
        return leg && leg.base_kg > leg.step_kg && chargedKg <= leg.base_kg + 1e-9 ? `${fmtLocal(leg.base_kg)} kg đầu` : `${fmtLocal(chargedKg)} kg`;
    };
    const weightRows: Row[] | null = w && wf ? [
        ...wf.legs.map((l, i): Row => [
            wf.legs.length > 1 ? l.label : "Cước theo cân",
            `${legKg(i, l.charged_kg)} · ${fmtLocal(l.amount)} ${unit}${i === 0 && wf.kind && w.kinds.length > 1 ? ` · ${wf.kind.label}` : ""}`,
            l.amount_local,
        ]),
        ...(wf.parcel_fee > 0 ? [[w.parcel_fee_label, `${fmtLocal(wf.parcel_fee)} ${unit} / đơn`, wf.parcel_local] as Row] : []),
        ...(wf.remote_local > 0 ? [["Phụ thu vùng xa", `${fmtLocal(remotePct)}% số đơn × ${fmtInt(w.remote_surcharge)} ${currency}`, wf.remote_local] as Row] : []),
    ] : null;
    const surcharge = wf?.kind?.cod_surcharge || null;
    const weightCodRow: Row | null = w && wf ? [w.cod_label, [
        !w.cod_tiers.length ? "" : wf.cod_over
            ? `COD vượt ${fmtInt(w.cod_tiers[w.cod_tiers.length - 1].max_cod)} ${currency} — tạm lấy bậc cao nhất`
            : `COD ${codTierLabel(w.cod_tiers, wf.cod_tier_index, currency)}`,
        !(w.cod_pct > 0 || w.cod_min > 0) ? "" : wf.cod_at_min ? `tối thiểu ${fmtLocal(w.cod_min)} ${unit} / đơn` : `${fmtLocal(w.cod_pct * 100)}% tiền thu hộ`,
        wf.cod_surcharge_local > 0 && surcharge ? `COD trên ${fmtInt(surcharge.over_cod)} ${currency}: phụ thu ${fmtLocal(surcharge.pct * 100)}%` : "",
    ].filter(Boolean).join(" + ") || "bảng giá không thu", wf.cod_fee] : null;
    const successRows: Row[] = weightRows && weightCodRow ? [...weightRows, weightCodRow] : [
        ["Phí đóng hàng", `${fmtLocal(r.success.packing)} ${currency}`, r.success.packing],
        ["Phí ship", `${fmtLocal(r.success.ship)} ${currency}`, r.success.ship],
        ["VAT", vatPct > 0 ? `${fmtLocal(vatPct)}% phí ship` : "—", r.success.ship_vat],
        ["Phí thu hộ COD", codHow, r.success.cod_fee],
    ];
    const returnRows: Row[] = w && weightRows && weightCodRow ? [
        ...weightRows,
        ...(w.cod_on_return ? [weightCodRow] : []),
        [w.return_fee_label, !(r.returned.return_ship > 0) ? "miễn phí"
            : w.return_fee_unit === "freight" ? `${fmtLocal(returnFeeInput)} ${unit} / đơn` : `${fmtLocal(r.returned.return_ship)} ${currency} / đơn`,
        r.returned.return_ship],
    ] : [
        ["Phí đóng hàng", `${fmtLocal(r.returned.packing)} ${currency}`, r.returned.packing],
        ["Phí ship đơn hoàn", `${fmtLocal(r.returned.return_ship)} ${currency}`, r.returned.return_ship],
    ];
    const breakeven = r.breakeven_delivery_rate;

    return (
        <section className={CARD}>
            <h2 className="text-base font-semibold text-foreground">Chi tiết — {name}</h2>
            <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat
                    label={`Biên lợi nhuận ${hasAds ? "sau quảng cáo" : "trước quảng cáo"}`} value={fmtPct(r.margin)} valueClass={tone(r.margin)}
                    sub={hasAds ? `Trước quảng cáo: ${fmtPct(r.margin_before_ads)}` : "Lợi nhuận ÷ doanh thu thực thu"}
                />
                <Stat label="Lãi bình quân 1 đơn gửi đi" value={fmtVnd(r.profit_vnd)} valueClass={tone(r.profit_vnd)}
                    sub={`Giá bán ${fmtVnd(r.price_vnd)} · giao ${pctP}`} />
                <Stat
                    label="Trần quảng cáo cho 1 đơn" value={r.max_ads_vnd > 0 ? fmtVnd(r.max_ads_vnd) : "Không còn"} valueClass={tone(r.max_ads_vnd)}
                    sub={r.max_ads_vnd > 0 ? `Tiêu tới đây là hoà vốn — ${fmtPct(r.max_ads_per_price)} giá bán · tỉ lệ ads GTC ${fmtPct(r.max_ads_per_revenue)}` : "Chưa tính quảng cáo đã lỗ"}
                />
                <Stat
                    label="Tỷ lệ giao hoà vốn" value={breakeven === null ? "Không có" : fmtPct(breakeven)}
                    valueClass={breakeven === null ? tone(-1) : breakeven <= p ? tone(1) : tone(-1)}
                    sub={breakeven === null ? "Giao 100% vẫn lỗ" : breakeven === 0 ? "Giao bao nhiêu cũng không lỗ" : "Giao dưới mức này là lỗ"}
                />
            </div>

            <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div>
                    <h3 className="text-sm font-semibold text-foreground">Bình quân 1 đơn gửi đi</h3>
                    <table className="mt-2 w-full text-sm">
                        <tbody>
                            {flow.map((f) => (
                                <tr key={f.label} className={cn("border-t border-border", f.total && "font-semibold")}>
                                    <td className="py-2 pr-2">
                                        <span className="text-foreground">{f.minus ? "− " : f.total ? "= " : ""}{f.label}</span>
                                        <span className="block text-[11px] font-normal text-muted-foreground">{f.how}</span>
                                    </td>
                                    <td className={cn("whitespace-nowrap py-2 pr-3 text-right tabular-nums", f.total ? tone(f.value) : "text-foreground")}>
                                        {f.minus ? "−" : ""}{fmtVnd(f.value)}
                                    </td>
                                    <td className="w-16 whitespace-nowrap py-2 text-right tabular-nums text-muted-foreground">{share(f.value)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <p className="mt-2 rounded-lg bg-muted/50 px-3 py-2 text-xs leading-snug text-muted-foreground">
                        {hasAds ? (
                            <>
                                Tỉ lệ ads GTC (quảng cáo ÷ doanh thu giao thành công): <strong className="text-sm font-semibold text-foreground">{fmtPct(r.ads_per_revenue)}</strong>
                                {" "}· trần hoà vốn {r.max_ads_vnd > 0 ? fmtPct(r.max_ads_per_revenue) : "không còn"} · so với giá bán {fmtPct(r.ads_per_price)}.
                            </>
                        ) : (
                            <>
                                Trần tỉ lệ ads GTC (quảng cáo ÷ doanh thu giao thành công, tới đây là hoà vốn):{" "}
                                <strong className="text-sm font-semibold text-foreground">{r.max_ads_vnd > 0 ? fmtPct(r.max_ads_per_revenue) : "không còn"}</strong>.
                            </>
                        )}
                    </p>
                    <p className="mt-2 text-[11px] leading-snug text-muted-foreground">
                        Cột phải: so với doanh thu thực thu. Chi phí FFM ÷ tiền COD của đơn (cách tính trong file báo giá 3PL): <strong className="font-semibold text-foreground">{fmtPct(r.ffm_per_cod, 2)}</strong>.
                    </p>
                </div>

                <div className="space-y-4">
                    <CostTable title="Tổng chi phí / đơn thành công" rows={successRows} total={r.success.total} currency={currency} rate={rate} />
                    <CostTable title="Tổng chi phí / đơn hoàn" rows={returnRows} total={r.returned.total} currency={currency} rate={rate} />
                </div>
            </div>
        </section>
    );
}

function CostTable({ title, rows, total, currency, rate }: {
    title: string; rows: [string, string, number][]; total: number; currency: string; rate: number;
}) {
    return (
        <div>
            <h3 className="text-sm font-semibold text-foreground">{title}</h3>
            <table className="mt-2 w-full text-sm">
                <thead>
                    <tr className="text-left text-xs font-medium text-muted-foreground">
                        <th className="pb-1.5 pr-2 font-medium">Dịch vụ</th>
                        <th className="pb-1.5 pr-2 font-medium">Chi phí</th>
                        <th className="pb-1.5 pr-2 text-right font-medium">Thành tiền {currency}</th>
                        <th className="pb-1.5 text-right font-medium">Thành tiền VNĐ</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map(([label, how, value]) => (
                        <tr key={label} className="border-t border-border">
                            <td className="py-1.5 pr-2 text-foreground">{label}</td>
                            <td className="py-1.5 pr-2 text-muted-foreground">{how}</td>
                            <td className="py-1.5 pr-2 text-right tabular-nums text-foreground">{fmtLocal(value)}</td>
                            <td className="py-1.5 text-right tabular-nums text-foreground">{fmtVnd(value * rate)}</td>
                        </tr>
                    ))}
                    <tr className="border-t border-border font-semibold">
                        <td className="py-1.5 pr-2 text-foreground" colSpan={2}>Tổng</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums text-foreground">{fmtLocal(total)}</td>
                        <td className="py-1.5 text-right tabular-nums text-foreground">{fmtVnd(total * rate)}</td>
                    </tr>
                </tbody>
            </table>
        </div>
    );
}
