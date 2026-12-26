// node tests/ai-chatbot-pos-fill.test.cjs (chạy qua npm test)
// AI Chatbot — Điền đơn POS tạo từ chat (22/12/2026, Tuân: "khi có sđt thì pos tự tạo đơn mới luôn nhưng chưa đủ thông tin, AI có thể update đủ
// thông tin k (không cần sản phẩm nhé)" · "làm luôn tự động" · "chọn Marketer luôn nhé"). POS, Pancake, AI đều GIẢ — số liệu theo đơn thật
// #770 (Ann Ann Pacaldo, Al Ain), #769 (Kalba, Fujairah), #768 (Hajjah Nurise — khách chưa gửi tên đường) của shop UAE.
const assert = require("assert");
const B = "../.test-build/ai-chatbot/";
const F = require(B + "pos-fill.js");
const FR = require(B + "pos-fill-run.js");
const S = require(B + "settings.js");
const PS = require(B + "page-settings.js");

const T = (s) => Date.parse(s);
const MIN = 60_000;
const PAGE = "1434482493092771";
const CONV = `${PAGE}_29161481793547781`;
const TUAN = "518b42f9-5ba7-49b8-a0fc-7b5d4ad0aea0";
const LAM = "3c0c5197-a081-40e4-a488-a7c5de816194";

// Danh mục địa lý POS của UAE (rút gọn từ GET /geo — 22/12/2026).
const GEO = {
    provinces: [{ id: "971_1", name: "Abu Dhabi" }, { id: "971_3", name: "Dubai" }, { id: "971_4", name: "Fujairah" }, { id: "971_6", name: "Sharjah" }],
    districts: {
        "971_1": [{ id: "971_101", name: "Abu Dhabi" }, { id: "971_104", name: "Al Ain" }],
        "971_3": [{ id: "971_301", name: "Dubai" }, { id: "971_302", name: "Hatta" }],
        "971_4": [{ id: "971_401", name: "Fujairah" }],
        "971_6": [{ id: "971_604", name: "Sharjah" }, { id: "971_602", name: "Kalba" }],
    },
    communes: {
        "971_101": [{ id: "971_101008", name: "Al Ain" }, { id: "971_101039", name: "Al Manaseer" }],
        "971_104": [{ id: "971_0000011", name: "Al Hili" }, { id: "971_0000005", name: "Al Murabba" }],
        "971_301": [{ id: "971_301186", name: "Jumeirah" }, { id: "971_301188", name: "Jumeirah 2" }],
        "971_302": [],
        "971_401": [{ id: "971_401039", name: "Fujairah" }, { id: "971_401051", name: "Kalba" }, { id: "971_401053", name: "Khawr Kalba" }],
        "971_604": [{ id: "971_604058", name: "Al Rifa" }, { id: "971_604059", name: "Al Rifah" }],
        "971_602": [{ id: "971_602001", name: "Kalba" }],
    },
};
const geoLoader = (calls = { n: 0 }) => ({
    async provinces() { calls.n++; return GEO.provinces; },
    async districts(p) { calls.n++; return GEO.districts[p] || []; },
    async communes(p, d) { calls.n++; return GEO.communes[d] || []; },
});

const ex = (o = {}) => JSON.stringify({ items: null, wanted: null, name: "Ann-ann Pacaldo",
    address: { province: "Al Ain", province_en: "Abu Dhabi", city: "Manazef", street: "Villa 33, St.29" }, address_issues: [], confirm: "none", cancel: false, wants_human: false, ...o });

const ORDER = (o = {}) => ({
    id: 770, status: 0, page_id: PAGE, conversation_id: CONV, inserted_at: "2026-12-22T11:04:53.392980", updated_at: "2026-12-22T11:04:53.557334",
    items: [], note: null, bill_full_name: "Ann Ann Pacaldo", ad_id: "52518178568601", pke_mkter: null, marketer: null,
    shipping_address: { full_name: "Ann Ann Pacaldo", phone_number: "0501234546", address: "", province_id: null, district_id: null, commune_id: null }, ...o,
});
const RECENT = [
    { id: 764, ad_id: "52518178568601", pke_mkter: TUAN, marketer: { id: TUAN, name: "Tuân Lưu Minh" } },
    { id: 763, ad_id: "52518178568601", pke_mkter: TUAN, marketer: { id: TUAN, name: "Tuân Lưu Minh" } },
    { id: 757, ad_id: null, pke_mkter: LAM, marketer: { id: LAM, name: "Tô Lâm" } },
];
const keyOf = (n) => (/tuân|tuan/i.test(n) ? "Tuan" : /lâm|lam/i.test(n) ? "Loc" : null);

