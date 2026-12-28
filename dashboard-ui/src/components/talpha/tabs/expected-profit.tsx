"use client";

import { useEffect, useState } from "react";
import { format } from "date-fns";
import { formatVNDCompact, formatMoney, marketName } from "../utils";
import { ResultCard, WaterfallList, DASH } from "../report";
import {
    expectedByDeliveryRate, type MarketDayCogs, type MarketDaySales, type MarketDeliveryRate,
} from "@/lib/talpha/pnl-expected";

/*
 * Lãi gộp (dự kiến) — tính nhanh từ file TỔNG TEAM + /api/talpha/pnl-costs, CÙNG công thức với tab P&L.
 * 28/12/2026 (Sỹ Anh): khối này dời từ Tổng quan sang Kế toán → Lãi lỗ. Khối Insights ở Sản phẩm & Kho
 * dùng chung useExpectedProfit() để lấy ROAS + biên.
 */

interface Team { ads: number; ads_tiktok: number; doanh_so: number; ds_giao_tc: number }
interface Sheet {
    team: Team;
    markets: { code: string | null; ads: number; doanh_so: number }[];
    days: { date: string; ads: number; doanh_so: number }[];
    market_days?: MarketDaySales[];
}
interface Costs {
    total: { cogs_vnd: number; ship_vnd: number; orders: number; orders_cogs_full: number; orders_no_ship: number };
    days?: { date: string; cogs_vnd: number }[];
    market_days?: MarketDayCogs[];
    delivery_rates?: Record<string, MarketDeliveryRate>;
    restock_markets?: string[];
}

const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
const pctText = (v: number | null) => (v === null ? DASH : `${v.toFixed(1)}%`);
const signed = (n: number) => `${n >= 0 ? "+" : ""}${formatMoney(n)}`;

async function fetchJson<T>(url: string): Promise<T> {
    const r = await fetch(url);
    const d = await r.json();
    if (!r.ok || d?.error) throw new Error(d?.error || `HTTP ${r.status}`);
    return d as T;
}

function compute(sheet: Sheet, costs: Costs | null) {
    const t = sheet.team;
    const expected = expectedByDeliveryRate({
        markets: sheet.markets, days: sheet.days, market_days: sheet.market_days,
        cost_days: costs?.days, cost_market_days: costs?.market_days,
        delivery_rates: costs?.delivery_rates, restock_markets: costs?.restock_markets,
    });
    const revenue = expected.revenue;
    const ship = costs?.total.ship_vnd ?? 0;
    const cogs = costs ? expected.cogs : 0;
    const profit = revenue - t.ads - ship - cogs;
    return {
        t, costs: costs?.total ?? null, expected, revenue, ship, cogs, profit,
        margin: pct(profit, revenue),
        roas: t.ads > 0 ? t.doanh_so / t.ads : 0,
        hasRates: !!costs?.delivery_rates && expected.avgRate != null,
    };
}
export type ExpectedProfit = ReturnType<typeof compute>;

/** `costs` null trong kết quả = không đọc được chi phí: ô lãi phải ghi là thiếu, không coi là 0. */
export function useExpectedProfit(dateRange?: { from: Date; to: Date }) {
    const [state, setState] = useState<{ loading: boolean; data: ExpectedProfit | null; error: string | null }>(
        { loading: true, data: null, error: null });
    const from = format(dateRange?.from ?? new Date(), "yyyy-MM-dd");
    const to = format(dateRange?.to ?? new Date(), "yyyy-MM-dd");
    useEffect(() => {
        let cancelled = false;
        setState({ loading: true, data: null, error: null });
        Promise.allSettled([
            fetchJson<Sheet>(`/api/talpha/sheet-report?from=${from}&to=${to}`),
            fetchJson<Costs>(`/api/talpha/pnl-costs?from=${from}&to=${to}&delivery_rate=1`),
        ]).then(([s, c]) => {
            if (cancelled) return;
            if (s.status === "rejected") setState({ loading: false, data: null, error: String(s.reason?.message || s.reason) });
            else setState({ loading: false, data: compute(s.value, c.status === "fulfilled" ? c.value : null), error: null });
        });
        return () => { cancelled = true; };
    }, [from, to]);
    return state;
}

