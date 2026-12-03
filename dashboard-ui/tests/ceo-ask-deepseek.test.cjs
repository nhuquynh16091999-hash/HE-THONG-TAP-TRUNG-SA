// node tests/ceo-ask-deepseek.test.cjs (chạy qua npm test — tsc dựng .test-build trước)
// Hỏi AI bằng DeepSeek (03/12/2026): vòng truy vấn, gửi lại reasoning_content, xếp model, phân loại lỗi.
const assert = require("assert");
const D = require("../.test-build/ceo-ask-deepseek.js");

let ok = 0;
const asyncTests = [];
const ta = (name, fn) => asyncTests.push([name, fn]);

/** fetch giả: trả lần lượt các phản hồi trong `replies`, ghi lại thân từng lượt gửi. */
function fakeFetch(replies) {
    const sent = [];
    const fn = async (url, init) => {
        sent.push({ url, body: init && init.body ? JSON.parse(init.body) : null, headers: init && init.headers });
        const r = replies.shift();
        if (!r) throw new Error("fetch giả hết phản hồi");
        if (r instanceof Error) throw r;
        return new Response(JSON.stringify(r.body), { status: r.status || 200 });
    };
    return { fn, sent };
}
const toolCall = (id, sql, reasoning) => ({
    body: { choices: [{ message: { role: "assistant", content: "", ...(reasoning ? { reasoning_content: reasoning } : {}),
        tool_calls: [{ id, type: "function", function: { name: "run_sql", arguments: JSON.stringify({ sql }) } }] } }] },
});
const final = (text) => ({ body: { choices: [{ message: { role: "assistant", content: text } }] } });
const base = (fetchFn, extra = {}) => ({
    fetch: fetchFn, apiKey: "sk-thu", model: "deepseek-flash", system: "SYS", question: "Hôm nay bao nhiêu đơn?",
    runSql: async (sql) => `[{"n":42,"sql":${JSON.stringify(sql)}}]`, maxSqlCalls: 4, callTimeoutMs: 5000, ...extra,
});

console.log("── Hỏi AI · DeepSeek ──");

ta("một lượt truy vấn rồi trả lời; lượt đầu ép gọi tool, lượt sau auto", async () => {
    const f = fakeFetch([toolCall("c1", "SELECT count(*) FROM vw_orders_std", "nghĩ…"), final("Có **42 đơn**.")]);
    const r = await D.runDeepseekAgent(base(f.fn));
    assert.strictEqual(r.answer, "Có **42 đơn**.");
    assert.deepStrictEqual(r.queries, ["SELECT count(*) FROM vw_orders_std"]);
    assert.strictEqual(f.sent.length, 2);
    assert.strictEqual(f.sent[0].url, "https://api.deepseek.com/chat/completions");
    assert.strictEqual(f.sent[0].headers.Authorization, "Bearer sk-thu");
    assert.strictEqual(f.sent[0].body.tool_choice, "required");
    assert.strictEqual(f.sent[1].body.tool_choice, "auto");
    assert.deepStrictEqual(f.sent[0].body.messages.map((m) => m.role), ["system", "user"]);
});

ta("gửi lại NGUYÊN tin của model kèm reasoning_content (thiếu là DeepSeek trả 400)", async () => {
    const f = fakeFetch([toolCall("c1", "SELECT 1", "suy nghĩ của model"), final("xong")]);
    await D.runDeepseekAgent(base(f.fn));
    const msgs = f.sent[1].body.messages;
    assert.deepStrictEqual(msgs.map((m) => m.role), ["system", "user", "assistant", "tool"]);
    assert.strictEqual(msgs[2].reasoning_content, "suy nghĩ của model");
    assert.strictEqual(msgs[2].tool_calls[0].id, "c1");
    assert.strictEqual(msgs[3].tool_call_id, "c1");
    assert.ok(msgs[3].content.includes('"n":42'));
});

ta("model không suy nghĩ (không reasoning_content) thì không gửi trường rỗng", async () => {
    const f = fakeFetch([toolCall("c1", "SELECT 1"), final("xong")]);
    await D.runDeepseekAgent(base(f.fn));
    assert.ok(!("reasoning_content" in f.sent[1].body.messages[2]));
});

