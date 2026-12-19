/**
 * Giao hàng theo sản phẩm (Sỹ Anh yêu cầu 17/12/2026 — nhìn để quyết định chạy quảng cáo).
 *
 * Chỗ sai là hại thật: đơn chưa có kết quả lọt vào mẫu số → sản phẩm mới chạy trông như giao kém, tắt nhầm camp;
 * đơn ghép cộng tiền hai lần → % ads đẹp hơn thật; camp đốt tiền không ra đơn mà không hiện.
 */
const assert = require("assert");
const P = require("../.test-build/product-delivery.js");
const K = require("../.test-build/product-key.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };
const order = (stage, vnd, ...skus) => ({
    stage, vnd, products: skus.flatMap((s) => K.resolveProducts("SG", { product_name: s }).map((ref) => ({ ref, qty: 1 }))),
});
const ref = (ma) => ({ sp: ma, ma, ten: K.productCodeName(ma) });
const adsOf = (list, tong) => ({ theo_sp: new Map(list.map(([ma, spend]) => [ma, { ref: ref(ma), spend }])), tong });
const row = (r, sp) => r.rows.find((x) => x.sp === sp);

console.log("── Nhận diện sản phẩm ──");
t("mã 3 số trong tên → mã; đơn ghép ra đủ hai mã, đảo thứ tự vẫn cùng khoá", () => {
    assert.deepStrictEqual(K.resolveProducts("TW", { product_name: "042 - BLACK + 043 - COFFEE" }).map((x) => x.sp), ["042", "043"]);
    assert.deepStrictEqual(K.resolveProducts("TW", { product_name: "043 - COFFEE + 042 - BLACK" }).map((x) => x.sp), ["043", "042"]);
    assert.strictEqual(K.resolveProducts("SG", { product_name: "999 - HANG MOI + 042 - BLACK" })[0].ten, "999 - HANG MOI");
});
t("UAE không đọc số trong tên thành mã; đổi tên mà cùng mã vạch vẫn là một sản phẩm", () => {
    const cu = K.resolveProducts("AE", { product_name: "Oralhoe Dental 002", barcode: "2-1" })[0];
    const moi = K.resolveProducts("AE", { product_name: "Health Product - 01", barcode: "2-1" })[0];
    assert.strictEqual(cu.ma, null);
    assert.strictEqual(cu.sp, moi.sp);
});
t("shop không có mã: gom theo tên, bỏ biến thể; trống tên thì nói là chưa ghi", () => {
    const a = K.resolveProducts("SA", { product_name: "Prayer Ring", variation_name: "Gold" })[0];
    const b = K.resolveProducts("SA", { product_name: "Prayer Ring", variation_name: "Silver" })[0];
    assert.strictEqual(a.sp, b.sp);
    assert.strictEqual(K.resolveProducts("SG", { product_name: null })[0].ten, K.NO_PRODUCT);
});

console.log("── Tỷ lệ giao ──");
t("tỷ lệ giao chia cho giao + hoàn + giao hỏng; huỷ và chưa xác nhận không đếm", () => {
    const r = P.buildProductDelivery([
        ...Array(3).fill(order("da_nhan", 100, "097 - SET 30")), order("hoan", 100, "097 - SET 30"),
        order("giao_hut", 100, "097 - SET 30"), order("su_co", 100, "097 - SET 30"),
        order("cho_lay", 100, "097 - SET 30"), order("da_len_don", 100, "097 - SET 30"),
        order("huy", 100, "097 - SET 30"), order("chua_xac_nhan", 100, "097 - SET 30"),
    ], null);
    const x = row(r, "097");
    assert.deepStrictEqual([x.don, x.giao, x.hoan, x.hong, x.dang_di, x.chua_di], [8, 3, 1, 2, 1, 1]);
    assert.deepStrictEqual([x.ti_le_giao, x.co_ket_qua], [0.5, 6]);   // 3 ÷ (3 giao + 1 hoàn + 2 hỏng)
    assert.strictEqual(x.doanh_thu_uoc, 300 + 200 * 0.5);
    assert.strictEqual(x.ads, null);
});
t("chưa đơn nào có kết quả → tỷ lệ giao và % ads là null, không phải 0", () => {
    const x = row(P.buildProductDelivery([order("da_len_don", 100, "097 - SET 30")],
        adsOf([["097", 50]], 50)), "097");
    assert.deepStrictEqual([x.ti_le_giao, x.ti_le_ads, x.ads_moi_don], [null, null, 50]);
});
t("đơn ghép: đếm ở cả hai sản phẩm, tiền chia đôi, dòng tổng đếm một lần", () => {
    const r = P.buildProductDelivery([order("da_nhan", 100, "042 - BLACK + 043 - COFFEE")], null);
    assert.deepStrictEqual([row(r, "042").don, row(r, "043").don, r.tong.don], [1, 1, 1]);
    assert.deepStrictEqual([row(r, "042").doanh_so, r.tong.doanh_so], [50, 100]);
});
t("một sản phẩm hai dòng trong một đơn là MỘT đơn", () => {
    assert.strictEqual(row(P.buildProductDelivery([order("da_nhan", 100, "042 - BLACK", "042 - DO")], null), "042").don, 1);
});

console.log("── Tiền ads ──");
t("sản phẩm có ads mà kỳ này chưa ra đơn vẫn hiện; tổng gồm cả camp chưa nối", () => {
    const r = P.buildProductDelivery([order("da_nhan", 200, "097 - SET 30")], adsOf([["097", 40], ["040", 70]], 130));
    assert.deepStrictEqual([row(r, "097").ti_le_ads, row(r, "097").ti_le_ads_doanh_so], [0.2, 0.2]);
    assert.deepStrictEqual([row(r, "040").don, row(r, "040").ads, row(r, "040").ten], [0, 70, "040 - VONGVANG1"]);
    assert.strictEqual(r.tong.ads, 130);
});
const codeOf = (cn) => { const m = cn.split("/").map((x) => x.trim().match(/^(\d{3})(?!\d)/)).find(Boolean); return m ? ref(m[1]) : null; };
const spendOf = (l) => Object.fromEntries([...l.theo_sp].map(([k, v]) => [k, v.spend]));
t("camp không ghi mã: chia theo đơn camp mang về; camp có mã thì mã thắng; không đơn nào → chưa nối", () => {
    const l = P.linkAds([
        { id: "1", ten: "JAPAN LDP/THƯƠNG/PHI/THÁNH GIÁ 2/Lunessa/13-12", spend: 100 },
        { id: "2", ten: "JAPAN LDP/THƯƠNG/PHI/040 - VONG/Lunessa/13-12", spend: 30 },
        { id: "3", ten: "JAPAN LDP/THƯƠNG/PHI/VÒNG MỚI/Lunessa/16-12", spend: 7 },
    ], new Map([["1", [{ ref: ref("097"), n: 3 }, { ref: ref("052"), n: 1 }]], ["2", [{ ref: ref("097"), n: 5 }]]]), [ref("097")], codeOf);
    assert.deepStrictEqual(spendOf(l), { "097": 75, "052": 25, "040": 30 });
    assert.deepStrictEqual([l.tong, l.chua_noi.map((c) => c.id)], [137, ["3"]]);
});
t("shop không có mã: nối bằng tên sản phẩm trong tên camp, tên dài nhất thắng, không khớp nửa chữ", () => {
    const p = (ten) => K.resolveProducts("SA", { product_name: ten })[0];
    const known = [p("Jewelry - 05"), p("Hạt giống Bí"), p("HẠT GIỐNG BÍ SIÊU NỤ")];
    const l = P.linkAds([
        { id: "1", ten: "UAE/LOC/Jewelry - 05/Saudi Gold by Amara/27-11", spend: 10 },
        { id: "2", ten: "VN LDP/ CHINH/VN/HẠT GIỐNG BÍ  SIÊU NỤ F1/ Nhà Nông /11-12", spend: 20 },
        { id: "3", ten: "UAE/LOC/Jewelry - 051/X", spend: 5 },
    ], new Map(), known, () => null);
    assert.deepStrictEqual(spendOf(l), { [known[0].sp]: 10, [known[2].sp]: 20 });
    assert.strictEqual(l.chua_noi.length, 1);
});

t("Saudi: camp ghi Jewelry - 02 mà đơn mang về là Jewelry - 03 → tin đơn", () => {
    const p = (ten) => K.resolveProducts("SA", { product_name: ten })[0];
    const l = P.linkAds([{ id: "1", ten: "LADI/SAUDI/LOC/Jewelry - 02/Malabar/9-12", spend: 10 }],
        P.campaignProducts([{ campaign_id: "1", refs: [p("Jewelry - 03"), p("Jewelry - 03")] }]), [p("Jewelry - 02")], () => null);
    assert.deepStrictEqual(spendOf(l), { [p("Jewelry - 03").sp]: 10 });
});
t("nước bảng đối tác: kiện nối đơn POS theo số điện thoại, đơn gần ngày nhất thắng, quá hạn thì thôi", () => {
    const find = P.parcelMatcher([
        { phone: "09012345678", day: "2026-12-10", id: "a" }, { phone: "+81 90-1234-5678", day: "2026-12-13", id: "b" }, { phone: "", day: "2026-12-11", id: "c" },
    ], { digits: 8, maxGapDays: 7 });
    assert.deepStrictEqual(["2026-12-11", "2026-12-14", "2026-11-01"].map((day) => find({ phone: "8190 1234 5678", day })?.id), ["a", "b", undefined]);
    assert.strictEqual(find({ phone: "", day: "2026-12-11" }), null);
});

console.log("── Sản phẩm trên camp (chạy A ship B) ──");
const C = require("../.test-build/camp-product.js");
const spCamp = (shop, cn) => C.campProduct(shop, cn)?.sp;
t("đọc đúng ô sản phẩm dù có hay không có ô tệp khách", () => {
    assert.strictEqual(C.campProductText("UAE LDP/THÁI/PHI/SET 9/Noura Gold UAE/02-12"), "SET 9");
    assert.strictEqual(C.campProductText("UAE/LOC/Jewelry - 05/Saudi Gold by Amara/27-11"), "Jewelry - 05");
    assert.strictEqual(C.campProductText("LADI/SAUDI/LOC/Jewelry - 02/Malabar Shop JWR/9-12"), "Jewelry - 02");
    assert.strictEqual(C.campProductText("VN LDP/ CHINH/VN/DAU COVE LUN/ Hạt Giống Nhà Nông/8-12"), "DAU COVE LUN");
    assert.strictEqual(C.campProductText("{{campaign.name}}"), null);
    assert.strictEqual(C.campProductText(null), null);
});
t("cùng món gõ nhiều kiểu gộp một dòng; món đánh số khác nhau thì KHÔNG gộp", () => {
    const u = (sp) => spCamp("AEL", `UAE LDP/THÁI/PHI/${sp}/Elzaria Jewelry/1-12`);
    assert.strictEqual(u("VÒNG THÁNH GIÁ 03"), u("THÁNH GIÁ 3"));
    assert.strictEqual(u(" TG- 02 VÒNG THÁNH GIÁ 2 to "), u("THÁNH GIÁ 2"));
    assert.strictEqual(u("Vòng Cỏ  4 Lá"), u("CỎ 4 LÁ"));
    assert.strictEqual(new Set(["VÒNG THÁNH GIÁ", "THÁNH GIÁ 1", "THÁNH GIÁ 2", "VÒNG CỔ TIM", "CỎ 4 LÁ"].map(u)).size, 5);
});
t("Saudi: tên món ghi sau ô ngày tách thành dòng riêng; không ghi, hoặc ghi TEST / Bản sao thì ở dòng chung", () => {
    const s = (tail) => C.campProduct("SA", `LADI/SAUDI/LOC/Health Product - 01/Wellora Health Store/${tail}`);
    assert.strictEqual(s("11-12/Thuốc mất ngủ").ten, "HEALTH PRODUCT - 01 · Thuốc mất ngủ");
    assert.strictEqual(s("11-12/Thuốc mất ngủ").sp, s("10-12/ THUỐC  MẤT NGỦ").sp);
    assert.notStrictEqual(s("11-12/Thuốc mất ngủ").sp, s("15-12/Thuốc mọc răng").sp);
    assert.deepStrictEqual(["9-12", "9-12/TEST", "9-12 - Bản sao", "9-12/Bản sao"].map((x) => s(x).ten), Array(4).fill("HEALTH PRODUCT - 01"));
});
t("nước đặt tên theo mã 3 số thì mã thắng; UAE thì không", () => {
    assert.strictEqual(spCamp("TW", "TW/TUÂN/PHI/042/X/4-12"), "042");
    assert.strictEqual(spCamp("AEL", "UAE LDP/THÁI/PHI/080 - SET 24/X/07-12"), "CAMP:80SET24");
});
t("hai đơn cùng camp ship hai món khác nhau: một dòng, hàng ship ghi riêng; đơn không rõ camp đứng cuối", () => {
    const tg = C.campProduct("AEL", "UAE LDP/THÁI/PHI/THÁNH GIÁ 2/X/1-12");
    const ship = (ten) => K.resolveProducts("AEL", { product_name: ten });
    const o = (stage, r, ten, tiktok) => ({ stage, vnd: 100, products: [{ ref: r, qty: 1 }], ship: ship(ten), tiktok });
    const r = P.buildProductDelivery([
        o("da_nhan", tg, "Jewelry - 07", true), o("hoan", tg, "Jewelry - 04"), o("da_nhan", tg, "Jewelry - 07"),
        ...Array(5).fill(o("hoan", P.NO_CAMP, "Jewelry - 07")),
    ], P.adsByCampProduct([{ id: "1", ten: "UAE LDP/THÁI/PHI/VÒNG THÁNH GIÁ 02/Y/2-12", spend: 60 }], (cn) => C.campProduct("AEL", cn)));
    assert.deepStrictEqual(r.rows.map((x) => [x.sp, x.don, x.giao]), [[tg.sp, 3, 2], [P.NO_CAMP.sp, 5, 0]]);
    assert.deepStrictEqual(r.rows[0].ship.map((x) => x.n), [2, 1]);
    assert.deepStrictEqual([r.rows[0].ads, r.rows[0].don_tiktok, r.tong.don], [60, 1, 8]);
});

console.log(`\n${pass} phép thử đạt`);