function setup(o = {}) {
    let now = o.now ?? T("2026-12-22T11:20:00Z");
    const settings = S.normalizeSettings({
        enabled: true, order_countries: { AE: { country_code: "971", phone_regex: "^05\\d{8}$", required: ["province", "city", "street"], timezone: "Asia/Dubai",
            labels: { "address.province": "emirate", "address.city": "area / community", "address.street": "street and building / villa" }, ...(o.rule || {}) } },
        pos_fill: { country_names: { AE: "United Arab Emirates" }, ...(o.posFill || {}) },
    }).settings;
    const orders = new Map((o.orders || [ORDER()]).map((x) => [String(x.id), JSON.parse(JSON.stringify(x))]));
    const pos = {
        puts: [], gets: 0, lists: 0, failPut: null, saveAs: null, touchOnGet: false,
        async listOrders(market, onlyNew) { this.lists++; return onlyNew ? [...orders.values()].filter((x) => x.status === 0).map((x) => ({ ...x })) : RECENT; },
        async getOrder(market, id) {
            this.gets++;
            const x = orders.get(String(id));
            if (this.touchOnGet) { x.updated_at = "2026-12-22T11:15:00.000000"; this.touchOnGet = false; }
            return JSON.parse(JSON.stringify(x));
        },
        async updateOrder(market, id, body) {
            this.puts.push({ id, body });
            if (this.failPut) return { ok: false, error: this.failPut };
            const x = orders.get(String(id));
            const saved = this.saveAs ? this.saveAs(body) : body;
            Object.assign(x, { ...saved, shipping_address: { ...x.shipping_address, ...saved.shipping_address } });
            return { ok: true };
        },
        geo: geoLoader(),
    };
    const convMsgs = o.messages || [
        { id: "c1", kind: "customer", at: T("2026-12-22T11:01:00Z"), text: "1 Set po" },
        { id: "s1", kind: "human", at: T("2026-12-22T11:02:00Z"), text: "To place your order, please send: Full name / WhatsApp number / Emirate / City / Area / Building / Villa" },
        { id: "c2", kind: "customer", at: T("2026-12-22T11:04:00Z"), text: "Ann-ann Pacaldo\n0501234546\nAl Ain,Manazef\nVilla 33,St.29" },
    ];
    const chat = {
        reads: 0, msgs: convMsgs,
        async fetchConversation() { this.reads++; return { conversation: { id: CONV, pageId: PAGE, tags: [], assigneeIds: [], customerName: "Ann Ann Pacaldo" }, messages: this.msgs.map((m) => ({ ...m })), complete: true }; },
    };
    const ai = { calls: [], queue: [], async chat(req) { this.calls.push(req); return { text: this.queue.length ? this.queue.shift() : (o.extract ?? ex()), provider: "deepseek", model: "x", inputTokens: 1, outputTokens: 1, costUsd: 0, latencyMs: 1 }; } };
    const rows = new Map();
    const store = { async get(m, id) { const r = rows.get(`${m}|${id}`); return r ? { ...r } : null; }, async save(r) { rows.set(`${r.market}|${r.orderId}`, { ...r }); } };
    const pageRow = { pageId: PAGE, name: "Birthstone Story UAE", market: "AE", enabled: true, settings: { pos_fill: { enabled: o.enabled ?? true, mode: o.mode || "live" } } };
    const deps = {
        settings: async () => settings, pages: async () => [pageRow], pos, chat, ai: () => ai, store,
        marketerOfAd: async (ad) => (ad === "52518178568601" ? "Tuan" : null), keyOfPosName: keyOf, laterOf: o.laterOf, now: () => now, log: () => {},
    };
    return { pos, chat, ai, rows, store, deps, orders, pageRow, scan: () => FR.runPosFillScan(deps), row: (id = "770") => rows.get(`AE|${id}`), setNow: (t) => { now = t; } };
}

let ok = 0;
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

