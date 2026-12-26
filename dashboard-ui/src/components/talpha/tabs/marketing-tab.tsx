"use client";

import { useEffect, useState } from "react";
import { format } from "date-fns";
import {
    BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
    ResponsiveContainer,
} from "recharts";
import { TrendingUp, DollarSign, Users, MessageCircle } from "lucide-react";
import TabSkeleton from "@/components/ui/tab-skeleton";
import { formatVNDCompact } from "../utils";
import { PlatformBadge } from "../platform-badge";
import { accountLabel, isTikTokAccount, splitSpend } from "@/lib/talpha/ad-platform";

// Một dòng của file TỔNG TEAM (/api/talpha/sheet-report?from&to) — cùng số với tab Tổng quan.
// ads_tiktok = phần TikTok nằm trong ads; thiếu khi bản số theo nước ghi trước 23/12/2026 (chưa tách TikTok từng người).
type Metrics = { ads: number; ads_tiktok?: number; mess: number; don: number; doanh_so: number; ds_giao_tc: number };
type MarketerRow = Metrics & { tab: string; display: string };
// Số mang tên người đã ngừng chạy (`tu`) đã tính cho người cầm nước (`sang`) — /api/talpha/marketer-perf.
type Transfer = { tu: string; sang: string; market: string; tu_display: string; sang_display: string; market_display: string; ads: number; don: number };

interface Props { dateRange?: { from: Date; to: Date }; projectId?: string }

/** Hai ô Facebook / TikTok của tiền ads. Không có số tách thì gạch ngang, không coi như 0. */
function AdsSplitCells({ m }: { m: Metrics }) {
    const cell = (n: number | undefined) => <td className="py-2 pl-3 text-right font-mono text-muted-foreground">{n && n > 0 ? formatVNDCompact(n) : "—"}</td>;
    return <>{cell(m.ads_tiktok === undefined ? undefined : m.ads - m.ads_tiktok)}{cell(m.ads_tiktok)}</>;
}