ta("cleanSql được áp trước khi ghi lại / chạy; lỗi truy vấn đưa lại cho model", async () => {
    const f = fakeFetch([toolCall("c1", "```sql\nSELECT 1;\n```"), final("ok")]);
    const ran = [];
    const r = await D.runDeepseekAgent(base(f.fn, {
        cleanSql: (s) => s.replace(/```(sql)?/g, "").replace(/;\s*$/, "").trim(),
        runSql: async (sql) => { ran.push(sql); return "Lỗi: relation không có"; },
    }));
    assert.deepStrictEqual(ran, ["SELECT 1"]);
    assert.deepStrictEqual(r.queries, ["SELECT 1"]);
    assert.strictEqual(f.sent[1].body.messages[3].content, "Lỗi: relation không có");
});

ta("hết lượt truy vấn mà model vẫn đòi → một lượt tool_choice none để tổng hợp", async () => {
    const replies = [];
    for (let k = 0; k < 3; k++) replies.push(toolCall(`c${k}`, `SELECT ${k}`));
    replies.push(final("tổng hợp từ số đã có"));
    const f = fakeFetch(replies);
    const r = await D.runDeepseekAgent(base(f.fn, { maxSqlCalls: 2 }));
    assert.strictEqual(r.answer, "tổng hợp từ số đã có");
    assert.strictEqual(f.sent.length, 4);
    assert.strictEqual(f.sent[3].body.tool_choice, "none");
    // Lượt thứ 3 vượt hạn mức: không chạy SQL, báo model trả lời bằng số đã có.
    assert.ok(f.sent[3].body.messages.at(-1).content.includes("giới hạn số truy vấn"));
});

ta("tham số sql hỏng → báo model, không chạy, không ghi vào danh sách truy vấn", async () => {
    const bad = { body: { choices: [{ message: { role: "assistant", content: "", tool_calls: [{ id: "x", type: "function", function: { name: "run_sql", arguments: "{không phải json" } }] } }] } };
    const f = fakeFetch([bad, final("ok")]);
    let ran = 0;
    const r = await D.runDeepseekAgent(base(f.fn, { runSql: async () => { ran++; return "[]"; } }));
    assert.strictEqual(ran, 0);
    assert.deepStrictEqual(r.queries, []);
    assert.ok(f.sent[1].body.messages[3].content.startsWith("Lỗi: thiếu tham số sql"));
});

ta("phân loại lỗi HTTP: 401 khoá sai · 402 hết tiền · 429/5xx quá tải · 400 model", async () => {
    const cases = [
        [401, { error: { message: "Authentication Fails" } }, "khoa_sai", false],
        [402, { error: { message: "Insufficient Balance" } }, "het_tien", false],
        [429, { error: { message: "Rate limit" } }, "qua_tai", true],
        [503, { error: { message: "Server overloaded" } }, "qua_tai", true],
        [400, { error: { message: "Model Not Exist" } }, "model", true],
        [400, { error: { message: "Invalid tool_call_id" } }, "khac", false],
    ];
    for (const [status, body, kind, next] of cases) {
        const f = fakeFetch([{ status, body }]);
        await assert.rejects(D.runDeepseekAgent(base(f.fn)), (e) => {
            assert.ok(e instanceof D.DeepseekError, `HTTP ${status} phải là DeepseekError`);
            assert.strictEqual(e.kind, kind, `HTTP ${status}`);
            assert.strictEqual(D.tryNextModel(e), next, `HTTP ${status} đổi model?`);
            return true;
        });
    }
    assert.ok(D.deepseekErrorMessage(new D.DeepseekError("het_tien", "x")).includes("hết tiền"));
    assert.ok(D.deepseekErrorMessage(new D.DeepseekError("khoa_sai", "x")).includes("tab Hỏi AI"));
});

ta("hết giờ / mất mạng", async () => {
    const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    const f1 = fakeFetch([timeout]);
    await assert.rejects(D.runDeepseekAgent(base(f1.fn)), (e) => e.kind === "het_gio" && D.tryNextModel(e));
    const f2 = fakeFetch([new TypeError("fetch failed")]);
    await assert.rejects(D.runDeepseekAgent(base(f2.fn)), (e) => e.kind === "mang" && !D.tryNextModel(e));
});

ta("xếp model: flash lên đầu, bỏ model không trả chữ, nhớ theo khoá", async () => {
    const f = fakeFetch([{ body: { data: [
        { id: "deepseek-v4-pro", output_modalities: ["text"] },
        { id: "deepseek-flash", output_modalities: ["text"] },
        { id: "deepseek-image", output_modalities: ["image"] },
    ] } }]);
    const m1 = await D.deepseekModelOrder(f.fn, "sk-thu", "vt-1");
    assert.deepStrictEqual(m1, ["deepseek-flash", "deepseek-v4-pro"]);
    assert.strictEqual(f.sent[0].url, "https://api.deepseek.com/models");
    const m2 = await D.deepseekModelOrder(f.fn, "sk-thu", "vt-1"); // lấy từ bộ nhớ, không gọi lại
    assert.deepStrictEqual(m2, m1);
    assert.strictEqual(f.sent.length, 1);
});

ta("/models rỗng → vẫn thử tên quen", async () => {
    const f = fakeFetch([{ body: { data: [] } }]);
    assert.deepStrictEqual(await D.deepseekModelOrder(f.fn, "sk-thu", "vt-2"), ["deepseek-flash", "deepseek-chat"]);
});

(async () => {
    for (const [name, fn] of asyncTests) {
        try { await fn(); ok++; console.log("  ✓", name); } catch (e) { console.error("  ✗", name); throw e; }
    }
    console.log(`\n${ok} phép thử Hỏi AI · DeepSeek đều qua.`);
})().catch((e) => { console.error(e); process.exit(1); });