export function ExpectedProfitCard({ dateRange }: { dateRange?: { from: Date; to: Date } }) {
    const { loading, data, error } = useExpectedProfit(dateRange);
    if (loading) return <div className="h-64 animate-pulse rounded-xl border border-border bg-card" />;
    if (!data) {
        return (
            <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                Không tính được lãi gộp dự kiến: {error}
            </div>
        );
    }
    const { t, costs, expected, revenue, ship, cogs, profit, margin, roas, hasRates } = data;
    return (
        <ResultCard
            emoji="📊"
            title="Lãi gộp (dự kiến)"
            note="Bản tính nhanh, cùng số với tab P&L: doanh số × tỉ lệ giao thành công từng nước − tiền ads − phí ship ước tính − giá vốn. Đơn hoàn vẫn mất phí ship và giá vốn (trừ UAE: hàng hoàn về kho D&T bán tiếp). Chưa trừ chi phí vận hành. Khác khối Lợi nhuận sau cùng ở trên: khối đó tính trên từng kiện thật và phí 3PL thật."
            value={signed(profit)}
            caption={margin === null ? "chưa có doanh số" : `biên ${margin.toFixed(1)}% trên doanh thu dự kiến`}
            tone={profit >= 0 ? "good" : "bad"}
            segments={[
                { color: "bg-slate-400", value: Math.max(0, t.doanh_so - revenue), label: "Hoàn dự kiến" },
                { color: "bg-rose-400", value: t.ads - t.ads_tiktok, label: "Ads Facebook" },
                { color: "bg-violet-400", value: t.ads_tiktok, label: "Ads TikTok" },
                { color: "bg-amber-400", value: ship, label: "Phí ship" },
                { color: "bg-sky-400", value: cogs, label: "Giá vốn" },
                { color: "bg-emerald-500", value: Math.max(0, profit), label: "Lãi gộp" },
            ]}
            subStats={[
                { label: "ROAS", value: `${roas.toFixed(2)}×`, hint: "doanh số ÷ tiền ads" },
                { label: "% Ads/DT", value: pctText(pct(t.ads, t.doanh_so)), hint: "cột % Ads/DT của Sheet" },
                {
                    label: "Đã giao xong",
                    value: formatVNDCompact(t.ds_giao_tc),
                    hint: `${pctText(pct(t.ds_giao_tc, t.doanh_so))} doanh số đã thành tiền giao TC`,
                },
            ]}
        >
            <WaterfallList
                rows={[
                    { label: "Doanh số (đơn đã chốt)", value: formatMoney(t.doanh_so), kind: "base" },
                    hasRates
                        ? { label: "Đơn hoàn dự kiến", hint: `giao thành công ${((expected.periodRate ?? 1) * 100).toFixed(1)}%${expected.marketsMissingRate.length ? ` · ${expected.marketsMissingRate.map(c => marketName(c)).join(", ")} lấy bình quân` : ""}`, value: formatMoney(t.doanh_so - revenue), kind: "minus" }
                        : { label: "Đơn hoàn dự kiến", hint: "chưa đo được tỉ lệ giao — đang coi giao hết", value: DASH, kind: "minus", missing: true },
                    { label: "Ads Facebook", value: formatMoney(t.ads - t.ads_tiktok), kind: "minus" },
                    { label: "Ads TikTok", value: formatMoney(t.ads_tiktok), kind: "minus" },
                    costs && costs.orders_no_ship < costs.orders
                        ? { label: "Phí ship", hint: costs.orders_no_ship ? `ước tính · ${costs.orders_no_ship} đơn chưa có bảng giá` : "ước tính — xem tab P&L", value: formatMoney(ship), kind: "minus" }
                        : { label: "Phí ship", hint: costs ? "chưa có bảng giá 3PL" : "không đọc được", value: DASH, kind: "minus", missing: true },
                    costs
                        ? { label: "Giá vốn", hint: costs.orders_cogs_full < costs.orders ? `thiếu giá ${costs.orders - costs.orders_cogs_full} đơn` : "đơn hoàn vẫn mất, trừ UAE", value: formatMoney(cogs), kind: "minus" }
                        : { label: "Giá vốn", hint: "không đọc được", value: DASH, kind: "minus", missing: true },
                    { label: "Chi phí vận hành", hint: "chưa tính", value: DASH, kind: "minus", missing: true },
                    { label: "Lãi gộp (dự kiến)", value: signed(profit), kind: "total" },
                ]}
            />
        </ResultCard>
    );
}
