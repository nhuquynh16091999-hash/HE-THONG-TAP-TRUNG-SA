// Camp tải thẳng từ Meta (25/12/2026): đọc câu trả lời Graph, camp nào là camp nhắn tin, đi hết các trang, báo lỗi không lộ token.
const assert = require("node:assert");
const M = require("../.test-build/meta-camps.js");

// Dòng camp thật Meta trả 25/12/2026 (camp vừa lên, quảng cáo bị từ chối — fb_ads_all không có dòng nào).
const NEW_CAMP = {
    id: "52519527549201", name: "TAIWAN MESS/TUÂN/PHI/BIRTHSTONE 1/Marikit Gold Taiwan/25-12", effective_status: "ACTIVE",
    created_time: "2026-12-25T15:49:49+0700",
    ads: { data: [{ id: "52519527549401", adset: { destination_type: "MESSENGER", id: "52519527549801" } }] },
};
const LDP_CAMP = {
    id: "52519512313201", name: "UAE LDP/LAM/PHI/Golden Drop Set/Selene Gold Jewelry/25-12", effective_status: "ACTIVE",
    ads: { data: [{ id: "52519512313001", adset: { destination_type: "UNDEFINED" } }, { id: "52519512313002", adset: { destination_type: "WEBSITE" } }] },
};

// Điểm đến là khung chat.
for (const d of ["MESSENGER", "WHATSAPP", "INSTAGRAM_DIRECT", "MESSAGING_MESSENGER_WHATSAPP", "messaging_instagram_direct_messenger"]) assert.ok(M.isMessagingDestination(d), d);
for (const d of ["UNDEFINED", "WEBSITE", "APP", "ON_AD", "", null, undefined]) assert.ok(!M.isMessagingDestination(d), String(d));

// Camp Meta → dòng của bảng: bỏ "act_", gom mã quảng cáo (không trùng), camp nhắn tin.
const c = M.campFromMeta("act_2909176986100811", NEW_CAMP);
assert.deepStrictEqual(c, {
    campaign_id: "52519527549201", campaign_name: "TAIWAN MESS/TUÂN/PHI/BIRTHSTONE 1/Marikit Gold Taiwan/25-12", account_id: "2909176986100811",
    status: "ACTIVE", created_time: "2026-12-25T15:49:49+0700", ad_ids: ["52519527549401"], messaging: true, more_ads: false,
});
assert.ok(M.isChatCamp(c));
assert.deepStrictEqual(M.campFromMeta("1", { ...NEW_CAMP, ads: { data: [{ id: "9" }, { id: "9" }, { id: "" }, {}] } }).ad_ids, ["9"]);
assert.strictEqual(M.campFromMeta("1", { name: "thiếu id" }), null);
assert.strictEqual(M.campFromMeta("1", null), null);

// Camp landing page: có quảng cáo mà không cái nào vào khung chat → không phải camp nhắn tin.
const ldp = M.campFromMeta("1", LDP_CAMP);
assert.strictEqual(ldp.messaging, false);
assert.ok(!M.isChatCamp(ldp));
// Một quảng cáo vào khung chat là đủ.
assert.ok(M.isChatCamp(M.campFromMeta("1", { ...LDP_CAMP, ads: { data: [...LDP_CAMP.ads.data, { id: "3", adset: { destination_type: "MESSENGER" } }] } })));
// Camp chưa có quảng cáo nào: theo tên — ô đầu LDP / LADI là landing page, còn lại coi là camp nhắn tin.
const empty = M.campFromMeta("1", { id: "7", name: "TAIWAN MESS/TUÂN/PHI/BIRTHSTONE 1/Marikit Gold Taiwan/25-12" });
assert.strictEqual(empty.messaging, null);
assert.deepStrictEqual(empty.ad_ids, []);
assert.ok(M.isChatCamp(empty));
assert.ok(!M.isChatCamp(M.campFromMeta("1", { id: "8", name: "UAE LDP/LAM/PHI/Corn Soup/Jamal Care/25-12" })));
assert.ok(!M.isChatCamp(M.campFromMeta("1", { id: "8", name: "LADI/SAUDI/LOC/Health Product - 01/Wellora Health Store/11-12", ads: { data: [] } })));
// Camp hơn 200 quảng cáo: báo còn phần chưa đọc.
assert.strictEqual(M.campFromMeta("1", { ...NEW_CAMP, ads: { ...NEW_CAMP.ads, paging: { next: "https://graph…" } } }).more_ads, true);

