/** Quân sư (22/12/2026): bản tóm số + khuôn bản tham mưu là hàm thuần — thử gom số, làm sạch câu trả lời AI, bản dự phòng. */
const assert = require("assert");
const { buildDigest, digestSourceKeys } = require("../.test-build/advisor/digest.js");
const { normalizeBrief, parseJsonLoose, ruleBrief, advisorUserPrompt, ADVISOR_SYSTEM_PROMPT, TASK_TABS } = require("../.test-build/advisor/brief.js");
const { sourcePaths } = require("../.test-build/risk/sources-plan.js");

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
    assert.deepStrictEqual(D.thang, { ngay_thu: 22, so_ngay: 31, doanh_so: 1400e6, don: 700, ads: 300e6, kpi_doanh_so: 2000e6, loi_nhuan_du_kien: 80e6 });
    assert.deepStrictEqual(D.nuoc.map((m) => m.code), ["TW", "AE"]);
});
t("bản tóm: ads ÷ doanh thu giao được = ads ÷ (doanh số × tỷ lệ giao)", () => {
    const tw = D.nuoc[0], ae = D.nuoc[1];
    assert.strictEqual(tw.ads_tren_doanh_thu_giao, 0.15);       // 30 ÷ (250 × 0,8)
    assert.strictEqual(ae.ads_tren_doanh_thu_giao, 0.933);      // 70 ÷ (150 × 0,5)
    assert.strictEqual(ae.thang.loi_nhuan_du_kien, -40e6);
    assert.deepStrictEqual(tw.san_pham.map((p) => p.ten), ["Vòng A"]);
});
t("bản tóm: cảnh báo xếp nguy cấp trước, tiền lớn trước; chi tiết bị cắt; nguồn hỏng được ghi", () => {
    assert.deepStrictEqual(D.canh_bao.map((a) => a.tieu_de), ["UAE: 367 triệu chưa có sao kê", "Nhỏ hơn", "Nhỏ", "Theo dõi"]);
    assert.strictEqual(D.canh_bao[0].chi_tiet.length, 260);
    assert.deepStrictEqual(D.canh_bao_tong, { nguy_cap: 2, can_xu_ly: 1, theo_doi: 1 });
    assert.deepStrictEqual(D.nguon_thieu, ["delivery7_AE", "delivery7_SG"]);
    assert.deepStrictEqual(D.nguoi_chay.map((p) => p.ten), ["An", "Bình"]);
});
t("bản tóm không lọt tên khách / SĐT; nguồn cần đều có trong danh sách route của bộ quét", () => {
    const paths = sourcePaths("2026-12-22", MARKETS);
    for (const k of digestSourceKeys(MARKETS)) assert.ok(paths[k], `thiếu nguồn ${k}`);
    assert.ok(advisorUserPrompt(D).includes('"ngay":"2026-12-22"'));
    for (const tab of TASK_TABS) assert.ok(ADVISOR_SYSTEM_PROMPT.includes(tab));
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
console.log(`\n${pass} phép thử Quân sư đều qua.`);