// ═══ Phần thuần ═══
t("cài đặt: mặc định tắt + thử; số lạ bị loại có báo lỗi; page bật + chế độ riêng", () => {
    const d = S.normalizeSettings({}).settings.pos_fill;
    assert.deepStrictEqual([d.enabled, d.mode, d.max_age_hours], [false, "shadow", 48]);
    const errs = [];
    const p = F.parsePosFill({ scan_minutes: 0, mode: "fast", country_names: { AE: "United Arab Emirates", _x: "y" } }, F.DEFAULT_POS_FILL, errs);
    assert.deepStrictEqual([p.scan_minutes, p.mode, p.country_names, errs.length], [3, "shadow", { AE: "United Arab Emirates" }, 2]);
    const base = S.normalizeSettings({ pos_fill: { max_age_hours: 24 } }).settings;
    const a = PS.applyPageSettings(base, { pos_fill: { enabled: true, mode: "live" } });
    assert.deepStrictEqual([a.pos_fill.enabled, a.pos_fill.mode, a.pos_fill.max_age_hours], [true, "live", 24]);
    assert.ok(PS.PAGE_SETTING_KEYS.includes("pos_fill"));
});
t("đơn điền được: Mới, của page, có mã hội thoại, chưa có hàng / địa chỉ, chưa quá hạn", () => {
    const now = T("2026-12-22T12:00:00Z");
    const o = (x) => F.toFillOrder(ORDER(x));
    assert.strictEqual(F.fillSkip(o(), PAGE, now, 48), null);
    assert.strictEqual(F.fillSkip(o({ page_id: "999" }), PAGE, now, 48), "", "page khác — không ghi sổ");
    assert.strictEqual(F.fillSkip(o({ conversation_id: null }), PAGE, now, 48), "", "đơn Sale tạo tay, không có hội thoại");
    assert.match(F.fillSkip(o({ status: 1 }), PAGE, now, 48), /Mới/);
    assert.match(F.fillSkip(o({ items: [{ id: 1 }] }), PAGE, now, 48), /Sale/);
    assert.match(F.fillSkip(o({ shipping_address: { address: "Villa 1" } }), PAGE, now, 48), /Sale/);
    assert.match(F.fillSkip(o(), PAGE, T("2026-12-25T12:00:00Z"), 48), /48 giờ/);
    assert.strictEqual(F.posTime("2026-12-22T11:04:53.392980"), T("2026-12-22T11:04:53.392Z"), "giờ POS là UTC không ghi múi");
});
t("dòng địa chỉ như Sale ghi: nhỏ → lớn, thêm tiểu vương quốc khi khách chỉ ghi thành phố, tên nước cuối, bỏ phần lặp", () => {
    assert.strictEqual(F.addressLine({ province: "Al Ain", province_en: "Abu Dhabi", city: "Manazef", street: "Villa 33, St.29" }, "Abu Dhabi", "United Arab Emirates"),
        "Villa 33, St.29, Manazef, Al Ain, Abu Dhabi, United Arab Emirates");
    assert.strictEqual(F.addressLine({ province: "Fujairah", city: "Kalba", street: "House 5320" }, "Fujairah", "United Arab Emirates"),
        "House 5320, Kalba, Fujairah, United Arab Emirates");
    assert.strictEqual(F.addressLine({ province: "Dubai", city: "Dubai", street: "Flat 2, Al Wasl Rd" }, "Dubai", null), "Flat 2, Al Wasl Rd, Dubai");
    assert.strictEqual(F.addressLine({ province: "Dubai", street: "x, United Arab Emirates" }, "Dubai", "United Arab Emirates"), "x, United Arab Emirates, Dubai");
});
t("điều AI nghi về SĐT / liên lạc không giữ đơn lại (SĐT bị che trong lời nhắc, POS đã có — đơn #751)", () => {
    assert.deepStrictEqual(F.addressDoubts(["No house/building number or villa/room number provided", "No contact phone number for the driver", "WhatsApp not given"]),
        ["No house/building number or villa/room number provided"]);
});
t("người nhận: tên khách gõ khác tên Facebook thì ghi (viết hoa đầu từ khi gõ chữ thường); cùng tên (gạch nối, hoa thường) thì giữ", () => {
    assert.strictEqual(F.newRecipient("Ann-ann Pacaldo", "Ann Ann Pacaldo"), null);
    assert.strictEqual(F.newRecipient("angela erna jamlani", "Aquarius Abel Sevilleja"), "Angela Erna Jamlani");
    assert.strictEqual(F.newRecipient("Maria DELA Cruz", "x"), "Maria DELA Cruz", "khách gõ có hoa thì giữ nguyên");
    assert.strictEqual(F.newRecipient(null, "x"), null);
    assert.strictEqual(F.newRecipient("A", "x"), null);
});
t("mã vùng POS: tỉnh theo tên tiếng Anh / thành phố, quận khớp tên hoặc duy nhất, khu chỉ khi ra đúng một nơi", async () => {
    const g = geoLoader();
    const ann = await F.resolveFillGeo({ province: "Al Ain", province_en: "Abu Dhabi", city: "Manazef", street: "Villa 33" }, "971", g);
    assert.deepStrictEqual([ann.province.id, ann.district.id, ann.commune], ["971_1", "971_104", null], "Al Ain là quận của Abu Dhabi; không có khu Manazef");
    const kalba = await F.resolveFillGeo({ province: "Fujairah", city: "Kalba", street: "House 5320" }, "971", g);
    assert.deepStrictEqual([kalba.province.id, kalba.district.id, kalba.commune.id], ["971_4", "971_401", "971_401051"]);
    const jum = await F.resolveFillGeo({ province: "Dubai", city: "Jumeirah", street: "17C, Street 27" }, "971", g);
    assert.deepStrictEqual([jum.district.id, jum.commune.id], ["971_301", "971_301186"], "khu trùng tên đúng hơn khu chứa tên (Jumeirah 2)");
    const hili = await F.resolveFillGeo({ province_en: "Abu Dhabi", city: "Al Hili", street: "Villa 5" }, "971", g);
    assert.deepStrictEqual([hili.district.id, hili.commune.id], ["971_104", "971_0000011"], "không khớp quận → tìm khu khắp tỉnh, ra đúng một nơi");
    const rif = await F.resolveFillGeo({ province: "Sharjah", city: "Arripa", street: "Villa 310" }, "971", g);
    assert.deepStrictEqual([rif.province.id, rif.district.id, rif.commune], ["971_6", "971_604", null], "Arripa không khớp chắc → để trống khu");
    assert.strictEqual(await F.resolveFillGeo({ province: "Riyadh", street: "x" }, "971", g), null);
    assert.strictEqual(F.geoLabel(kalba), "Fujairah / Fujairah / Kalba");
});
t("Marketer: người của camp ở đơn cùng quảng cáo; chưa có thì người cùng khoá camp ở đơn gần đây; không camp → đa số cùng quảng cáo; hoà → không đoán", () => {
    const recent = F.recentMarketers(RECENT);
    assert.deepStrictEqual(F.pickMarketer({ adId: "52518178568601", campaignKey: "Tuan", recent, keyOf }), { id: TUAN, name: "Tuân Lưu Minh" });
    assert.deepStrictEqual(F.pickMarketer({ adId: "999", campaignKey: "Loc", recent, keyOf }), { id: LAM, name: "Tô Lâm" }, "quảng cáo mới, camp của Lộc");
    assert.deepStrictEqual(F.pickMarketer({ adId: "52518178568601", campaignKey: null, recent, keyOf }).id, TUAN);
    assert.strictEqual(F.pickMarketer({ adId: "999", campaignKey: "Quynh", recent, keyOf }), null, "chưa có người của Quỳnh trên POS");
    const tie = F.recentMarketers([{ ad_id: "A", pke_mkter: TUAN, marketer: { name: "Tuân" } }, { ad_id: "A", pke_mkter: LAM, marketer: { name: "Tô Lâm" } }]);
    assert.strictEqual(F.pickMarketer({ adId: "A", campaignKey: null, recent: tie, keyOf }), null);
});
t("Marketer theo DANH SÁCH NGƯỜI DÙNG shop (camp người khác, chưa có đơn nào mang tên họ): một tài khoản → lấy; nhiều tài khoản → cái đang dùng ở đơn; không có → trống", () => {
    const users = F.posUsers([
        { user_id: "u-thai1", user: { id: "u-thai1", name: "Thái Ngô Xuân" }, api_key: "bí mật" }, { user: { id: "u-thai2", name: "Ngô Xuân Thái" } },
        { user: { id: "u-sa", name: "Sỹ Anh Hồ" } }, { user: { id: LAM, name: "Tô Lâm" } }, { user: { id: "lam-2", name: "Tô Lâm" } }, { user: { id: TUAN, name: "Tuân Lưu Minh" } },
        { user: { id: "x", name: "API_CONNECTION" } }, { user: { id: "u-sa", name: "Sỹ Anh Hồ" } },
    ]);
    assert.strictEqual(users.length, 7, "trùng mã bỏ");
    assert.ok(!JSON.stringify(users).includes("bí mật"), "không giữ api_key");
    const key = (n) => (/sỹ anh/i.test(n) ? "SAnh" : /thái/i.test(n) ? "Thai" : keyOf(n));
    const recent = F.recentMarketers(RECENT);
    assert.deepStrictEqual(F.pickMarketer({ adId: "new-ad", campaignKey: "SAnh", recent, users, keyOf: key }), { id: "u-sa", name: "Sỹ Anh Hồ" }, "chưa đơn nào mang tên Sỹ Anh");
    assert.deepStrictEqual(F.pickMarketer({ adId: "new-ad", campaignKey: "Loc", recent, users, keyOf: key }), { id: LAM, name: "Tô Lâm" }, "hai tài khoản Tô Lâm → cái đang dùng ở đơn");
    assert.strictEqual(F.pickMarketer({ adId: "new-ad", campaignKey: "Thai", recent, users, keyOf: key }), null, "ba tài khoản Thái chưa cái nào lên đơn → không đoán");
    assert.strictEqual(F.pickMarketer({ adId: "new-ad", campaignKey: "Quynh", recent, users, keyOf: key }), null, "Quỳnh chưa có tài khoản ở shop");
    assert.deepStrictEqual(F.pickMarketer({ adId: "52518178568601", campaignKey: "Tuan", recent, users, keyOf: key }).id, TUAN);
});
t("thân PUT: chỉ người nhận + địa chỉ + mã vùng, giữ tên / SĐT cũ; ghi chú chỉ khi đơn chưa có; đọc lại lệch thì báo", async () => {
    const o = F.toFillOrder(ORDER());
    const geo = await F.resolveFillGeo({ province: "Fujairah", city: "Kalba", street: "House 5320" }, "971", geoLoader());
    const b = F.fillBody(o, { address: "House 5320, Kalba, Fujairah, United Arab Emirates", geo, recipient: null, countryCode: "971" });
    assert.deepStrictEqual(Object.keys(b).sort(), ["note", "shipping_address"]);
    assert.deepStrictEqual([b.shipping_address.full_name, b.shipping_address.phone_number, b.shipping_address.country_code, b.shipping_address.commune_id],
        ["Ann Ann Pacaldo", "0501234546", 971, "971_401051"]);
    assert.ok(!("note" in F.fillBody(F.toFillOrder(ORDER({ note: "Sale ghi" })), { address: "x", geo, recipient: null, countryCode: "971" })));
    assert.deepStrictEqual(F.fillMismatches(b, { status: 0, items: [], shipping_address: b.shipping_address }), []);
    assert.deepStrictEqual(F.fillMismatches(b, { status: 0, items: [], shipping_address: { ...b.shipping_address, commune_id: null } }), ["shipping_address.commune_id"]);
});