// Trả lời /{ad_id} → camp chỉ gồm quảng cáo đó.
assert.deepStrictEqual(M.campFromAd("52519527549401", {
    id: "52519527549401", account_id: "2909176986100811",
    campaign: { id: "52519527549201", name: "TAIWAN MESS/TUÂN/PHI/BIRTHSTONE 1/Marikit Gold Taiwan/25-12", effective_status: "ACTIVE" },
    adset: { destination_type: "MESSENGER" },
}), {
    campaign_id: "52519527549201", campaign_name: "TAIWAN MESS/TUÂN/PHI/BIRTHSTONE 1/Marikit Gold Taiwan/25-12", account_id: "2909176986100811",
    status: "ACTIVE", created_time: null, ad_ids: ["52519527549401"], messaging: true, more_ads: false,
});
assert.strictEqual(M.campFromAd("1", { id: "1" }), null);
assert.strictEqual(M.campFromAd("1", null), null);

const reply = (body, status = 200) => ({ status, ok: status < 400, json: async () => body });

(async () => {
    // Đi hết các trang; chỉ hỏi camp đang bật; token nằm ở tham số, không ở chỗ nào khác.
    const urls = [];
    const pages = [
        { data: [NEW_CAMP, LDP_CAMP], paging: { next: "https://graph.facebook.com/next-page" } },
        { data: [{ id: "3", name: "c3", ads: { data: [] } }] },
    ];
    const got = await M.fetchAccountCamps("act_29", "TOKEN", async (url) => { urls.push(url); return reply(pages[urls.length - 1]); });
    assert.deepStrictEqual(got.camps.map((x) => x.campaign_id), ["52519527549201", "52519512313201", "3"]);
    assert.strictEqual(got.truncated, false);
    assert.strictEqual(urls.length, 2);
    const first = new URL(urls[0]);
    assert.ok(first.pathname.endsWith("/act_29/campaigns"), first.pathname);
    assert.deepStrictEqual(JSON.parse(first.searchParams.get("effective_status")), M.LIVE_CAMP_STATUSES);
    assert.ok(first.searchParams.get("fields").includes("ads.limit("));
    assert.strictEqual(urls[1], "https://graph.facebook.com/next-page");

    // Chạm trần trang → báo còn camp chưa đọc (không quay mãi).
    let n = 0;
    const many = await M.fetchAccountCamps("1", "T", async () => { n++; return reply({ data: [{ id: String(n) }], paging: { next: "https://graph.facebook.com/more" } }); });
    assert.strictEqual(many.truncated, true);
    assert.strictEqual(many.camps.length, n);
    assert.ok(n <= 10, `đọc ${n} trang`);

    // Meta từ chối → lỗi MetaRefused, câu lỗi KHÔNG có token / đường dẫn.
    for (const res of [reply({ error: { code: 190, message: "Error validating access token" } }, 400), reply({ error: { code: 100, message: "Unsupported get request" } }), reply(null, 500)]) {
        await assert.rejects(() => M.fetchAccountCamps("1", "SECRET-TOKEN", async () => res), (e) => {
            assert.ok(e instanceof M.MetaRefused);
            assert.ok(!/SECRET-TOKEN|graph\.facebook/.test(e.message), e.message);
            return true;
        });
    }
    // Lỗi mạng không phải MetaRefused (thử token khác cũng vô ích).
    await assert.rejects(() => M.fetchAdCamp("1", "T", async () => { throw new Error("fetch failed"); }), (e) => !(e instanceof M.MetaRefused));

    // Tra một quảng cáo.
    const adUrls = [];
    const one = await M.fetchAdCamp("52519527549401", "T", async (url) => {
        adUrls.push(url);
        return reply({ id: "52519527549401", account_id: "29", campaign: { id: "5", name: "camp" }, adset: { destination_type: "MESSENGER" } });
    });
    assert.strictEqual(one.campaign_id, "5");
    assert.deepStrictEqual(one.ad_ids, ["52519527549401"]);
    assert.ok(new URL(adUrls[0]).pathname.endsWith("/52519527549401"));
    assert.strictEqual(await M.fetchAdCamp("1", "T", async () => reply({ id: "1" })), null);

    console.log("meta-camps: OK");
})().catch((e) => { console.error(e); process.exit(1); });
