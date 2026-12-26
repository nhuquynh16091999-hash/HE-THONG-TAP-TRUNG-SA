import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { DISPLAY, MARKETS_PUBLIC, UNASSIGNED, parseCampaign, isTestCampaign, parseAudience, AUDIENCE_DISPLAY, creditedMarketer,
         parseProductCode, productName, isUnknownProduct, isProductTesting } from "@/lib/talpha/rules";
import { personNumbersFromReports } from "@/lib/talpha/market-report-store";
import { getAccess } from "@/lib/talpha/access";
import { canMarket, seesAllMarkets, sqlCampaignMarketKey } from "@/lib/talpha/access-rules";

export const dynamic = "force-dynamic";

// ═══════════════════════════════════════════════════════════════════
// CHI PHÍ QUẢNG CÁO — nguồn cho tab "Chi phí quảng cáo".
//
// Rule #3: spend từ Meta ĐÃ LÀ VND (tài khoản bill bằng VND). Không nhân tỷ giá,
// không chia 100. Cột ngày là `date`, KHÔNG phải `date_start`.
//
// Ba cách bổ: theo ngày · theo tài khoản quảng cáo · theo marketer. Campaign có từ "test" đứng riêng được tách
// ra một ô riêng chứ không trộn vào chi phí bán hàng — nhưng vẫn báo ra, vì đó là tiền thật đã tiêu.
//
// THEO MARKETER (23/12/2026): tiền ads + tin nhắn từng người lấy ở bản số của vòng báo cáo
// (market_monthly_reports → personNumbersFromReports) — CÙNG số với Tổng quan và tin Telegram. Trước đó route
// tự cộng theo ô người chạy trong tên camp, không áp luật "người đã ngừng chạy → người cầm nước": tháng 12/2026
// dòng Thương ra 61,8tr (Tổng quan: "—"), Sỹ Anh 7,9tr (Tổng quan 57,9tr), Thái 60,9tr (72,8tr). Kho số chỉ còn
// dùng để đếm số camp / click của từng người (đã quy về người được tính số) và cho các bảng khác của tab.
// Camp test: hỏi luật theo NƯỚC của camp như vòng báo cáo (nước được miễn thì camp "test" vẫn là camp bán hàng).
// ═══════════════════════════════════════════════════════════════════

const marketDisplay = (key: string) => MARKETS_PUBLIC.markets.find((m) => m.key === key)?.display || key;