// ═══ Phần chạy ═══
t("Ann Ann Pacaldo (#770): POS tự tạo đơn chỉ tên + SĐT → AI điền địa chỉ, vùng, ghi chú, Marketer theo camp; KHÔNG đụng hàng / tiền / trạng thái", async () => {
    const s = setup();
    const r = await s.scan();
    assert.deepStrictEqual([r.filled, s.pos.puts.length], [1, 1], JSON.stringify(s.row()));
    const body = s.pos.puts[0].body;
    assert.deepStrictEqual(Object.keys(body).sort(), ["note", "pke_mkter", "shipping_address"]);
    assert.strictEqual(body.shipping_address.address, "Villa 33, St.29, Manazef, Al Ain, Abu Dhabi, United Arab Emirates");
    assert.deepStrictEqual([body.shipping_address.province_id, body.shipping_address.district_id, body.pke_mkter], ["971_1", "971_104", TUAN]);
    assert.strictEqual(body.shipping_address.full_name, "Ann Ann Pacaldo", "tên khách gõ trùng tên Facebook → giữ");
    assert.deepStrictEqual([s.row().status, s.row().marketer, s.row().geo], ["filled", "Tuân Lưu Minh", "Abu Dhabi / Al Ain / —"]);
    // AI đọc hội thoại đã che SĐT
    assert.ok(!s.ai.calls[0].messages[0].content.includes("0501234546"));
    // vòng sau: đơn đã có địa chỉ / đã ghi → không đọc, không ghi lại
    await s.scan();
    assert.deepStrictEqual([s.chat.reads, s.pos.puts.length, s.ai.calls.length], [1, 1, 1]);
});
t("chế độ thử: chỉ ghi nhật ký điều sẽ ghi, KHÔNG sửa đơn; chuyển ghi thật thì vòng sau ghi", async () => {
    const s = setup({ mode: "shadow" });
    const r = await s.scan();
    assert.deepStrictEqual([r.shadow, s.pos.puts.length, s.row().status], [1, 0, "shadow"]);
    assert.strictEqual(s.row().address, "Villa 33, St.29, Manazef, Al Ain, Abu Dhabi, United Arab Emirates");
    await s.scan();
    assert.strictEqual(s.ai.calls.length, 1, "thử rồi thì không đọc lại");
    s.pageRow.settings.pos_fill.mode = "live";
    await s.scan();
    assert.deepStrictEqual([s.pos.puts.length, s.row().status], [1, "filled"]);
});
t("Arabis (#774): khách chỉ ghi \"Mudon Al Ramin 6/villa 288\" → nước bật infer_province thì lấy emirate AI suy (Dubai), nhật ký ghi rõ; không bật thì chờ", async () => {
    const msgs = [
        { id: "c1", kind: "customer", at: T("2026-12-24T07:26:00Z"), text: "0501234546\nThis my WhatsApp number plss" },
        { id: "s1", kind: "ai", at: T("2026-12-24T07:26:30Z"), text: "Now just send me your delivery address: Emirate / City, Area, and Building / Villa 🏠" },
        { id: "c2", kind: "customer", at: T("2026-12-24T07:27:39Z"), text: "Mudon Al Ramin 6/villa 288" },
    ];
    const order = ORDER({ id: 774, inserted_at: "2026-12-24T07:27:50.000000", updated_at: "2026-12-24T07:27:50.100000", bill_full_name: "Arabis", ad_id: null,
        shipping_address: { full_name: "Arabis", phone_number: "0501234546", address: "", province_id: null, district_id: null, commune_id: null } });
    const guessEx = ex({ name: null, address: { province: null, province_en: null, city: "Mudon Al Ramin 6", street: "villa 288" }, province_guess: "Dubai" });
    const now = T("2026-12-24T07:40:00Z");

    const off = setup({ orders: [order], messages: msgs, extract: guessEx, now });
    await off.scan();
    assert.deepStrictEqual([off.row("774").status, off.pos.puts.length], ["waiting", 0], "nước không bật → không suy");
    assert.match(off.row("774").detail, /thiếu emirate/);
    assert.ok(!/province_guess/.test(off.ai.calls[0].system), "không bật thì lời nhắc không xin tỉnh suy");

    const on = setup({ orders: [order], messages: msgs, extract: guessEx, now, rule: { infer_province: true } });
    await on.scan();
    assert.match(on.ai.calls[0].system, /province_guess: ONLY when the customer did NOT write/);
    const b = on.pos.puts[0].body;
    assert.strictEqual(on.row("774").status, "filled");
    assert.strictEqual(b.shipping_address.address, "villa 288, Mudon Al Ramin 6, Dubai, United Arab Emirates");
    assert.strictEqual(b.shipping_address.province_id, "971_3");
    assert.match(on.row("774").detail, /emirate máy suy từ khu: Dubai \(khách không ghi\) — Sale soát lại/);

    // Khách đã ghi emirate → bỏ tỉnh AI suy (kể cả suy khác).
    const own = setup({ orders: [order], messages: msgs, now, rule: { infer_province: true },
        extract: ex({ address: { province: "Sharjah", city: "Al Rifa", street: "Villa 310" }, province_guess: "Dubai" }) });
    await own.scan();
    assert.deepStrictEqual([own.pos.puts[0].body.shipping_address.province_id, own.row("774").detail], ["971_6", null]);
    // AI không chắc (khu có ở hai emirate) → chờ như cũ.
    const unsure = setup({ orders: [order], messages: msgs, now, rule: { infer_province: true },
        extract: ex({ address: { province: null, city: "Al Nahda", street: "Flat 2" }, province_guess: null }) });
    await unsure.scan();
    assert.match(unsure.row("774").detail, /thiếu emirate/);
});
t("Hajjah Nurise (#768): khách chưa gửi đủ / AI còn nghi → chờ, không ghi; chưa có tin mới thì không gọi AI lại; khách gửi thêm → ghi", async () => {
    const s = setup({ extract: ex({ name: "Nurr", address: { province: "Sharjah", city: "Arripa", street: null }, address_issues: [] }) });
    let r = await s.scan();
    assert.deepStrictEqual([r.waiting, s.pos.puts.length, s.row().status], [1, 0, "waiting"]);
    assert.match(s.row().detail, /street and building/);
    s.setNow(T("2026-12-22T11:40:00Z"));                                    // quá recheck_minutes, khách chưa nhắn thêm
    await s.scan();
    assert.deepStrictEqual([s.chat.reads, s.ai.calls.length], [2, 1], "đọc lại hội thoại nhưng không gọi AI");
    s.ai.queue.push(ex({ address: { province: "Sharjah", city: "Arripa", street: "Villa 310" }, address_issues: ["street name missing"] }));
    s.chat.msgs.push({ id: "c3", kind: "customer", at: T("2026-12-22T11:45:00Z"), text: "Villa nmbr .310" });
    s.setNow(T("2026-12-22T11:55:00Z"));
    await s.scan();
    assert.deepStrictEqual([s.row().status, s.pos.puts.length], ["waiting", 0]);
    assert.match(s.row().detail, /AI còn nghi/);
    s.chat.msgs.push({ id: "c4", kind: "customer", at: T("2026-12-22T12:00:00Z"), text: "Al Rifa, Street 12, near Al Rifa mosque" });
    s.ai.queue.push(ex({ address: { province: "Sharjah", city: "Al Rifa", street: "Villa 310, Street 12, near Al Rifa mosque" } }));
    s.setNow(T("2026-12-22T12:10:00Z"));
    await s.scan();
    assert.deepStrictEqual([s.row().status, s.pos.puts[0].body.shipping_address.commune_id], ["filled", "971_604058"]);
});
t("không ghi khi: Sale vừa sửa đơn · POS lưu lệch / từ chối → lỗi cho Sale (không ghi lại) · page tắt · khách không đặt nữa", async () => {
    const s = setup();
    s.pos.touchOnGet = true;
    await s.scan();
    assert.deepStrictEqual([s.pos.puts.length, s.row().status], [0, "skipped"]);
    assert.match(s.row().detail, /vừa đổi/);

    const s2 = setup();
    s2.pos.saveAs = (b) => ({ ...b, shipping_address: { ...b.shipping_address, address: "" } });
    await s2.scan();
    assert.deepStrictEqual([s2.row().status, s2.pos.puts.length], ["failed", 1]);
    assert.match(s2.row().detail, /lưu lệch: shipping_address.address/);
    await s2.scan();
    assert.strictEqual(s2.pos.puts.length, 1, "lỗi thì Sale lo — không ghi lại");

    const s3 = setup();
    s3.pos.failPut = "HTTP 422 invalid";
    s3.pos.saveAs = null;
    await s3.scan();
    assert.strictEqual(s3.row().status, "failed");
    assert.match(s3.row().detail, /POS từ chối/);

    const s4 = setup({ enabled: false });
    await s4.scan();
    assert.deepStrictEqual([s4.pos.lists, s4.chat.reads, s4.row()], [0, 0, undefined]);

    const s5 = setup({ extract: ex({ cancel: true }) });
    await s5.scan();
    assert.deepStrictEqual([s5.row().status, s5.pos.puts.length], ["skipped", 0]);
});
t("camp của người khác: Marketer lấy từ danh sách người dùng shop (đọc một lần mỗi vòng); đọc lỗi → học từ đơn gần đây", async () => {
    const s = setup();
    s.deps.marketerOfAd = async () => "SAnh";
    s.deps.keyOfPosName = (n) => (/sỹ anh/i.test(n) ? "SAnh" : keyOf(n));
    let calls = 0;
    s.pos.listUsers = async () => { calls++; return [{ user: { id: "u-sa", name: "Sỹ Anh Hồ" } }, { user: { id: TUAN, name: "Tuân Lưu Minh" } }]; };
    await s.scan();
    assert.deepStrictEqual([s.pos.puts[0].body.pke_mkter, s.row().marketer, calls], ["u-sa", "Sỹ Anh Hồ", 1]);

    const s2 = setup();
    s2.pos.listUsers = async () => { throw new Error("HTTP 500"); };
    await s2.scan();
    assert.strictEqual(s2.pos.puts[0].body.pke_mkter, TUAN, "như trước: người đơn cùng quảng cáo đang mang");
});
t("tên khách gõ khác tên Facebook (Angela / #769) → ghi người nhận; đơn đã có Marketer thì không đổi", async () => {
    const s = setup({ orders: [ORDER({ id: 769, bill_full_name: "Aquarius Abel Sevilleja", pke_mkter: LAM, marketer: { id: LAM, name: "Tô Lâm" },
        shipping_address: { full_name: "Aquarius Abel Sevilleja", phone_number: "x", address: "" } })],
        extract: ex({ name: "angela erna jamlani", address: { province: "Fujairah", city: "Kalba", street: "House 5320" } }) });
    await s.scan();
    const b = s.pos.puts[0].body;
    assert.deepStrictEqual([b.shipping_address.full_name, b.shipping_address.commune_id, "pke_mkter" in b], ["Angela Erna Jamlani", "971_401051", false]);
    assert.strictEqual(s.row("769").recipient, "Angela Erna Jamlani");
});

