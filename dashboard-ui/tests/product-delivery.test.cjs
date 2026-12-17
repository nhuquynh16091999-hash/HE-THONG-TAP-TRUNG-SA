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
t("chỉ chia cho đơn đã có kết quả; huỷ và chưa xác nhận không đếm", () => {
    const r = P.buildProductDelivery([
        ...Array(3).fill(order("da_nhan", 100, "097 - SET 30")), order("hoan", 100, "097 - SET 30"),
        order("giao_hut", 100, "097 - SET 30"), order("su_co", 100, "097 - SET 30"),
        order("cho_lay", 100, "097 - SET 30"), order("da_len_don", 100, "097 - SET 30"),
        order("huy", 100, "097 - SET 30"), order("chua_xac_nhan", 100, "097 - SET 30"),
    ], null);
    const x = row(r, "097");
    assert.deepStrictEqual([x.don, x.giao, x.hoan, x.hong, x.dang_di, x.chua_di], [8, 3, 1, 2, 1, 1]);
    assert.strictEqual(x.ti_le_giao, 0.75);
    assert.strictEqual(x.doanh_thu_uoc, 300 + 400 * 0.75);
    assert.strictEqual(x.ads, null);
});
t("chưa đơn nào có kết quả → tỷ lệ giao và % ads là null, không phải 0", () => {
    const x = row(P.buildProductDelivery([order("da_len_don", 100, "097 - SET 30")],
        { theo_ma: new Map([["097", 50]]), tong: 50, noi_duoc: true }), "097");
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
t("camp có mã mà chưa ra đơn vẫn hiện; tổng gồm cả camp không ghi mã", () => {
    const r = P.buildProductDelivery([order("da_nhan", 200, "097 - SET 30")],
        { theo_ma: new Map([["097", 40], ["040", 70]]), tong: 130, noi_duoc: true }, K.productCodeName);
    assert.strictEqual(row(r, "097").ti_le_ads, 0.2);
    assert.deepStrictEqual([row(r, "040").don, row(r, "040").ads, row(r, "040").ten], [0, 70, "040 - VONGVANG1"]);
    assert.strictEqual(r.tong.ads, 130);
});
t("shop không nối được mã (UAE): dòng sản phẩm không có tiền ads, tổng vẫn có", () => {
    const r = P.buildProductDelivery([order("da_nhan", 200, "097 - SET 30")],
        { theo_ma: new Map([["002", 40]]), tong: 40, noi_duoc: false });
    assert.strictEqual(r.rows.length, 1);
    assert.deepStrictEqual([r.rows[0].ads, r.tong.ads], [null, 40]);
});

console.log(`\n${pass} phép thử đạt`);