export async function GET(req: NextRequest) {
    const from = req.nextUrl.searchParams.get("from") || "";
    const to = req.nextUrl.searchParams.get("to") || "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        return NextResponse.json({ error: "from/to phải dạng YYYY-MM-DD" }, { status: 400 });
    }

    // Phân quyền theo team (05/10/2026): người xem một phần nước chỉ thấy chi tiêu của campaign
    // mang nước team mình ở tên — cùng luật tách nước của Sheet (campaignMarket). TKQC chạy chung
    // mọi nước nên lọc theo DÒNG campaign, không theo tài khoản.
    const a = await getAccess(req);
    const restricted = !a || !seesAllMarkets(a);
    const marketFilter = restricted ? `AND ${sqlCampaignMarketKey("campaign_name")} = ANY(@mk::text[])` : "";
    const queryParams = restricted ? { from, to, mk: a?.markets || [] } : { from, to };

    try {
        const dayRows = await query(`
                SELECT date, SUM(spend) AS spend, SUM(impressions) AS impressions,
                       SUM(clicks) AS clicks,
                       SUM(messaging_conversations_started) AS messages
                FROM fb_ads_data
                WHERE date BETWEEN @from::date AND @to::date ${marketFilter}
                GROUP BY 1 ORDER BY 1`, queryParams);

        const accRows = await query(`
                SELECT account_id, ANY_VALUE(account_name) AS account_name,
                       SUM(spend) AS spend,
                       SUM(messaging_conversations_started) AS messages
                FROM fb_ads_data
                WHERE date BETWEEN @from::date AND @to::date ${marketFilter}
                GROUP BY 1`, queryParams);

        // Theo camp × NGÀY: người được tính số của một camp phụ thuộc ngày (người ngừng chạy từ ngày nào) —
        // gom theo camp ở dưới bằng JS.
        const campDayRows = await query(`
                SELECT campaign_name, to_char(date, 'YYYY-MM-DD') AS day, ANY_VALUE(account_name) AS account_name,
                       SUM(spend) AS spend, SUM(clicks) AS clicks,
                       SUM(impressions) AS impressions,
                       SUM(messaging_conversations_started) AS messages
                FROM fb_ads_data
                WHERE date BETWEEN @from::date AND @to::date AND spend > 0 ${marketFilter}
                GROUP BY 1, 2`, queryParams);

        type Bucket = { spend: number; messages: number; clicks: number; impressions: number; campaigns: number };
        const empty = (): Bucket => ({ spend: 0, messages: 0, clicks: 0, impressions: 0, campaigns: 0 });
        type CampAgg = { campaign_name: string; account_name: string; spend: number; clicks: number; impressions: number; messages: number; last_day: string };
        const byCamp = new Map<string, CampAgg>();
        // Kho số theo người ĐƯỢC TÍNH SỐ: chỉ lấy số camp, click, lượt hiển thị (tiền + tin nhắn lấy ở bản báo cáo).
        const rawByCredited = new Map<string, { camps: Set<string>; clicks: number; impressions: number; spend: number }>();
        for (const r of campDayRows as Record<string, unknown>[]) {
            const name = String(r.campaign_name || "");
            const day = String(r.day || "");
            const c = byCamp.get(name) || { campaign_name: name, account_name: String(r.account_name || ""), spend: 0, clicks: 0, impressions: 0, messages: 0, last_day: "" };
            c.spend += Number(r.spend) || 0; c.clicks += Number(r.clicks) || 0;
            c.impressions += Number(r.impressions) || 0; c.messages += Number(r.messages) || 0;
            if (day > c.last_day) c.last_day = day;
            byCamp.set(name, c);
            const [market, key] = parseCampaign(name);
            if (!key || isTestCampaign(name, market)) continue;
            const credited = creditedMarketer(key, market, day);
            const b = rawByCredited.get(credited) || { camps: new Set<string>(), clicks: 0, impressions: 0, spend: 0 };
            b.camps.add(name); b.clicks += Number(r.clicks) || 0; b.impressions += Number(r.impressions) || 0; b.spend += Number(r.spend) || 0;
            rawByCredited.set(credited, b);
        }
        const campRows = [...byCamp.values()];
        // Tệp khách = cộng đồng ở Đài mà quảng cáo nhắm tới (Philippines,
        // Indonesia, Việt, người Đài). KHÔNG phải thị trường — hàng vẫn giao ở
        // Đài hết. Đây là chiều để biết tệp nào ra tin nhắn rẻ nhất.
        const byAudience = new Map<string, Bucket>();
        let audienceUnknown = 0;
        // Mã sản phẩm bóc từ tên campaign — nối chi phí quảng cáo với giá vốn để
        // tính lãi lỗ tới từng mã hàng.
        const byProduct = new Map<string, Bucket>();
        // Ba rổ khác nhau, đừng gộp: có mã · đang test chưa có mã · quên ghi mã.
        // Chỉ rổ cuối mới là lỗi đặt tên cần đi nhắc.
        let productTesting = 0;
        let productUnknown = 0;
        let testSpend = 0, testCampaigns = 0;
        let unknownSpend = 0;
        const unknownNames: string[] = [];

        for (const r of campRows) {
            const name = r.campaign_name;
            const spend = r.spend;

            // Đếm tệp khách TRƯỚC mọi lệnh continue. Đặt sau thì campaign test và
            // campaign chưa nhận ra marketer bị bỏ luôn khỏi bảng tệp — đã dính:
            // bảng tệp chỉ hiện 20,7/45,6 triệu mà nhìn vào không thấy thiếu.
            const aud = parseAudience(name);
            if (aud) {
                const ab = byAudience.get(aud) || empty();
                ab.spend += spend;
                ab.messages += Number(r.messages) || 0;
                ab.clicks += Number(r.clicks) || 0;
                ab.impressions += Number(r.impressions) || 0;
                ab.campaigns += 1;
                byAudience.set(aud, ab);
            } else {
                audienceUnknown += spend;
            }

            const sku = parseProductCode(name);
            if (sku) {
                const pb = byProduct.get(sku) || empty();
                pb.spend += spend;
                pb.messages += Number(r.messages) || 0;
                pb.clicks += Number(r.clicks) || 0;
                pb.campaigns += 1;
                byProduct.set(sku, pb);
            } else if (isProductTesting(name)) {
                productTesting += spend;
            } else {
                productUnknown += spend;
            }

            const [market, key] = parseCampaign(name);
            if (isTestCampaign(name, market)) { testSpend += spend; testCampaigns++; continue; }
            if (!key) {
                unknownSpend += spend;
                if (unknownNames.length < 20) unknownNames.push(name);
            }
        }

        // ── Theo marketer: số của vòng báo cáo, trong các nước người xem được thấy ──
        const person = await personNumbersFromReports(from, to, (k) => !restricted || (!!a && canMarket(a, k)));
        const personRows: [string, { ads: number; mess: number }][] = [
            ...Object.entries(person.people),
            ...(person.unassigned ? [[UNASSIGNED, person.unassigned] as [string, { ads: number; mess: number }]] : []),
        ];
        const marketers = personRows
            .filter(([, t]) => t.ads > 0 || t.mess > 0)
            .map(([key, t]) => {
                const raw = rawByCredited.get(key);
                return {
                    key,
                    marketer: DISPLAY[key] || key,
                    spend_vnd: t.ads,
                    messages: t.mess,
                    clicks: raw?.clicks ?? 0,
                    impressions: raw?.impressions ?? 0,
                    campaigns: raw?.camps.size ?? 0,
                    cost_per_message: t.mess > 0 ? t.ads / t.mess : null,
                };
            })
            .sort((a, b) => b.spend_vnd - a.spend_vnd);
        // Kho số vừa kéo có thể mới hơn bản báo cáo (ghi phút :20 mỗi giờ): đưa cả hai tổng ra để màn hình nói được
        // "bảng theo người đang chậm hơn kho X đ" thay vì để người xem tự thấy lệch mà không biết vì sao.
        const reportAds = personRows.reduce((n, [, t]) => n + t.ads, 0);
        const rawCreditedSpend = [...rawByCredited.values()].reduce((n, b) => n + b.spend, 0);

        const audiences = Array.from(byAudience.entries())
            .map(([key, b]) => ({
                key,
                audience: AUDIENCE_DISPLAY[key] || key,
                spend_vnd: b.spend,
                messages: b.messages,
                clicks: b.clicks,
                campaigns: b.campaigns,
                cost_per_message: b.messages > 0 ? b.spend / b.messages : null,
            }))
            .sort((a, b) => b.spend_vnd - a.spend_vnd);

        const products = Array.from(byProduct.entries())
            .map(([code, b]) => ({
                code,
                name: productName(code),
                // Chưa khai giá vốn thì lãi gộp của mã này sẽ ẢO CAO — nêu ra chứ
                // không im lặng để người đọc tưởng đang lãi tốt.
                cost_declared: !isUnknownProduct(code),
                spend_vnd: b.spend,
                messages: b.messages,
                campaigns: b.campaigns,
                cost_per_message: b.messages > 0 ? b.spend / b.messages : null,
            }))
            .sort((a, b) => b.spend_vnd - a.spend_vnd);

        const campaigns = campRows
            .map((r) => {
                const name = r.campaign_name;
                const [market, key] = parseCampaign(name);
                // Người được tính số (theo ngày tiêu tiền gần nhất của camp) — khác người chạy khi người đó đã ngừng chạy.
                const credited = key ? creditedMarketer(key, market, r.last_day) : null;
                return {
                    campaign_name: name,
                    account_name: r.account_name,
                    marketer: key ? (DISPLAY[key] || key) : null,
                    credited_to: credited && credited !== key ? (DISPLAY[credited] || credited) : null,
                    audience: (() => { const a = parseAudience(name); return a ? (AUDIENCE_DISPLAY[a] || a) : null; })(),
                    product_code: parseProductCode(name),
                    is_test: isTestCampaign(name, market),
                    spend_vnd: r.spend,
                    clicks: r.clicks,
                    impressions: r.impressions,
                    messages: r.messages,
                };
            })
            .sort((a, b) => b.spend_vnd - a.spend_vnd);

        const daily = (dayRows as Record<string, unknown>[]).map((r) => ({
            date: String(r.date ?? ""),
            spend_vnd: Number(r.spend) || 0,
            impressions: Number(r.impressions) || 0,
            clicks: Number(r.clicks) || 0,
            messages: Number(r.messages) || 0,
        }));

        const accounts = (accRows as Record<string, unknown>[])
            .map((r) => ({
                account_id: String(r.account_id || ""),
                account_name: String(r.account_name || r.account_id || ""),
                spend_vnd: Number(r.spend) || 0,
                messages: Number(r.messages) || 0,
            }))
            .filter((a) => a.spend_vnd > 0)
            .sort((a, b) => b.spend_vnd - a.spend_vnd);

        const totalSpend = daily.reduce((s, d) => s + d.spend_vnd, 0);

        return NextResponse.json({
            from, to,
            daily, accounts, marketers, audiences, products, campaigns,
            // Bảng "Theo marketer" đọc bản nào: giờ ghi, tháng chưa có bản (số tháng đó KHÔNG nằm trong bảng), nước đã cộng.
            marketer_source: {
                written_at: person.written_at,
                missing_months: person.missing_months,
                markets: person.markets.map((key) => ({ key, display: marketDisplay(key) })),
                report_ads_vnd: reportAds,
                raw_ads_vnd: rawCreditedSpend,
            },
            // Số mang tên người đã ngừng chạy, đã tính cho người cầm nước (nằm sẵn trong số của người nhận).
            transfers: person.transfers.map((t) => ({
                ...t, tu_display: DISPLAY[t.tu] || t.tu, sang_display: DISPLAY[t.sang] || t.sang, market_display: marketDisplay(t.market),
            })),
            totals: {
                spend_vnd: totalSpend,
                messages: daily.reduce((s, d) => s + d.messages, 0),
                clicks: daily.reduce((s, d) => s + d.clicks, 0),
                impressions: daily.reduce((s, d) => s + d.impressions, 0),
                // Tách riêng chứ không giấu: đây vẫn là tiền đã tiêu.
                test_spend_vnd: testSpend,
                test_campaigns: testCampaigns,
                // Campaign không đọc ra được marketer — nêu thẳng thay vì im lặng
                // nuốt mất, vì đó là dấu hiệu tên campaign đặt sai quy ước.
                unattributed_spend_vnd: unknownSpend,
                unattributed_samples: unknownNames,
                audience_unknown_spend_vnd: audienceUnknown,
                product_testing_spend_vnd: productTesting,
                product_unknown_spend_vnd: productUnknown,
                product_no_cost_spend_vnd: Array.from(byProduct.entries())
                    .filter(([c]) => isUnknownProduct(c))
                    .reduce((n, [, b]) => n + b.spend, 0),
            },
        });
    } catch (e) {
        console.error("ad-spend route lỗi:", e);
        return NextResponse.json({ error: "Query lỗi" }, { status: 500 });
    }
}