// 23/12/2026 — Tuân: "lúc lên đơn nếu có yc giao cuối tuần thì note đơn luôn".
const WK = (text) => [
    { id: "c1", kind: "customer", at: T("2026-12-22T11:01:00Z"), text: "1 Set po" },
    { id: "s1", kind: "human", at: T("2026-12-22T11:02:00Z"), text: "We deliver on weekends too" },
    { id: "c2", kind: "customer", at: T("2026-12-22T11:04:00Z"), text: `Ann-ann Pacaldo\n0501234546\nAl Ain,Manazef\nVilla 33,St.29\n${text}` },
];
t("khách muốn nhận cuối tuần → lời khách đứng đầu ghi chú đơn, địa chỉ vẫn còn, SĐT không lọt vào", async () => {
    const s = setup({ messages: WK("can deliver on Sunday po? I am off") });
    await s.scan();
    const { note } = s.pos.puts[0].body;
    assert.match(note, /^⚠ WEEKEND DELIVERY .*"can deliver on Sunday po\?"\n/);
    assert.match(note, /Manazef/);
    assert.ok(!note.includes("0501234546"));
    assert.deepStrictEqual([s.row().status, s.row().detail], ["filled", "đã ghi chú giao cuối tuần"]);
});
t("khách không nhắc cuối tuần (chỉ shop nhắc) → ghi chú như cũ, chỉ có địa chỉ", async () => {
    const s = setup({ messages: WK("thank you") });
    await s.scan();
    assert.ok(!/WEEKEND/.test(s.pos.puts[0].body.note));
    assert.strictEqual(s.row().detail, null);
});
t("đơn đã có ghi chú của Sale → giữ nguyên chữ Sale, nối thêm yêu cầu cuối tuần", async () => {
    const s = setup({ orders: [ORDER({ note: "Khách quen, gọi trước" })], messages: WK("deliver saturday please") });
    await s.scan();
    const { note } = s.pos.puts[0].body;
    assert.ok(note.startsWith("⚠ WEEKEND DELIVERY") && note.endsWith("\nKhách quen, gọi trước"));
});
t("POS không lưu ghi chú cuối tuần → báo lỗi cho Sale, không coi là xong", async () => {
    const s = setup({ messages: WK("weekend delivery please") });
    s.pos.saveAs = (b) => ({ ...b, note: "" });
    await s.scan();
    assert.strictEqual(s.row().status, "failed");
    assert.match(s.row().detail, /ghi chú giao cuối tuần/);
});
t("nhận đúng câu cuối tuần: Anh / Tagalog / Trung; 'next linggo' (tuần sau) không tính; lấy câu mới nhất", () => {
    const w = (...x) => F.weekendNote(x.map((text) => ({ kind: "customer", text })));
    for (const x of ["pwede sa Sabado?", "weekend lang po ako", "可以週末送嗎", "don't deliver on Sunday"]) assert.ok(w(x), x);
    for (const x of ["next linggo pa sahod", "sat down", "How many days?"]) assert.strictEqual(w(x), null, x);
    assert.match(w("Saturday please", "sorry, Sunday is better"), /Sunday is better/);
});

