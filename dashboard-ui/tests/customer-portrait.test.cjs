/** Chân dung khách (21/12/2026): đoán tên, đọc địa chỉ, giờ theo nước, gom số — lib/talpha/customer-portrait.ts. */
const assert = require("assert");
const { guessName, placeOf, localClock, buildPortrait, buildDemographics, outcomeFromPos } = require("../.test-build/customer-portrait.js");

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log("  ✓", name); };
const g = (m, n) => { const x = guessName(m, n); return `${x.gioi}/${x.nhom}`; };

console.log("── Chân dung khách ──");
t("tên Philippines: nữ / nam, kể cả họ đứng trước", () => {
    assert.strictEqual(g("SG", "Maribeth Ontoria"), "nu/PH");
    assert.strictEqual(g("SG", "Bagaoisan Faith Pattaui"), "nu/PH");
    assert.strictEqual(g("TW", "Jeanielyn Dalida"), "nu/PH");
    assert.strictEqual(g("AE", "Randy Fabria"), "nam/PH");
    // Họ Gregorio trùng tên nam: không được kéo cả tên thành nam.
    assert.notStrictEqual(guessName("SG", "Zhel Gregorio").gioi, "nam");
    assert.strictEqual(guessName("SG", "Tinio Jovita").gioi, "nu");
});
t("Indonesia, Mã Lai, Hoa, Myanmar ở Sing", () => {
    assert.strictEqual(guessName("SG", "Fifi Indrawati").nhom, "ID");
    assert.strictEqual(g("SG", "Kamisah Binti Ahmad"), "nu/MY");
    assert.strictEqual(guessName("SG", "Albert Wong").nhom, "HOA");
    assert.strictEqual(guessName("SG", "Nant Tin Moe Khine").nhom, "MM");
});
t("vùng Vịnh: Nam Á, Ả Rập; tên Latin lạ không ép thành Philippines", () => {
    assert.strictEqual(g("AEL", "Srikanth Madasu"), "nam/NA");
    assert.strictEqual(guessName("SA", "Pradeepa priyadarshani").nhom, "NA");
    assert.strictEqual(g("SA", "Abdulrahman AlSunaid"), "nam/AR");
    assert.strictEqual(guessName("AEL", "Eben Olu").nhom, "AF");
    assert.strictEqual(guessName("AEL", "Kwame Mensah").nhom, "AF");
    assert.strictEqual(guessName("AEL", "Muskaan").nhom, "?");
    assert.strictEqual(guessName("SA", "TEST - vui long xoa").nhom, "?");
});
t("Nhật: tên katakana của chị em Philippines, tên kanji là người Nhật", () => {
    assert.strictEqual(g("JP", "マリテス オクボ"), "nu/PH");
    assert.strictEqual(g("JP", "橋本イメルダ"), "nu/PH");
    assert.strictEqual(guessName("JP", "テヅカ ザリナ").nhom, "PH");
    assert.strictEqual(guessName("JP", "山田太郎").nhom, "JP");
    // Ở Nhật tên katakana không nhận ra coi là Philippines (camp nhắm tệp PHI); nước khác để KATA.
    assert.strictEqual(guessName("JP", "サントス").nhom, "PH");
    assert.strictEqual(guessName("TW", "サントス").nhom, "KATA");
});
t("Việt Nam: tiếng gọi, thị / văn, tên riêng; họ Chu không bị đọc là 'chú'", () => {
    assert.strictEqual(guessName("VN", "chị diệu").gioi, "nu");
    assert.strictEqual(guessName("VN", "chú nhường").gioi, "nam");
    assert.strictEqual(guessName("VN", "Phạm Thị my").gioi, "nu");
    assert.strictEqual(guessName("VN", "Mừng Dương Văn").gioi, "nam");
    assert.strictEqual(guessName("VN", "chu thi lượng").gioi, "nu");
    assert.strictEqual(guessName("VN", "Trúc Ly").gioi, "nu");
    assert.strictEqual(guessName("VN", "abc def").gioi, "?");
    assert.strictEqual(guessName("TW", "Nguyen Thi Hoa").nhom, "VN");
});
t("Đài: chữ Hán là người Đài; nơi nhận theo cửa hàng tiện lợi", () => {
    assert.strictEqual(guessName("TW", "陳美麗").nhom, "HOA");
    assert.strictEqual(guessName("TW", "Lin Ya En").nhom, "HOA");
    assert.strictEqual(guessName("TW", "Anna Mae Chen").nhom, "PH");   // chị em Phi lấy chồng Đài
    assert.strictEqual(placeOf("TW", { address: "7-ELEVEN store on receipt photo" }).noi_nhan, "Lấy ở 7-Eleven");
    assert.strictEqual(placeOf("TW", { address: "", ship_method: "全家" }).noi_nhan, "Lấy ở FamilyMart");
    assert.strictEqual(placeOf("TW", { address: "桃園市中壢區" }).chi_tiet, "Đào Viên");
});
t("Sing: mã bưu chính → quận, vùng; HDB khi số block khớp mã bưu chính", () => {
    const p = placeOf("SG", { address: "Blk 123 Tampines St 11 #05-321 Singapore 521123" });
    assert.strictEqual(p.khu_vuc, "Phía Đông");
    assert.strictEqual(p.chi_tiet, "Tampines / Pasir Ris");
    assert.strictEqual(p.noi_nhan, "Nhà HDB (nhà ở xã hội)");
    assert.strictEqual(placeOf("SG", { address: "8 Holland Hill, The Trellis condo #12-03, 276732" }).noi_nhan, "Chung cư tư nhân (condo)");
    assert.strictEqual(placeOf("SG", { address: "21 Jalan Kembangan 419234" }).noi_nhan, "Nhà đất / biệt thự");
});
t("Nhật, UAE, Saudi, Việt Nam: tỉnh / tiểu vương quốc / thành phố / miền", () => {
    const jp = placeOf("JP", { address: "〒573-0013 大阪府枚方市星丘1-24-18 Hoshigaoka Mansion 307" });
    assert.deepStrictEqual([jp.khu_vuc, jp.chi_tiet, jp.noi_nhan], ["Kansai", "大阪府", "Chung cư / căn hộ"]);
    assert.strictEqual(placeOf("JP", { address: "486-0913, Aichi (愛知県), Kasugai shi" }).khu_vuc, "Chubu");
    const ae = placeOf("AE", { address: "Villa 28, Al Ain, Abu Dhabi, United Arab Emirates" });
    assert.deepStrictEqual([ae.khu_vuc, ae.noi_nhan], ["Al Ain", "Villa / nhà riêng"]);
    assert.strictEqual(placeOf("AEL", { address: "Al Mariah Catering Camp, Ghayathi Road" }).noi_nhan, "Khu trại / nhà tập thể công nhân");
    assert.strictEqual(placeOf("AEL", { address: "Picnic Restaurant, Al Fai Building, Al Satwa, Dubai" }).noi_nhan, "Chỗ làm (công ty, bệnh viện, cửa hàng…)");
    assert.strictEqual(placeOf("SA", { address: "Iskan Dammam Housing, Building 29" }).khu_vuc, "Dammam");
    assert.strictEqual(placeOf("VN", { province: "Trà Vinh" }).khu_vuc, "Miền Nam");
    assert.strictEqual(placeOf("VN", { province: "Thái Nguyên" }).khu_vuc, "Miền Bắc");
});
t("giờ POS (UTC) đổi ra giờ nước khách", () => {
    assert.deepStrictEqual(localClock("2026-12-14T15:30:00.000000", "SG"), { hour: 23, wd: "T2" });
    assert.deepStrictEqual(localClock("2026-12-14T15:30:00", "AE"), { hour: 19, wd: "T2" });
    assert.deepStrictEqual(localClock("2026-12-14 15:30:00", "JP"), { hour: 0, wd: "T3" });
    assert.strictEqual(localClock(null, "SG"), null);
});
t("gom số: tỷ lệ giao không tính đơn đang đi; khách quay lại theo mọi đơn", () => {
    const o = (khach, name, day, outcome, kenh = "inbox", sp = "A") => ({
        khach, name, day, inserted_at: `${day}T14:00:00`, kenh, products: [{ sp, ten: sp }], cod_local: 69, vnd: 1380000, outcome,
        address: "Blk 123 Tampines St 11 521123",
    });
    const all = [
        o("1", "Maria Santos", "2026-11-01", "giao"),
        o("1", "Maria Santos", "2026-11-15", "giao", "ldp", "B"),
        o("2", "Peter Chong", "2026-12-02", "hoan"),
        o("3", "Lorna Reyes", "2026-12-03", "dang_di", "ldp"),
    ];
    const p = buildPortrait("SG", all.slice(1), all);
    assert.strictEqual(p.tong.don, 3);
    assert.strictEqual(p.tong.co_ket_qua, 2);
    assert.strictEqual(p.tong.ti_le_giao, 0.5);
    assert.strictEqual(p.tong.don_ldp, 2);
    assert.strictEqual(p.mua_lai.khach_lap, 1);
    assert.strictEqual(p.mua_lai.cach_ngay_trung_vi, 14);
    // Đặt lại trong 2 ngày là đơn trùng, không phải khách quay lại.
    const dup = buildPortrait("SG", [o("9", "Joy Cruz", "2026-12-01", "giao"), o("9", "Joy Cruz", "2026-12-02", "chua_di")]);
    assert.deepStrictEqual([dup.mua_lai.khach_lap, dup.mua_lai.don_trung], [0, 1]);
    assert.strictEqual(p.mua_lai.mon_khac, 1);
    assert.strictEqual(p.nhom[0].key, "PH");
    assert.strictEqual(p.gio_ldp.find((b) => b.key === "21-24").nhom_chinh, 2);   // 14:00 UTC = 22h Sing
    // Giờ, thứ chung đếm MỌI đơn POS (inbox + landing page), không riêng landing page.
    const night = p.gio.find((b) => b.key === "21-24");
    assert.deepStrictEqual([night.inbox, night.ldp], [1, 2]);
    assert.strictEqual(p.thu.reduce((s, r) => s + r.inbox + r.ldp, 0), p.tong.don);
    assert.deepStrictEqual(p.thu.filter((r) => r.inbox).map((r) => r.key), ["T4"]);   // 02/12/2026 là thứ Tư
    assert.strictEqual(outcomeFromPos("DON_HOAN"), "hoan");
});
t("Meta: chia tuổi theo lượt mua khi camp landing page nhiều hơn tin nhắn", () => {
    const d = buildDemographics([
        { age: "65+", gender: "male", spend: 1000, messages: 0, purchases: 5 },
        { age: "65+", gender: "female", spend: 500, messages: 1, purchases: 2 },
        { age: "45-54", gender: "female", spend: 2000, messages: 0, purchases: 4 },
        { age: "Unknown", gender: "unknown", spend: 10, messages: 0, purchases: 0 },
    ]);
    assert.strictEqual(d.ket_qua, "purchases");
    const old = d.tuoi.find((r) => r.age === "65+");
    assert.deepStrictEqual([old.nam, old.nu, old.spend], [5, 2, 1500]);
    assert.deepStrictEqual([d.tong.nu, d.tong.nam], [6, 5]);
});

console.log(`  ${pass} phép thử qua`);
