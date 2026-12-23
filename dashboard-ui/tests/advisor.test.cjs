/** Quân sư (22/12/2026): bản tóm số + khuôn bản tham mưu là hàm thuần — thử gom số, làm sạch câu trả lời AI, bản dự phòng. */
const assert = require("assert");
const { buildDigest, digestSourceKeys } = require("../.test-build/advisor/digest.js");
const { normalizeBrief, parseJsonLoose, ruleBrief, advisorUserPrompt, spellOutMarkets, digestForAi, moneyText, percentText, changeText, ADVISOR_SYSTEM_PROMPT, TASK_TABS } = require("../.test-build/advisor/brief.js");
const { sourcePaths } = require("../.test-build/risk/sources-plan.js");
const { checkBrief } = require("../.test-build/advisor/verify.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };
const ok = (body) => ({ ok: true, status: 200, path: "x", body });
const MARKETS = [{ code: "TW", display: "Đài Loan" }, { code: "AE", display: "UAE" }, { code: "SG", display: "Singapore" }];
const SRC = {
    sheet7: ok({
        team: { ads: 100e6, don: 200, doanh_so: 400e6 },
        markets: [{ code: "TW", ads: 30e6, don: 120, doanh_so: 250e6 }, { code: "AE", ads: 70e6, don: 80, doanh_so: 150e6 }],
        marketers: [{ display: "An", ads: 60e6, don: 150, doanh_so: 300e6 }, { display: "Bình", ads: 40e6, don: 50, doanh_so: 100e6 }, { display: "Nghỉ", ads: 0, don: 0, doanh_so: 0 }],
    }),
    sheetPrev7: ok({ team: { ads: 90e6, don: 250, doanh_so: 500e6 }, markets: [{ code: "TW", ads: 30e6, don: 150, doanh_so: 300e6 }] }),
    sheetMonth: ok({ team: { ads: 300e6, don: 700, doanh_so: 1400e6 } }),
    pnl7: ok({ delivery_rates: { TW: { r: 0.8 }, AE: { r: 0.5 } } }),
    income: ok({ nuoc: [{ code: "TW", don: 400, doanh_so: 800e6, ads: 100e6, loi_nhuan: { du_kien: 120e6, toi_thieu: 60e6 } }, { code: "AE", don: 300, doanh_so: 600e6, ads: 200e6, loi_nhuan: { du_kien: -40e6, toi_thieu: -90e6 } }] }),
    targets: ok({ monthly_revenue_vnd: { "2026-12": 2000e6 } }),
    delivery7_TW: ok({ rows: [{ ten: "Vòng A", ads: 10e6, don: 60, doanh_so: 120e6 }, { ten: "Không chạy", ads: 0, don: 0, doanh_so: 0 }] }),
    delivery7_AE: { ok: false, status: 500, path: "x", body: null, error: "lỗi" },
};
const ALERTS = [
    { severity: "warning", market: "TW", title: "Nhỏ", detail: "d", action: "a", money_vnd: 5e6, tab: "overview" },
    { severity: "critical", market: "AE", title: "UAE: 367 triệu chưa có sao kê", detail: "d".repeat(400), action: "Đòi sao kê", money_vnd: 367e6, tab: "cod-recon" },
    { severity: "critical", market: "AE", title: "Nhỏ hơn", detail: "", action: "", money_vnd: 10e6, tab: "tab-la" },
    { severity: "info", market: null, title: "Theo dõi", detail: "", action: "", money_vnd: null, tab: null },
];
const D = buildDigest(SRC, ALERTS, "2026-12-22", MARKETS);

t("bản tóm: chép số 7 ngày, tháng, KPI; nước không có số (SG) bị bỏ", () => {
    assert.deepStrictEqual(D.ca_team.bay_ngay, { ads: 100e6, don: 200, doanh_so: 400e6 });
    assert.strictEqual(D.ca_team.thay_doi_doanh_so, -0.2);                 // 400 so với 500
    assert.deepStrictEqual(D.nuoc.map((m) => m.thay_doi_doanh_so), [-0.167, null]);   // TW 250 so với 300; UAE kỳ trước không có số
    assert.deepStrictEqual(D.thang, { ngay_thu: 22, so_ngay: 31, doanh_so: 1400e6, don: 700, ads: 300e6, kpi_doanh_so: 2000e6, loi_nhuan_du_kien: 80e6 });
    assert.deepStrictEqual(D.nuoc.map((m) => m.code), ["TW", "AE"]);
});
t("bản tóm: ads ÷ doanh thu giao được = ads ÷ (doanh số × tỷ lệ giao)", () => {
    const tw = D.nuoc[0], ae = D.nuoc[1];
    assert.strictEqual(tw.ads_tren_doanh_thu_giao, 0.15);       // 30 ÷ (250 × 0,8)
    assert.strictEqual(ae.ads_tren_doanh_thu_giao, 0.933);      // 70 ÷ (150 × 0,5)
    assert.strictEqual(ae.thang.loi_nhuan_du_kien, -40e6);
    assert.deepStrictEqual(tw.san_pham_7_ngay.map((p) => p.ten), ["Vòng A"]);
});
t("bản tóm: cảnh báo xếp nguy cấp trước, tiền lớn trước; chi tiết bị cắt; nguồn hỏng được ghi", () => {
    assert.deepStrictEqual(D.canh_bao.map((a) => a.tieu_de), ["UAE: 367 triệu chưa có sao kê", "Nhỏ hơn", "Nhỏ", "Theo dõi"]);
    assert.strictEqual(D.canh_bao[0].chi_tiet.length, 260);
    assert.deepStrictEqual(D.canh_bao_tong, { nguy_cap: 2, can_xu_ly: 1, theo_doi: 1 });
    assert.deepStrictEqual(D.nguon_thieu, ["delivery7_AE", "delivery7_SG"]);
    assert.deepStrictEqual(D.nguoi_chay_7_ngay.map((p) => p.ten), ["An", "Bình"]);
});
t("bản tóm không lọt tên khách / SĐT; nguồn cần đều có trong danh sách route của bộ quét", () => {
    const paths = sourcePaths("2026-12-22", MARKETS);
    for (const k of digestSourceKeys(MARKETS)) assert.ok(paths[k], `thiếu nguồn ${k}`);
    assert.ok(advisorUserPrompt(D).includes('"ngay":"2026-12-22"'));
    assert.ok(advisorUserPrompt(D).endsWith(JSON.stringify(digestForAi(D))), "AI phải nhận bản đã viết sẵn số, không phải bản số trần");
    for (const tab of TASK_TABS) assert.ok(ADVISOR_SYSTEM_PROMPT.includes(tab));
});
t("mỗi nhóm số nói kỳ của nó: ngày cụ thể đúng mốc bộ quét đọc số, tên khoá có kỳ, lời nhắc cấm đổi kỳ", () => {
    // 23/12/2026: AI viết doanh số 7 NGÀY của một mã thành "mỗi ngày" vì khoá `san_pham` không ghi kỳ.
    const paths = sourcePaths("2026-12-22", MARKETS);
    assert.deepStrictEqual(D.ky, {
        bay_ngay: { tu: "2026-12-15", den: "2026-12-21" }, bay_ngay_truoc: { tu: "2026-12-08", den: "2026-12-14" }, thang: { tu: "2026-12-01", den: "2026-12-22" },
    });
    assert.strictEqual(paths.sheet7, `sheet-report?from=${D.ky.bay_ngay.tu}&to=${D.ky.bay_ngay.den}`);
    assert.strictEqual(paths.sheetPrev7, `sheet-report?from=${D.ky.bay_ngay_truoc.tu}&to=${D.ky.bay_ngay_truoc.den}`);
    assert.strictEqual(paths.sheetMonth, `sheet-report?from=${D.ky.thang.tu}&to=${D.ky.thang.den}`);
    assert.strictEqual(paths.delivery7_TW, `product-delivery?from=${D.ky.bay_ngay.tu}&to=${D.ky.bay_ngay.den}&market=TW`);
    const newYear = buildDigest(SRC, [], "2027-01-03", MARKETS).ky;         // kỳ vắt qua năm
    assert.deepStrictEqual(newYear, {
        bay_ngay: { tu: "2026-12-27", den: "2027-01-02" }, bay_ngay_truoc: { tu: "2026-12-20", den: "2026-12-26" }, thang: { tu: "2027-01-01", den: "2027-01-03" },
    });
    const json = JSON.stringify(D);
    assert.ok(!/"(san_pham|nguoi_chay)":/.test(json), "còn khoá chứa số 7 ngày mà tên không nói kỳ");
    const user = advisorUserPrompt(D);
    assert.ok(user.includes("TỔNG từ 15/12 tới 21/12") && user.includes("tổng từ 08/12 tới 14/12") && user.includes("cộng dồn từ 01/12 tới hôm nay"), user.slice(0, 300));
    for (const k of ["san_pham_7_ngay", "nguoi_chay_7_ngay", "bay_ngay_truoc", "thay_doi_doanh_so", "KHÔNG phải số mỗi ngày", "KHÔNG đổi số sang kỳ khác"])
        assert.ok(ADVISOR_SYSTEM_PROMPT.includes(k), `lời nhắc thiếu "${k}"`);
});
t("AI nhận tiền và tỷ lệ đã viết sẵn bằng chữ: không còn số đồng trần để tự đổi đơn vị", () => {
    // 23/12/2026: đưa 1744399000 thì 2 trong 3 lượt AI viết "1,744 triệu" (đọc theo kiểu Việt là 1,7 triệu đồng).
    assert.deepStrictEqual([1_744_399_000, 1_200_000_000, 999_960_000, 469_663_790, 367_400_000, 100_000_000, 3_540_000, 49_000, 0, -81_600_000].map(moneyText),
        ["1,74 tỷ", "1,2 tỷ", "1 tỷ", "469,7 triệu", "367,4 triệu", "100 triệu", "3,5 triệu", "49.000 đồng", "0", "-81,6 triệu"]);
    assert.deepStrictEqual([0.399, 0.14, 0.593, 1].map(percentText), ["39,9%", "14%", "59,3%", "100%"]);
    assert.deepStrictEqual([-0.288, 1.697, 0, -0.74].map(changeText), ["giảm 28,8%", "tăng 169,7%", "không đổi", "giảm 74%"]);
    const v = digestForAi(D);
    assert.deepStrictEqual(v.ca_team, { bay_ngay: { ads: "100 triệu", don: 200, doanh_so: "400 triệu" }, bay_ngay_truoc: { ads: "90 triệu", don: 250, doanh_so: "500 triệu" }, thay_doi_doanh_so: "giảm 20%" });
    assert.deepStrictEqual(v.thang, { ngay_thu: 22, so_ngay: 31, doanh_so: "1,4 tỷ", don: 700, ads: "300 triệu", kpi_doanh_so: "2 tỷ", loi_nhuan_du_kien: "80 triệu" });
    const tw = v.nuoc[0], ae = v.nuoc[1];
    assert.deepStrictEqual([tw.thay_doi_doanh_so, tw.ty_le_giao, tw.ads_tren_doanh_thu_giao, tw.san_pham_7_ngay[0].doanh_so, tw.san_pham_7_ngay[0].ads_tren_doanh_so],
        ["giảm 16,7%", "80%", "15%", "120 triệu", "8,3%"]);
    assert.deepStrictEqual([ae.thay_doi_doanh_so, ae.thang.loi_nhuan_du_kien, ae.thang.loi_nhuan_toi_thieu], [null, "-40 triệu", "-90 triệu"]);
    assert.deepStrictEqual([v.canh_bao[0].tien, v.canh_bao[3].tien, v.nguoi_chay_7_ngay[0].doanh_so], ["367 triệu", null, "300 triệu"]);
    // luật chốt: trong bản đưa AI chỉ còn SỐ ĐẾM (số nguyên nhỏ: đơn, ngày, số cảnh báo) — mọi ô tiền, tỷ lệ đều đã thành chữ
    (function walk(x, path) {
        if (typeof x === "number") assert.ok(Number.isInteger(x) && Math.abs(x) < 100_000, `còn số trần ở ${path}: ${x}`);
        else if (x && typeof x === "object") for (const [k, y] of Object.entries(x)) walk(y, `${path}.${k}`);
    })(v, "bản tóm");
    assert.deepStrictEqual(D.ca_team.bay_ngay.doanh_so, 400e6, "bản lưu sổ vẫn phải là số");
    assert.ok(ADVISOR_SYSTEM_PROMPT.includes("CHÉP ĐÚNG như đã ghi") && ADVISOR_SYSTEM_PROMPT.includes("KHÔNG tự làm phép tính"));
});
t("đọc JSON của AI: bọc ```json, kèm chữ thừa, hỏng hẳn", () => {
    assert.deepStrictEqual(parseJsonLoose('```json\n{"a":1}\n```'), { a: 1 });
    assert.deepStrictEqual(parseJsonLoose('Đây là bản tham mưu: {"a":{"b":2}} hết.'), { a: { b: 2 } });
    assert.strictEqual(parseJsonLoose("không phải json"), null);
});
t("làm sạch bản AI: đánh số việc, bỏ tab / nước lạ, bỏ việc rỗng, cắt số lượng", () => {
    const b = normalizeBrief({
        nhan_dinh: "  Tình hình   ổn. ", diem_sang: ["a", "", 5], diem_yeu: "không phải mảng",
        dinh_huong: [{ tieu_de: "Siết UAE", vi_sao: "ads 93%", cach_lam: "tắt camp" }, { vi_sao: "thiếu tiêu đề" }],
        ke_hoach: [{ ky: "7 ngày tới", muc_tieu: "Kéo ads UAE xuống 50%", buoc: ["b1", "b2"], thuoc_do: "ads ÷ doanh thu giao" }, {}],
        viec_hom_nay: [
            { viec: "Đòi sao kê UAE", vi_sao: "367 triệu", ai_lam: "Kế toán", nuoc: "ae", man: "cod-recon" },
            { viec: "", vi_sao: "rỗng" },
            { viec: "Việc 2", nuoc: "XX", man: "/admin" },
            ...Array.from({ length: 12 }, (_, i) => ({ viec: `thêm ${i}` })),
        ],
    }, ["TW", "AE"]);
    assert.strictEqual(b.nhan_dinh, "Tình hình ổn.");
    assert.deepStrictEqual(b.diem_sang, ["a"]);
    assert.deepStrictEqual(b.diem_yeu, []);
    assert.strictEqual(b.dinh_huong.length, 1);
    assert.strictEqual(b.ke_hoach.length, 1);
    assert.strictEqual(b.viec_hom_nay.length, 10);
    assert.deepStrictEqual(b.viec_hom_nay[0], { id: "v1", viec: "Đòi sao kê UAE", vi_sao: "367 triệu", ai_lam: "Kế toán", nuoc: "AE", man: "cod-recon" });
    assert.deepStrictEqual(b.viec_hom_nay[1], { id: "v2", viec: "Việc 2", vi_sao: "", ai_lam: "Giám đốc", nuoc: null, man: null });
});
t("mã nước AI lỡ viết trong câu chữ đổi thành tên nước; ô nước của việc giữ mã", () => {
    const M = [{ code: "AE", display: "UAE" }, { code: "AEL", display: "UAE LDP" }, { code: "VN", display: "Việt Nam" }, { code: "SA", display: "Saudi" }, { code: "JP", display: "Nhật Bản" }];
    const b = spellOutMarkets({
        nhan_dinh: "AEL tăng 170%, AE/AEL sắp hết hàng; camp VN đắt, tiền tính bằng VNĐ; UAE LDP và UAE giữ nguyên; mã (SA) còn 8.",
        diem_sang: ["VN ads 59%"], diem_yeu: ["JP tụt 74%"],
        dinh_huong: [{ tieu_de: "Siết giao hàng AEL", vi_sao: "AEL, AE giao kém", cach_lam: "lọc khách" }],
        ke_hoach: [{ ky: "7 ngày tới", muc_tieu: "cứu kiện AEL/Nhật/SA", buoc: ["gọi khách SA"], thuoc_do: "ads/DTG VN" }],
        viec_hom_nay: [{ id: "v1", viec: "Gọi khách AEL", vi_sao: "VN", ai_lam: "Sale", nuoc: "AEL", man: "order-ledger" }],
    }, M);
    assert.strictEqual(b.nhan_dinh, "UAE LDP tăng 170%, UAE/UAE LDP sắp hết hàng; camp Việt Nam đắt, tiền tính bằng VNĐ; UAE LDP và UAE giữ nguyên; mã (Saudi) còn 8.");
    assert.deepStrictEqual([b.diem_sang[0], b.diem_yeu[0]], ["Việt Nam ads 59%", "Nhật Bản tụt 74%"]);
    assert.deepStrictEqual(b.dinh_huong[0], { tieu_de: "Siết giao hàng UAE LDP", vi_sao: "UAE LDP, UAE giao kém", cach_lam: "lọc khách" });
    assert.deepStrictEqual(b.ke_hoach[0], { ky: "7 ngày tới", muc_tieu: "cứu kiện UAE LDP/Nhật/Saudi", buoc: ["gọi khách Saudi"], thuoc_do: "ads/DTG Việt Nam" });
    assert.deepStrictEqual(b.viec_hom_nay[0], { id: "v1", viec: "Gọi khách UAE LDP", vi_sao: "Việt Nam", ai_lam: "Sale", nuoc: "AEL", man: "order-ledger" });
    const same = ruleBrief(D);
    assert.deepStrictEqual(spellOutMarkets(same, []), same, "không có danh sách nước thì giữ nguyên");
});
t("bản AI không dùng được → null (để rơi về bản dự phòng)", () => {
    assert.strictEqual(normalizeBrief(null, []), null);
    assert.strictEqual(normalizeBrief({ viec_hom_nay: [{ viec: "x" }] }, []), null);
    assert.strictEqual(normalizeBrief({ nhan_dinh: "có nhận định, không có gì khác" }, []), null);
});
t("bản dự phòng: nhận định có số, việc = cảnh báo nặng nhất, nước tốt / xấu theo tỉ lệ ads", () => {
    const b = ruleBrief(D);
    assert.ok(b.nhan_dinh.includes("200 đơn") && b.nhan_dinh.includes("giảm 20%") && b.nhan_dinh.includes("70%") && b.nhan_dinh.includes("2 cảnh báo nguy cấp"));
    assert.ok(b.diem_sang[0].startsWith("Đài Loan") && b.diem_yeu[0].startsWith("UAE"));
    assert.ok(b.diem_yeu.some((x) => x.includes("dự kiến lỗ 40 triệu")));
    assert.deepStrictEqual(b.viec_hom_nay[0], { id: "v1", viec: "Đòi sao kê", vi_sao: "UAE: 367 triệu chưa có sao kê", ai_lam: "Giám đốc", nuoc: "AE", man: "cod-recon" });
    assert.strictEqual(b.viec_hom_nay[1].man, "risk-alerts");   // tab lạ → về màn Cảnh báo
    assert.ok(normalizeBrief(b, ["TW", "AE"]), "bản dự phòng cũng phải đúng khuôn");
});

// ── SOÁT SỐ bản AI viết (23/12/2026) — số liệu phỏng theo bản thật ngày 23/12, câu thử là câu AI đã viết thật ──
const V = buildDigest({
    ...SRC,
    sheet7: ok({
        team: { ads: 48_100_000, don: 497, doanh_so: 469_663_790 },
        markets: [{ code: "TW", ads: 4_100_000, don: 97, doanh_so: 76_600_000 }, { code: "AE", ads: 24_700_000, don: 234, doanh_so: 226_600_000 }],
        marketers: [{ display: "Chinh", ads: 8_008_824, don: 142, doanh_so: 18_900_000 }],
    }),
    sheetPrev7: ok({ team: { ads: 60e6, don: 600, doanh_so: 659_500_000 }, markets: [{ code: "TW", ads: 29_000_000, don: 300, doanh_so: 294_800_000 }, { code: "AE", ads: 10e6, don: 96, doanh_so: 84_000_000 }] }),
    sheetMonth: ok({ team: { ads: 187_118_516, don: 1831, doanh_so: 1_744_404_067 } }),
    pnl7: ok({ delivery_rates: { TW: { r: 0.637 }, AE: { r: 0.399 } } }),
    income: ok({ nuoc: [{ code: "TW", don: 400, doanh_so: 800e6, ads: 100e6, loi_nhuan: { du_kien: 230_300_000, toi_thieu: 60e6 } }, { code: "AE", don: 300, doanh_so: 600e6, ads: 200e6, loi_nhuan: { du_kien: 382_600_000, toi_thieu: 90e6 } }] }),
    targets: ok({ monthly_revenue_vnd: { "2026-12": 1_200_000_000 } }),
    delivery7_TW: ok({ rows: [{ ten: "HEALTH PRODUCT - 01 · Thuốc mất ngủ", ads: 2_200_000, don: 57, doanh_so: 33_412_000 }, { ten: "099 - SET 31", ads: 1_500_000, don: 33, doanh_so: 20_300_000 }] }),
    delivery7_AE: ok({ rows: [] }),
}, [
    { severity: "critical", market: "AE", title: "UAE: 367,4 triệu tiền đã giao chưa có sao kê nào để đối chiếu", detail: "427 đơn khách đã nhận, đơn lâu nhất 91 ngày.", action: "Xin sao kê", money_vnd: 367_409_000, tab: "cod-recon" },
    { severity: "critical", market: null, title: "2 mã hàng đang bán sẽ hết trong 14 ngày", detail: "Health Product - 01 (TW): còn 18, bán 8,1/ngày → 2 ngày · Jewelry - 05 (AE): còn 55, bán 2,3/ngày → 24 ngày", action: "Đặt hàng", money_vnd: null, tab: "products" },
    { severity: "warning", market: null, title: "Chinh: ads ÷ doanh số 42%, gấp 4,2 lần cả team", detail: "7 ngày: ads 8 triệu · 142 đơn · doanh số 18,9 triệu. Cả team: 10%.", action: "Rà camp", money_vnd: 8_008_824, tab: "marketing" },
], "2026-12-23", MARKETS);
const briefOf = (over) => ({ nhan_dinh: "", diem_sang: [], diem_yeu: [], dinh_huong: [], ke_hoach: [], viec_hom_nay: [], ...over });
const flagsOf = (text, digest = V) => checkBrief(briefOf({ nhan_dinh: text }), digest).flags.map((f) => `${f.kind}:${f.text}`);

t("soát số: số chép đúng / làm tròn đúng thì không đánh dấu; số đếm nhỏ, ngày, giờ không soát", () => {
    const c = checkBrief(briefOf({ nhan_dinh: "Tháng cộng dồn đạt 1,74 tỷ so KPI 1,2 tỷ, lãi dự kiến 612,9 triệu; 7 ngày doanh số giảm 28,8% từ 659,5 triệu còn 469,7 triệu, 497 đơn. UAE tỷ lệ giao 39,9%, 367,4 triệu chưa có sao kê, đơn lâu nhất 91 ngày." }), V);
    assert.deepStrictEqual(c, { total: 10, matched: 10, flags: [] });          // "7 ngày" không tính
    assert.deepStrictEqual(flagsOf("Doanh số khoảng 470 triệu, giảm 29%, tháng đạt 1,7 tỷ (1.744 triệu, tức 1,744 tỷ), lãi lỗ -382,6 triệu."), []);
    assert.deepStrictEqual(checkBrief(briefOf({ nhan_dinh: "Ngày 23/12 lúc 07:50, kỳ 16/12 – 22/12/2026: làm trong 3 ngày, 5 mã, SET 31, việc v8, 0 đơn." }), V), { total: 1, matched: 1, flags: [] });
    // AI chép ĐÚNG chữ đã đưa cho nó thì không bao giờ bị đánh dấu
    const given = [];
    (function walk(x) { if (typeof x === "string" && /\d/.test(x) && !/^\d{4}-/.test(x)) given.push(x); else if (x && typeof x === "object") Object.values(x).forEach(walk); })(digestForAi(V));
    assert.ok(given.length > 40);
    assert.deepStrictEqual(flagsOf(given.join("; ")), []);
});
t("soát số: số AI tự đề / tự tính / viết sai đơn vị bị đánh dấu — kể cả khi tròn gần một số thật", () => {
    assert.deepStrictEqual(flagsOf("Mục tiêu doanh số tháng 2 tỷ, tỷ lệ giao UAE lên 60%, gọi cứu ít nhất 150 kiện trị giá 150 triệu, lãi 673,5 triệu."),
        ["khong_co:2 tỷ", "khong_co:60%", "khong_co:150", "khong_co:150 triệu", "khong_co:673,5 triệu"]);
    // lỗi thật 23/12/2026: 1,74 tỷ viết thành "1,744 triệu", KPI 1,2 tỷ thành "1,200 triệu" (có ô 1,2 triệu cũng không được khớp)
    assert.deepStrictEqual(flagsOf("Tháng này doanh số đạt 1,744 triệu, vượt KPI 1,200 triệu."), ["khong_co:1,744 triệu", "khong_co:1,200 triệu"]);
    assert.deepStrictEqual(flagsOf("Đạt 145% KPI, ads giảm 85,8%, hiện tổng 398,3 triệu, hẹn giao lại trong 48 giờ."), ["khong_co:145%", "khong_co:85,8%", "khong_co:398,3 triệu", "khong_co:48"]);
    assert.deepStrictEqual(flagsOf("469,7 đơn"), ["khong_co:469,7"], "tiền không khớp vào số đếm");
});
t("soát số: chép đúng một con số rồi gắn kỳ khác → sai kỳ; mức mỗi ngày cảnh báo đã ghi sẵn thì được", () => {
    // hai câu AI viết thật ngày 23/12/2026
    const a = checkBrief(briefOf({ nhan_dinh: "Hết hàng trong 1-2 ngày sẽ mất doanh số ít nhất 33,4 triệu/ngày từ Health Product - 01." }), V).flags;
    assert.deepStrictEqual(a.map((f) => [f.kind, f.text]), [["sai_ky", "33,4 triệu/ngày"]]);
    assert.strictEqual(a[0].note, "Trong số liệu gốc, 33,4 triệu là doanh số 7 ngày của HEALTH PRODUCT - 01 · Thuốc mất ngủ (Đài Loan) — TỔNG 7 ngày (16/12 – 22/12), không phải số mỗi ngày.");
    const b = checkBrief(briefOf({ nhan_dinh: "Duy trì lợi nhuận toàn công ty ≥ 612,9 triệu/tháng." }), V).flags;
    assert.strictEqual(b[0].note, "Trong số liệu gốc, 612,9 triệu là lãi dự kiến cộng dồn tháng của cả team — số cộng dồn từ đầu tháng tới hôm nay, tháng chưa hết, không phải số mỗi tháng.");
    assert.deepStrictEqual(flagsOf("Lãi ≥613 triệu/tháng; Chinh chốt 142 đơn/ngày; mỗi ngày mất 33,4 triệu doanh số; doanh số 469,7 triệu mỗi ngày."),
        ["sai_ky:613 triệu/tháng", "sai_ky:142 đơn/ngày", "sai_ky:33,4 triệu", "sai_ky:469,7 triệu mỗi ngày"]);
    // đúng kỳ / đã ghi sẵn / không phải nói số mỗi kỳ → không đánh dấu
    assert.deepStrictEqual(flagsOf("Doanh số 33,4 triệu/7 ngày; cả team 469,7 triệu/tuần; KPI 1,2 tỷ/tháng; Health Product - 01 còn 18 bán 8,1/ngày, Jewelry - 05 còn 55 bán 2,3/ngày."), []);
    assert.deepStrictEqual(flagsOf("Mỗi ngày xem lại 367,4 triệu chưa có sao kê; đơn hàng tháng này đạt 1,74 tỷ; theo dõi tồn kho mỗi ngày, hiện còn 18."), []);
    // số tròn kèm "/ngày" trùng gần một ô (2,2 triệu) là AI tự đề → vàng, không đỏ
    assert.deepStrictEqual(flagsOf("Tăng ngân sách thêm 2 triệu/ngày."), ["khong_co:2 triệu/ngày"]);
});
t("soát số: số bỏ lửng đơn vị mượn đơn vị số bên cạnh; vị trí đánh dấu đúng từng ô chữ", () => {
    assert.deepStrictEqual(flagsOf("Đài Loan tụt 74% (294,8 → 76,6 triệu), ads từ 29 còn 4,1 triệu; UAE từ 84 triệu lên 226,6."), []);
    assert.deepStrictEqual(flagsOf("Tụt từ 500 → 76,6 triệu."), ["khong_co:500"]);
    const b = briefOf({
        nhan_dinh: "Ổn.",
        viec_hom_nay: [{ id: "v1", viec: "Đòi sao kê UAE", vi_sao: "367,4 triệu chưa có sao kê, thêm 99 triệu nữa", ai_lam: "Kế toán", nuoc: "AE", man: "cod-recon" }],
        dinh_huong: [{ tieu_de: "Siết UAE", vi_sao: "tỷ lệ giao 39,9%", cach_lam: "kéo lên 70%" }],
        ke_hoach: [{ ky: "7 ngày tới", muc_tieu: "Cứu ít nhất 150 kiện", buoc: ["Gọi 427 khách", "Đạt 900 triệu"], thuoc_do: "" }],
    });
    const c = checkBrief(b, V);
    assert.deepStrictEqual([c.total, c.matched], [7, 3]);
    assert.deepStrictEqual(c.flags.map((f) => [f.path, f.where, f.text]), [
        ["viec_hom_nay.0.vi_sao", "Việc hôm nay 1", "99 triệu"], ["dinh_huong.0.cach_lam", "Định hướng 1 — cách làm", "70%"],
        ["ke_hoach.0.muc_tieu", "Kế hoạch 7 ngày tới — mục tiêu", "150"], ["ke_hoach.0.buoc.1", "Kế hoạch 7 ngày tới — bước 2", "900 triệu"],
    ]);
    const at = { "viec_hom_nay.0.vi_sao": b.viec_hom_nay[0].vi_sao, "dinh_huong.0.cach_lam": b.dinh_huong[0].cach_lam, "ke_hoach.0.muc_tieu": b.ke_hoach[0].muc_tieu, "ke_hoach.0.buoc.1": b.ke_hoach[0].buoc[1] };
    for (const f of c.flags) assert.strictEqual(at[f.path].slice(f.start, f.end), f.text);
});
t("soát số: bản lập trước 23/12/2026 (khoá san_pham / nguoi_chay, tỷ lệ viết 0,637) vẫn soát được", () => {
    const old = { ...V, ky: undefined, nuoc: V.nuoc.map(({ san_pham_7_ngay, ...m }) => ({ ...m, san_pham: san_pham_7_ngay })), nguoi_chay: V.nguoi_chay_7_ngay, nguoi_chay_7_ngay: undefined };
    const f = checkBrief(briefOf({ nhan_dinh: "Đài Loan tỷ lệ giao 0,637; mất 33,4 triệu/ngày; Chinh 18,9 triệu/ngày; tỷ lệ 0,123." }), old).flags;
    assert.deepStrictEqual(f.map((x) => `${x.kind}:${x.text}`), ["sai_ky:33,4 triệu/ngày", "sai_ky:18,9 triệu/ngày", "khong_co:0,123"]);
    assert.ok(f[0].note.includes("TỔNG 7 ngày, không phải số mỗi ngày") && f[1].note.includes("của Chinh"));
    assert.deepStrictEqual(checkBrief(briefOf({ nhan_dinh: "Có 12 việc." }), null).flags.length, 1, "không có bản tóm thì số nào cũng lạ — route không gọi soát khi thiếu bản tóm");
});
console.log(`\n${pass} phép thử Quân sư đều qua.`);