// 23/12/2026 — Tuân: khách hẹn mua sau vẫn xin đủ thông tin, tới ngày không trả lời thì vẫn đi đơn → ngày hẹn phải nằm trong ghi chú.
t("khách hẹn ngày nhận → ngày hẹn đứng đầu ghi chú đơn, kèm cuối tuần nếu có, địa chỉ vẫn còn", async () => {
    const asked = [];
    const s = setup({ messages: WK("Saturday please"), laterOf: async (...a) => { asked.push(a); return { orderDate: "2027-01-05", wanted: "after salary" }; } });
    await s.scan();
    const L = s.pos.puts[0].body.note.split("\n");
    assert.match(L[0], /^⚠ HẸN NHẬN 05\/01\/2027 — đừng gửi sớm/);
    assert.match(L[1], /WEEKEND DELIVERY/);
    assert.match(L[2], /Manazef/);
    assert.deepStrictEqual(asked, [[PAGE, CONV]]);
    assert.strictEqual(s.row().detail, "đã ghi chú ngày hẹn + giao cuối tuần");
});
t("không đọc được ngày hẹn → chờ, không điền đơn thiếu ngày; đọc được thì điền", async () => {
    let down = true;
    const s = setup({ laterOf: async () => { if (down) throw new Error("db"); return { orderDate: "2027-01-05", wanted: null }; } });
    await s.scan();
    assert.deepStrictEqual([s.pos.puts.length, s.row().status], [0, "waiting"]);
    down = false; s.setNow(T("2026-12-22T12:20:00Z"));
    await s.scan();
    assert.match(s.pos.puts[0].body.note, /HẸN NHẬN 05\/01\/2027/);
});
t("ghi chú hẹn: ngày đã qua / hôm nay bỏ; chưa rõ ngày thì chép lời khách; không hẹn thì không ghi", () => {
    const n = (orderDate, wanted = null) => F.laterNote({ orderDate, wanted }, "2026-12-23");
    assert.deepStrictEqual([n("2026-12-20", "x"), n("2026-12-23"), n(null), F.laterNote(null, "2026-12-23")], [null, null, null, null]);
    assert.match(n(null, "after my salary"), /chưa rõ ngày.*"after my salary"/);
});