export default function TALPHAMarketingTab({ dateRange }: Props) {
    const [loading, setLoading] = useState(true);
    const [marketers, setMarketers] = useState<MarketerRow[]>([]);
    const [unassigned, setUnassigned] = useState<Metrics | null>(null);
    const [sheetError, setSheetError] = useState<string | null>(null);
    // Xem theo team (phân quyền 05/10/2026): tab người trong Sheet gộp MỌI nước của người đó, nên bảng từng
    // người lấy từ /api/talpha/marketer-perf — CÙNG bộ ô của vòng báo cáo, chỉ cộng các nước của team (23/12/2026;
    // trước đó route tự tính từ kho số nên lệch Tổng quan).
    const [teamScoped, setTeamScoped] = useState(false);
    const [transfers, setTransfers] = useState<Transfer[]>([]);
    const [accounts, setAccounts] = useState<any[]>([]);
    const [summary, setSummary] = useState({ spend: 0, messages: 0, impressions: 0, cpm: 0 });

    useEffect(() => {
        async function fetchData() {
            setLoading(true);
            try {
                const from = dateRange?.from ? format(dateRange.from, "yyyy-MM-dd") : "2025-01-01";
                const to = dateRange?.to ? format(dateRange.to, "yyyy-MM-dd") : format(new Date(), "yyyy-MM-dd");

                // A1: query qua view chuẩn — vw_fb_ads_std (spend VND) cho phần số Meta.
                // Bảng từng người đọc file TỔNG TEAM (Sỹ Anh chốt 28/09/2026); xem theo team thì đọc bản số theo
                // nước × người của cùng vòng báo cáo (/api/talpha/marketer-perf) — không màn nào tự gán người.
                const queries = [
                    // Q0: Account breakdown (spend VND)
                    `SELECT
                        account_name,
                        ROUND(SUM(spend), 0) as spend,
                        SUM(messages) as messages,
                        SUM(impressions) as impressions,
                        SUM(clicks) as clicks,
                        COUNT(DISTINCT campaign_id) as campaigns
                    FROM vw_fb_ads_std
                    WHERE date BETWEEN '${from}' AND '${to}' AND spend > 0
                    GROUP BY 1 ORDER BY spend DESC`,

                    // Q1: Total (spend VND)
                    `SELECT
                        ROUND(SUM(spend), 0) as spend,
                        SUM(messages) as messages,
                        SUM(impressions) as impressions
                    FROM vw_fb_ads_std
                    WHERE date BETWEEN '${from}' AND '${to}' AND spend > 0`,
                ];

                const fetchSheetReport = (f: string, t: string) =>
                    fetch(`/api/talpha/sheet-report?from=${f}&to=${t}`)
                        .then(async r => {
                            const d = await r.json();
                            if (!r.ok || d.error) throw new Error(d.error || `HTTP ${r.status}`);
                            return d;
                        });
                const [results, perf, people] = await Promise.all([
                    Promise.all(
                        queries.map(q =>
                            fetch("/api/query", {
                                method: "POST", headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ query: q })
                            }).then(r => r.json()).catch(() => ({ data: [] }))
                        )
                    ),
                    fetchSheetReport(from, to).catch((e: Error) => ({ error: e.message })),
                    // Số từng người trong các nước người xem được thấy + phần số đã chuyển tên (người ngừng chạy).
                    fetch(`/api/talpha/marketer-perf?from=${from}&to=${to}`).then(r => r.json()).catch(() => null),
                ]);

                // Bảng từng người = các tab người của file TỔNG TEAM.
                setSheetError(perf.error || null);
                setMarketers(perf.marketers || []);
                setUnassigned(perf.unassigned || null);
                setTeamScoped(!!perf.scoped);
                setTransfers(people?.transfers || []);
                if (perf.scoped) {
                    // Xem theo team: cùng bộ ô của vòng báo cáo, chỉ cộng các nước của team.
                    setMarketers(people?.marketers || []);
                    setUnassigned(people?.unassigned || null);
                    if (!people?.marketers) setSheetError(people?.error || "không đọc được số từng người");
                    else if ((people.missing_months || []).length) setSheetError(`tháng ${people.missing_months.join(", ")} chưa có bản số — bảng không gồm (các) tháng đó`);
                }

                setAccounts((results[0].data || []).map((r: any) => ({
                    account_name: r.account_name || "Unknown", account_id: accountLabel(r.account_name) || "Unknown",
                    spend: r.spend || 0, messages: r.messages || 0,
                    impressions: r.impressions || 0, clicks: r.clicks || 0, campaigns: r.campaigns || 0,
                })));

                const s = results[1].data?.[0] || {};
                // Tin nhắn theo Sheet (cùng số tab Tổng quan): Meta không báo mess ở Nhật nên số
                // trong kho thiếu phần Nhật — Sheet đã có phần đó đếm từ Pancake. Sheet lỗi / thiếu
                // tháng thì lùi về số trong kho.
                const messSheet = !perf.error && !(perf.missing_months || []).length ? perf.team?.mess : null;
                setSummary({
                    spend: s.spend || 0, messages: messSheet ?? (s.messages || 0),
                    impressions: s.impressions || 0,
                    cpm: s.impressions > 0 ? (s.spend / s.impressions) * 1000 : 0,
                });
            } catch (e) { console.error(e); } finally { setLoading(false); }
        }
        fetchData();
    }, [dateRange]);

    if (loading) return <TabSkeleton />;
    const byPlatform = splitSpend(accounts);

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                    { label: "Chi phí Ads (VND)", value: formatVNDCompact(summary.spend), sub: byPlatform.tiktok > 0 ? `Facebook ${formatVNDCompact(byPlatform.meta)} · TikTok ${formatVNDCompact(byPlatform.tiktok)}` : "", icon: DollarSign, color: "text-amber-600 dark:text-amber-400" },
                    { label: "Messages", value: summary.messages.toLocaleString("vi-VN"), icon: MessageCircle, color: "text-blue-600 dark:text-blue-400" },
                    { label: "Impressions", value: summary.impressions.toLocaleString("vi-VN"), icon: Users, color: "text-purple-600 dark:text-purple-400" },
                    { label: "CPM (VND)", value: formatVNDCompact(summary.cpm), icon: TrendingUp, color: "text-cyan-600 dark:text-cyan-400" },
                ].map((kpi, i) => (
                    <div key={i} className="bg-card border border-border rounded-xl p-4 shadow-sm">
                        <div className="flex items-center gap-2 mb-2">
                            <kpi.icon className={`h-4 w-4 ${kpi.color}`} />
                            <span className="text-xs text-muted-foreground">{kpi.label}</span>
                        </div>
                        <div className={`text-2xl font-bold ${kpi.color}`}>{kpi.value}</div>
                        {"sub" in kpi && kpi.sub && <div className="mt-1 text-[11px] text-muted-foreground">{kpi.sub}</div>}
                    </div>
                ))}
            </div>

            {/* Bảng người 9 cột (tách Facebook / TikTok 23/12/2026) nên rộng hơn khối TKQC: 3/5 — 2/5. */}
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
                <div className="bg-card border border-border rounded-xl p-4 shadow-sm lg:col-span-3">
                    <h3 className="text-sm font-semibold text-foreground">👤 Hiệu suất Marketer</h3>
                    <p className="mb-3 mt-0.5 text-[11px] leading-snug text-muted-foreground">
                        {teamScoped
                            ? <>Số của từng người TRONG các nước của team — cùng bộ số với tab Tổng quan và bot Telegram, chỉ cộng nước của team.
                                Doanh số là đơn đã chốt; DS giao TC là phần đã giao xong.</>
                            : <>Tab của từng người trong file TỔNG TEAM — cùng số với tab Tổng quan và bot Telegram. Doanh số là đơn đã chốt;
                                DS giao TC là phần đã giao xong.</>}
                        {" "}Đơn có mã quảng cáo tính cho chủ camp; đơn không có mã mới theo tên gắn trên POS.
                    </p>
                    {sheetError && <p className="mb-2 text-xs text-rose-600 dark:text-rose-400">Không đọc được {teamScoped ? "số từng người" : "file TỔNG TEAM"}: {sheetError}</p>}
                    <div className="overflow-auto max-h-[400px]">
                        <table className="w-full whitespace-nowrap text-sm">
                            <thead>
                                <tr className="text-muted-foreground text-xs border-b border-border">
                                    <th className="text-left py-2 pl-2 font-medium">#</th>
                                    <th className="text-left py-2 font-medium">Marketer</th>
                                    <th className="text-right py-2 pl-3 font-medium">Tổng ads</th>
                                    <th className="text-right py-2 pl-3 font-medium">Facebook</th>
                                    <th className="text-right py-2 pl-3 font-medium">TikTok</th>
                                    <th className="text-right py-2 pl-3 font-medium">Đơn</th>
                                    <th className="text-right py-2 pl-3 font-medium">Doanh số</th>
                                    <th className="text-right py-2 pl-3 font-medium">% Ads/DT</th>
                                    <th className="text-right py-2 pl-3 pr-2 font-medium">DS giao TC</th>
                                </tr>
                            </thead>
                            <tbody>
                                {marketers.map((m, i) => (
                                    <tr key={m.tab} className="border-b border-border/60 hover:bg-muted/50">
                                        <td className="py-2 pl-2 text-muted-foreground">{i + 1}</td>
                                        <td className="py-2 text-foreground font-medium">
                                            {m.display}
                                            {m.mess > 0 && <span className="ml-1 text-xs text-muted-foreground">· {m.mess.toLocaleString("vi-VN")} tin</span>}
                                        </td>
                                        <td className="py-2 pl-3 text-right text-amber-600 dark:text-amber-400 font-mono">{m.ads > 0 ? formatVNDCompact(m.ads) : "—"}</td>
                                        <AdsSplitCells m={m} />
                                        <td className="py-2 pl-3 text-right text-blue-600 dark:text-blue-400 font-mono">{m.don}</td>
                                        <td className="py-2 pl-3 text-right text-emerald-600 dark:text-emerald-400 font-mono">{formatVNDCompact(m.doanh_so)}</td>
                                        <td className="py-2 pl-3 text-right font-mono text-muted-foreground">{m.doanh_so > 0 && m.ads > 0 ? `${((m.ads / m.doanh_so) * 100).toFixed(1)}%` : "—"}</td>
                                        <td className="py-2 pl-3 text-right pr-2 font-mono text-muted-foreground">{m.ds_giao_tc > 0 ? formatVNDCompact(m.ds_giao_tc) : "—"}</td>
                                    </tr>
                                ))}
                                {unassigned && (unassigned.don > 0 || unassigned.ads > 0) && (
                                    <tr className="border-b border-border/60 text-muted-foreground">
                                        <td className="py-2 pl-2">—</td>
                                        <td className="py-2 italic" title="Đơn của shop chưa nối được với ai, có trong TỔNG của Sheet từ 19/12/2026">(không gán)</td>
                                        <td className="py-2 pl-3 text-right font-mono">{unassigned.ads > 0 ? formatVNDCompact(unassigned.ads) : "—"}</td>
                                        <AdsSplitCells m={unassigned} />
                                        <td className="py-2 pl-3 text-right font-mono">{unassigned.don}</td>
                                        <td className="py-2 pl-3 text-right font-mono">{formatVNDCompact(unassigned.doanh_so)}</td>
                                        <td className="py-2 pl-3 text-right font-mono">—</td>
                                        <td className="py-2 pl-3 text-right pr-2 font-mono">{unassigned.ds_giao_tc > 0 ? formatVNDCompact(unassigned.ds_giao_tc) : "—"}</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                    {transfers.length > 0 && (
                        <ul className="mt-3 space-y-1 border-t border-border/60 pt-2 text-[11px] leading-snug text-muted-foreground">
                            {transfers.map((t) => (
                                <li key={`${t.tu}|${t.sang}|${t.market}`}>
                                    Camp <b className="font-medium text-foreground">{t.tu_display}</b> chạy ở {t.market_display}:{" "}
                                    {formatVNDCompact(t.ads)} ads · {t.don.toLocaleString("vi-VN")} đơn — đã tính cho{" "}
                                    <b className="font-medium text-foreground">{t.sang_display}</b>.
                                </li>
                            ))}
                        </ul>
                    )}
                </div>

                <div className="bg-card border border-border rounded-xl p-4 shadow-sm lg:col-span-2">
                    <h3 className="text-sm font-semibold text-foreground mb-4">📊 Tài khoản quảng cáo (VND)</h3>
                    <ResponsiveContainer width="100%" height={200}>
                        <BarChart data={accounts} layout="vertical">
                            <CartesianGrid strokeDasharray="3 3" stroke="#B1AEA0" strokeOpacity={0.25} />
                            <XAxis type="number" tick={{ fill: "#8A8675", fontSize: 11 }} tickFormatter={v => formatVNDCompact(v)} />
                            <YAxis type="category" dataKey="account_name" tickFormatter={accountLabel} tick={{ fill: "#8A8675", fontSize: 10 }} width={140} />
                            <Tooltip cursor={{ fill: "rgba(148,163,184,0.15)" }}
                                contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, color: "hsl(var(--foreground))" }}
                                formatter={(v: number) => [formatVNDCompact(v), ""]} />
                            <Bar dataKey="spend" name="Spend (VND)" fill="#FF7312" radius={[0, 4, 4, 0]} />
                        </BarChart>
                    </ResponsiveContainer>
                    <div className="mt-4 space-y-2">
                        {accounts.map((a: any, i: number) => (
                            <div key={i} className="flex items-center justify-between gap-3 text-xs text-muted-foreground border-b border-border/40 pb-1">
                                <span className="flex items-center gap-1.5 font-medium text-foreground">{a.account_id}<PlatformBadge account={a.account_name} /></span>
                                <div className="flex shrink-0 gap-4 whitespace-nowrap">
                                    <span>{a.campaigns} campaigns</span>
                                    {!isTikTokAccount(a.account_name) && <span>{a.messages.toLocaleString("vi-VN")} msgs</span>}
                                    <span className="text-amber-600 dark:text-amber-400 font-mono">{formatVNDCompact(a.spend)}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}