t("địa chỉ shop đọc lại (sau khi tra bản đồ), khách xác nhận → điền đơn, nhật ký ghi rõ; nước không bật tra thì lời nhắc không có luật này (đơn #776, 25/12/2026)", async () => {
    const msgs = [
        { id: "c1", kind: "customer", at: T("2026-12-25T12:00:00Z"), text: "1 set po" },
        { id: "s1", kind: "ai", at: T("2026-12-25T12:01:00Z"), text: "To place your order, please send: Full name / WhatsApp number / Emirate / Area / Building / Villa" },
        { id: "c2", kind: "customer", at: T("2026-12-25T12:05:00Z"), text: "Christin\n0501234546\nCamila 1 house 170" },
        { id: "s2", kind: "ai", at: T("2026-12-25T12:06:00Z"), text: "Is this your address, dear: House 170, Camelia 1, Arabian Ranches 2, Dubai? 💛" },
        { id: "c3", kind: "customer", at: T("2026-12-25T12:08:00Z"), text: "Opo tama" },
    ];
    const order = ORDER({ id: 776, inserted_at: "2026-12-25T12:05:10.000000", updated_at: "2026-12-25T12:05:10.100000", bill_full_name: "Christin", ad_id: null,
        shipping_address: { full_name: "Christin", phone_number: "0501234546", address: "", province_id: null, district_id: null, commune_id: null } });
    const confirmed = ex({ name: "Christin", address: { province: "Dubai", province_en: "Dubai", city: "Arabian Ranches 2", street: "House 170, Camelia 1" }, address_confirmed: true });
    const now = T("2026-12-25T12:20:00Z");

    const on = setup({ orders: [order], messages: msgs, extract: confirmed, now, rule: { lookup_country: "ae" } });
    await on.scan();
    assert.match(on.ai.calls[0].system, /Address the shop wrote back/);
    assert.match(on.ai.calls[0].system, /"address_confirmed": boolean/);
    assert.strictEqual(on.row("776").status, "filled", on.row("776").detail);
    const b = on.pos.puts[0].body;
    assert.strictEqual(b.shipping_address.province_id, "971_3");
    assert.match(b.shipping_address.address, /House 170, Camelia 1.*Arabian Ranches 2.*Dubai/);
    assert.match(on.row("776").detail, /địa chỉ shop đọc lại, khách đã xác nhận/);

    // AI không thấy khách xác nhận (address_confirmed false) → không ghi câu này vào nhật ký
    const plain = setup({ orders: [order], messages: msgs, extract: ex({ ...JSON.parse(confirmed), address_confirmed: false }), now, rule: { lookup_country: "ae" } });
    await plain.scan();
    assert.ok(!/khách đã xác nhận/.test(plain.row("776").detail || ""));

    // nước không khai lookup_country → lời nhắc trích đơn như cũ
    const off = setup({ orders: [order], messages: msgs, extract: confirmed, now });
    await off.scan();
    assert.ok(!/Address the shop wrote back|address_confirmed/.test(off.ai.calls[0].system));
});

(async () => {
    for (const [name, fn] of tests) {
        try { await fn(); ok++; console.log(`  ✓ ${name}`); } catch (e) { console.error(`  ✗ ${name}\n    ${e && e.stack || e}`); process.exitCode = 1; }
    }
    console.log(`ai-chatbot-pos-fill: ${ok}/${tests.length} pass`);
})();
