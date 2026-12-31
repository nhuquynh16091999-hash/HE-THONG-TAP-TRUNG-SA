# TALPHA — hướng dẫn cho Claude Code

Dashboard vận hành cho đội ANTALO (Tiểu Alpha): bán trang sức và mỹ phẩm qua Facebook Ads +
chat-sale + COD ở **ba nước — Đài Loan, Singapore, UAE** (từ 15/09/2026), thêm **Nhật Bản**
(mở 08/10/2026, shop POS nối 09/10/2026; vận đơn Japan Post qua 17TRACK từ 21/10/2026), và **Việt Nam** (mở
11/11/2026: shop POS "VIỆT NAM" 1329125435 bán hạt giống trong nước, VND, giao J&T — trạng thái J&T đọc thẳng từ
đơn POS, `lib/talpha/pos-jt.ts`; mã `VN` chỉ nhận ở Ô ĐẦU tên camp vì `VN` còn là tệp khách người Việt ở Đài —
`camp_market_tokens_first_segment`), và **UAE LDP** (mở 27/11/2026: UAE bán qua landing page tách thành thị
trường riêng — shop POS 101122738, khoá `UAELDP`, mã shop `AEL`, camp ghi ô đầu `UAELDP`; mượn phí D&T, WeShip,
giá vốn của UAE bằng `same_as` — `market-config.ts → resolveSameAs`, chi tiết ở `DASHBOARD_MAP.md`), và **Ả Rập Saudi** (mở
01/12/2026: shop POS 1022150309 bán qua landing page, kho D&T — khoá `Saudi`, mã shop `SA`, SAR 7.025đ ÷100, camp ghi ô đầu
`SAUDI`; team riêng `saudi`; bảng phí D&T RIÊNG `shipping_fees.SA` (ship có VAT, thu hộ cố định — `lib/talpha/dnt-fees.ts`);
vận đơn tra thẳng hãng như UAE từ 14/12/2026 — đơn POS + cổng WeShip Saudi `weship.dispatchex.com` (`tracking.markets.SA`,
`weship.portal: "dispatchex"`, `lib/talpha/weship.ts → parseDispatchex`); CHƯA khai giá
vốn — chi tiết ở `DASHBOARD_MAP.md`). Mỗi nước một shop POS Poscake (`config/talpha_rules.json → markets`); tài
khoản quảng cáo Meta TỰ ĐỘNG — mọi TKQC các token Meta đọc được (bảng `ad_accounts`, `/admin` → TKQC), chạy chung
cho mọi nước.

**Đọc `DASHBOARD_MAP.md` trước khi sửa bất cứ thứ gì.** Nó là bản đồ nghiệp vụ: tiền
đi đường nào, số trên màn hình đến từ đâu, cái gì chạy ở đâu.

## Chạy

```bash
docker compose up -d --remove-orphans   # Postgres + dashboard http://localhost:3200 + lịch việc nền (service scheduler)
cd dashboard-ui && npm test             # phép thử logic đối soát, vận đơn, sổ đơn
DATABASE_URL=postgresql://talpha:talpha@127.0.0.1:5433/talpha \
  TALPHA_RULES="$PWD/config/talpha_rules.json" python3 -m pytest tests/   # rule nghiệp vụ + cách ghi số
```

**Service lịch đổi tên `lich` → `scheduler` (16/11/2026).** Lần đầu chạy bản này PHẢI có `--remove-orphans`:
thiếu nó thì container `talpha-lich-1` cũ vẫn chạy cạnh `scheduler` mới — hai lịch cùng kéo số mỗi giờ.

Trên máy Mac **phải** truyền `TALPHA_RULES`: loader Python ưu tiên
`~/talpha_reports/talpha_rules.json` — bản của hệ thống cũ (GCC) còn nằm trên Mac — nên chạy
trần là test đọc nhầm luật và báo lỗi giả.

Mở trang → `/admin` → Khoá kết nối: dán token Meta + key POS là việc nền tự kéo số. Chạy dashboard ngoài
Docker (`cd dashboard-ui && npm run dev`) thì đặt `DATABASE_URL` + `TALPHA_READONLY_PASSWORD` (tên cũ
`TALPHA_DOC_PASSWORD` vẫn nhận) trỏ vào Postgres của compose. Chi tiết: `docs/POSTGRES.md`.

## Deploy — từ máy Mac

```bash
git push upstream main                  # BẮT BUỘC trước — đẩy vào repo MÁY CHỦ KÉO, xem dưới
KEY=~/.ssh/id_ed25519 GH_KEY=~/.ssh/id_ed25519 bash ops/deploy/from-mac.sh
```

Máy chủ chạy `reset --hard origin/main` của repo NÓ clone: `nhuquynh16091999-hash/HE-THONG-TAP-TRUNG-SA`
(`REPO_URL` ở `ops/deploy/vps-setup.sh`). Trên máy Mac này repo đó là remote **`upstream`** — `origin` là repo
riêng, đẩy vào đó thì deploy vẫn báo xanh mà máy chủ chạy code cũ. `from-mac.sh` tự dò remote trỏ tới repo máy
chủ và DỪNG nếu `main` còn commit chưa nằm ở đó (bước "0b", 16/11/2026).

Sửa `ops/talpha_reports/*` hoặc luật mà vòng ghi Sheet dùng thì chép thêm sang thư mục chạy
báo cáo trên máy chủ (bản chép riêng, KHÔNG tự cập nhật theo repo):

```bash
ssh root@139.180.131.21 'bash /opt/talpha/ops/talpha_reports/deploy_runtime.sh --yes'
```

`from-mac.sh` chép `dashboard-ui/.env.local` của Mac đè lên máy chủ — so hai bản trước khi chạy.

**Máy chủ VPS chạy bản Postgres từ tối 16/11/2026** (`main` = nhánh `refactor/english-standard`): Postgres 16 có sẵn
của máy, pm2 + systemd như cũ, không Docker — chi tiết + cách quay lui: `docs/DEPLOY_VPS.md` → "Bản Postgres trên máy
chủ". `dashboard-ui/.env.local` của MÁY CHỦ giữ `DATABASE_URL` + `TALPHA_ENCRYPTION_KEY` — `from-mac.sh` KHÔNG đè nó
nữa (`--push-env` mới đè); deploy bằng `from-mac.sh` bản cũ (chưa pull) là đè mất chìa → bản lưu ở
`/root/talpha-secrets/`. Bước **0c** dừng deploy khi máy chủ không có / không nối được Postgres. Bản BigQuery cuối:
nhánh `bk_main_26_11_16` (= `17def2c`).

## Kiến trúc

* **Giao diện + API**: Next.js 16 App Router + React 19 + TailwindCSS, tất cả trong
  `dashboard-ui/`. Không có backend riêng. Route lớn (`order-ledger`, `realtime`, `tracking`, `cod-recon`)
  chỉ nhận / trả, phần dựng nằm ở `<route>/_lib/*.ts`; tab lớn tách component con vào thư mục cùng tên
  (`components/talpha/tabs/cod-recon/`…; Ads Command Center ở `app/talpha/ads-command-center/_components/`).
* **Kho số**: Postgres ở `DATABASE_URL` (04/11/2026 — bỏ hẳn BigQuery, `docs/POSTGRES.md`). Bảng khai bằng
  migration `db/migrations/` (thêm file mới, không sửa file cũ), view ở `db/views/` dựng bằng
  `sync/core/pg_view.py` (luật đúc vào SQL, tự dựng lại khi luật đổi). Dashboard đọc qua `lib/db.ts`
  (`query(sql, { ten })` — tham số `@ten`). Câu SQL dựng ở trình duyệt / AI viết chạy bằng vai CHỈ ĐỌC
  (`queryReadOnly`, vai `talpha_readonly` / `talpha_readonly_market`) — đừng chạy chúng bằng `query()`.
  **Cấu trúc gốc là `0001_initial_schema.sql` (16/11/2026), tên tiếng Anh từ đầu** (`ad_accounts`, `fb_ads_all`,
  `monthly_report_tabs`, `view_fingerprints`, `date_in_tz`…): 9 migration của nhánh kho-postgres (chưa từng lên
  production) gộp lại, KHÔNG có bước đổi tên DB cũ — DB dựng bằng code kho-postgres phải sao lưu rồi dựng lại
  (`docs/POSTGRES.md` → "Chuyển từ kho-postgres", có bảng tên cũ ↔ mới).
* **Nguồn thô**: Meta Marketing API và POS Poscake — vừa đồng bộ theo giờ vào Postgres,
  vừa gọi thẳng cho các màn hình cần số tức thời. Bảng đơn của đối tác 3PL (Google Sheet)
  chép vào bảng `partner_orders` mỗi vòng sync.
* **Báo cáo số**: `format_all.py` (điểm chạy `main()`; phần việc ở `report_data` · `report_tables` ·
  `report_store` · `sheet_writer` cùng thư mục) dựng các tab "TỔNG TEAM THÁNG n" và ghi vào bảng `monthly_report_tabs`;
  tab Tổng quan, P&L, Marketer và bot báo cáo (Telegram) đọc bảng đó qua `/api/talpha/sheet-report?from&to`. Có khoá
  Google (`bigquery_key.json`) thì ghi thêm file Google Sheet cho team — tuỳ chọn. Giá vốn + phí ship
  ước tính ở `lib/talpha/order-costs.ts` (dùng chung P&L và P&L theo SP). Các tab báo cáo
  không tính trước `report_start_date` (15/09/2026).
* **Lãi lỗ đủ mọi khoản** (Kế toán → Lãi lỗ, 04/11/2026): `lib/talpha/income-statement.ts` (hàm thuần, có
  test) + `income-statement-sources.ts` (kiện thật từng nước) → `/api/talpha/income-statement`. Đây là nơi trả lời
  "lãi thật bao nhiêu"; tab P&L của mục Báo cáo chỉ là số tạm tính.
* **Sync**: `sync/talpha/talpha_sync.py` (điều phối; đơn POS `order_sync.py`, chi tiêu `ads_sync.py`, ngân sách
  campaign `campaign_sync.py`, bảng đối tác `partner_orders_sync.py`) + `sync/core/`. Docker: service `scheduler`
  (`ops/docker/scheduler.py`; trước 16/11/2026 là service `lich`, file `lich.py`) cùng giờ các systemd timer của VPS.
* **TKQC tự động** (04/11/2026): mỗi vòng sync hỏi Meta mọi token (Khoá kết nối: `TALPHA_META_ACCESS_TOKEN`,
  `_2`, `_3` — nhiều BM / app) thấy TKQC nào, ghi bảng `ad_accounts`, kéo chi tiêu của TẤT CẢ vào `fb_ads_all`
  (`sync/core/ad_accounts.py` ↔ `lib/talpha/ad-accounts.ts`). `fb_ads_data` / `fb_adset_data` / `fb_campaign_data` là VIEW
  chỉ gồm TKQC thuộc loại có `include_in_report` (`talpha_rules.json → ad_account_categories`) — đọc tên cũ là
  tự đúng. Đổi loại ở `/admin` → TKQC, có tác dụng ngay. **Đừng ghi thẳng vào `fb_ads_data`** — nó là view.
  `talpha.yaml → ad_account_ids` chỉ còn là lịch sử (toàn dòng chú thích). `ops/talpha_reports/ad_accounts.json`
  CHỈ còn bản dòng lệnh đối soát quảng cáo đọc (roster bắt TKQC lạ, `ads_settlement.ad_accounts.roster_file`) —
  dashboard lấy roster từ bảng `ad_accounts` (TK có chi tiêu trong kỳ sao kê thẻ = "đang chạy", để báo thiếu bản kê).
* **Đăng nhập + phân quyền theo team** (05/10/2026): NextAuth v5 (`lib/auth.ts`); người dùng
  qua `lib/users.ts` (bảng `users`, mỗi người `role` + `teams`). Luật ở
  `talpha_rules.json → access`, đọc qua `lib/talpha/access-rules.ts` (có test). Cửa chặn chung:
  `src/proxy.ts` (Next 16, chạy Node). **Thêm route API mới thì khai vào `API_RULES`** — không
  khai là chỉ người có quyền Quản trị gọi được.
  **Hai cấp, sửa trên trang** (22/12/2026 — Sỹ Anh: "chỉ phân làm 2 cấp là Giám Đốc và Nhân Viên"): vai `director` (thấy hết +
  Quản trị) và `nhan_vien` (thấy tab được tích, nước theo team). Tài khoản còn ghi vai cũ (admin · leader · marketer · sale) được
  hiểu theo `access.legacy_roles` (`resolveRole()`), không sửa bảng `users`. `/admin` → Phân quyền là bảng vai trò × tab (tích tab cho Nhân viên; bộ máy vẫn nhận nhiều vai, trang chỉ chưa có nút tạo), lưu ở
  kho `access_roles` của `app_documents` (`lib/talpha/access-roles-store.ts`, nhớ tạm 5 giây), có bản này thì nó THAY
  `access.roles` của file luật (file luật chỉ còn là bản mặc định + nút "Khôi phục mặc định"); `director` luôn lấy
  từ file, trang không sửa được. Đọc vai bằng `getRoles()`, đừng đọc thẳng `RULES.access.roles`. Hai cờ của vai: `full`
  (xem mọi nước, mọi tab kể cả tab khoá) và `admin` (vào `/admin` + API quản trị, luật `{ admin: true }` ở `API_RULES`) —
  vai `full` không `admin` xem hết số nhưng không đụng được tài khoản, khoá kết nối, thị trường. **Thêm tab mới: MỘT dòng ở
  `lib/talpha/nav-config.ts`** (`access: "personal"` = ai cũng thấy, `"director"` = khoá, bỏ trống = tích được ở trang Phân
  quyền) — `ALL_TABS`, `PERSONAL_TABS`, `DIRECTOR_ONLY_TABS` sinh từ đó; tab mới chưa tích thì chỉ vai `full` thấy. Route gộp nhiều nước phải tự lọc theo `getAccess()`.
  Bot/việc nền gọi API bằng header `x-talpha-token` (chìa ở `data/.internal_token`). DB trắng (chưa có ai trong
  bảng `users`) thì tạo giám đốc đầu tiên: `docker compose exec dashboard node scripts/create-user.mjs`.
* **Khoá kết nối** (04/11/2026): token Meta, key POS từng shop, token Pancake, key 17TRACK, khoá Gemini (15/11), khoá AI
  Chatbot DeepSeek / OpenAI / Gemini riêng + Bot Token Telegram (28/11 — trước ở Cài đặt AI, nay trang đó chỉ hiện có / chưa) nhập ở
  `/admin` → Khoá kết nối — máy gọi thử khoá rồi mới lưu. Lưu ở bảng `api_credentials` (15/11/2026),
  MÃ HOÁ bằng pgcrypto với chìa `TALPHA_ENCRYPTION_KEY` (đổi chìa = phải nhập lại mọi khoá), thắng khoá
  cùng tên trong `.env.local`. Giải mã từng dòng (`safe_decrypt`): khoá mã hoá bằng chìa khác bị bỏ + báo log, khoá
  khác vẫn chạy; chìa hiện tại không mở được khoá nào đang có thì KHÔNG cho lưu (chìa đã đổi). Dashboard đọc qua
  `getCredential()` (`lib/talpha/credentials.ts`) — **đừng đọc
  `process.env` thẳng cho khoá**; Python gọi `load_credentials_to_env()` (`sync/core/credentials.py`) lúc bắt đầu.
  Ngoại lệ có chủ đích (16/11/2026): trang Hỏi AI cho dán khoá Gemini RIÊNG, chỉ lưu localStorage của trình
  duyệt đó, gửi kèm từng câu hỏi (header `x-gemini-key`) và thắng khoá mặc định — máy chủ không lưu, không
  ghi log khoá này (`lib/talpha/gemini-key.ts`). Hỏi AI bằng DeepSeek (03/12/2026): có khoá `ASK_AI_DEEPSEEK_API_KEY`
  (tab "Hỏi AI" của Khoá kết nối — trước tên "Gemini (AI)", id `gemini` giữ nguyên; TÁCH khỏi `AI_DEEPSEEK_API_KEY` của AI
  Chatbot) thì câu không kèm khoá Gemini riêng đi DeepSeek trước, lỗi thì Gemini mặc định dự phòng (`canh_bao`) —
  `lib/talpha/ceo-ask-deepseek.ts`. DeepSeek đời mới suy nghĩ: lượt gọi tool phải gửi lại `reasoning_content`.
* **Thị trường trên trang** (04/11/2026): `/admin` → Thị trường thêm nước, sửa tỷ giá, tắt / bật nước.
  Lưu ở bảng `market_overrides` (15/11/2026), PHỦ lên `talpha_rules.json` ở cả dashboard
  (`lib/talpha/market-config.ts`), sync / Sheet / view (`sync/core/market_config.py`) và bot
  (`ops/zalo-alerts/market_config.js`) — ba bản chạy chung `tests/fixtures/market_overrides.json`, sửa
  luật phủ thì sửa cả ba. Shop POS sinh từ `markets` (`talpha.yaml → poscake` không còn ai đọc).
  Trạng thái nước `active` / `upcoming` / `disabled` (trước 16/11/2026: `dang_ban` / `sap_chay` / `da_tat` —
  file cũ `data/thi_truong.json` được `file_import.py` đổi lúc chép vào kho). Chỉ nước `active` được kéo đơn /
  gọi POS; `disabled` giữ lịch sử. Lưu xong
  dashboard và bot tự khởi động lại (pm2; docker nhờ `TALPHA_AUTO_RESTART=1`, tên cũ `TALPHA_TU_KHOI_DONG` vẫn
  nhận); vòng sync đầu giờ tự dựng lại view khi tỷ giá / số chia đổi.
* **Nhân sự trên trang** (23/12/2026): `/admin` → Nhân sự khai người chạy quảng cáo / sale — tên, vai (MKT / Sale), mã ghi trên
  tên camp, tên tài khoản POS, ngày vào, ngày ngừng chạy; người mới, đổi mã, đổi tài khoản không còn phải sửa file luật rồi
  deploy. Lưu MỘT dòng `staff_directory` của `app_documents` (`lib/talpha/staff-store.ts`), PHỦ lên `talpha_rules.json` SAU
  phần phủ thị trường ở ba bản: dashboard (`lib/talpha/staff-directory.ts`), sync / vòng báo cáo / view
  (`sync/core/staff_directory.py`), bot (`ops/zalo-alerts/staff_directory.js`) — chạy chung
  `tests/fixtures/staff_directory.json`, sửa luật phủ thì sửa cả ba. Mã camp chỉ THÊM (mã đang của người khác / trùng mã nước
  không giành); tên POS vào khối `pos_account_names` (khớp NGUYÊN tên, tra trước `pos_marketer_rules`); người chỉ làm Sale thì
  tên họ gắn trên đơn không tính thành số quảng cáo; người đã là marketer trong file luật không gỡ vai được — dừng một người
  bằng ngày "Ngừng chạy từ" (`inactive_from`). Lưu xong dashboard + bot tự khởi động lại như Thị trường
  (`market-config?overrides=1` trả thêm `staff`); số từng người đổi từ vòng báo cáo kế tiếp. Bỏ phần khai của người đang đứng
  tên camp đã tiêu tiền bị chặn (409). Đầu trang liệt kê tên máy chưa nhận ra 30 ngày (`lib/talpha/people-health.ts` thuần +
  `people-health-sources.ts`, route `/api/talpha/people-health`) — cũng là nguồn các cảnh báo "mã người chạy lạ", "tên lạ trên
  đơn", "TKQC đang tiêu tiền mất dấu", "TikTok không có số mới" của agent Hệ thống. Test: `tests/staff-directory.test.cjs`,
  `tests/test_staff_directory.py`, `ops/zalo-alerts/staff_directory.test.js`.
* **Số theo người: MỘT bộ tính** (23/12/2026): chỉ vòng báo cáo (`ops/talpha_reports/report_data.py → _add_orders` +
  `_reassign_cross_market`) gán đơn / tiền ads cho người. Mọi bảng theo người trên dashboard đọc kết quả của nó —
  `monthly_report_tabs` (Tổng quan, Marketing bản giám đốc) hoặc bản số theo nước `market_monthly_reports` qua
  `lib/talpha/market-report-store.ts → personNumbersFromReports` (`/api/talpha/ad-spend` phần "Theo marketer",
  `/api/talpha/marketer-perf`); bản số có thêm `ads_tiktok` từng người và `chuyen_so` (số của người ngừng chạy đã tính cho ai —
  màn in dòng "Camp Thương chạy ở … — đã tính cho …"). **Đừng viết route tự gán người từ kho số**: trước ngày này tab Chi phí
  quảng cáo ghi Sỹ Anh 7,9tr ads trong khi Tổng quan ghi 57,9tr. Hàm TS `attributeOrder` / `posOrderMarketerDisplay` chỉ dựng
  NHÃN người trên từng đơn (Sổ đơn, vận đơn, đối soát) và phải cùng thứ tự với vòng báo cáo. Số trên các bảng này chỉ đổi sau
  lượt vòng báo cáo kế tiếp (phút :20); bản số tháng còn dạng cũ thì màn vẫn chạy, thiếu cột TikTok + dòng ghi chú.
* **Nạp lúc khởi động** (16/11/2026): `rules.ts` (luật gốc + phần phủ `market_overrides` + danh bạ nhân sự `staff_directory`, 23/12/2026) và `getCredential()`
  đọc ĐỒNG BỘ, nên `src/instrumentation.ts → register()` nạp sẵn hai bảng đó BẤT ĐỒNG BỘ một lần
  (`primeStartupData()`, `lib/talpha/startup-data.ts`) trước khi server nhận request — thay cho `execFileSync`
  (`db-sync.ts` + `scripts/sync-query.cjs`, đã xoá) từng chặn event loop. Bot cũng vậy: `bot.js` gọi
  `primeMarketOverrides()` (`market_config.js`, hỏi dashboard bằng `fetch`) rồi mới nạp `bot_main.js`. Module
  đọc luật bị nạp TRƯỚC bước này là chạy bằng luật gốc, thiếu nước nhập trên trang. Bước nạp có hạn 15 giây;
  kho lỗi / chưa lên thì dashboard vẫn mở cửa (luật gốc + khoá `.env.local`) và `startup-recovery.ts` đọc lại
  mỗi 30 giây — thị trường / nhân sự nhập trên trang khác luật đang chạy thì tự khởi động lại.
* **Dữ liệu người dùng nhập nằm trong Postgres** (15/11/2026):
  `app_documents` (sao kê COD, việc đối soát, thanh toán QC, vận đơn, chi phí vận hành — đọc/ghi qua
  `lib/talpha/store.ts`), `market_overrides`, `market_monthly_reports` (số nước × người cho bot, bot
  đọc qua `/api/talpha/market-report`), `users`, `api_credentials`. File cũ (`data/*.json`, `users.json`,
  `.env.khoa.local`) được `sync/core/file_import.py` chép vào MỘT lần ở bước migrate (sổ `file_imports`)
  rồi không ai đọc nữa. Vai chỉ đọc (`/api/query`, "CEO hỏi") bị REVOKE khỏi các bảng này —
  `pg_view.py → PRIVATE_TABLES`; thêm bảng riêng mới thì thêm vào đó. Còn là file: luật gốc
  `config/talpha_rules.json` (git) và chìa nội bộ `data/.internal_token`.
* **Tự xác nhận đơn Việt Nam** (17/12/2026): `sync/talpha/auto_confirm.py` (VPS: `talpha-auto-confirm.timer`, 20 giây/lần, chỉ quét đủ khi có đơn chưa xét;
  Docker KHÔNG chạy — hai nơi cùng ghi một đơn là hỏng) là chỗ DUY NHẤT tự SỬA đơn có sẵn trên POS: đơn landing Mới → địa chỉ chuẩn
  (`sync/core/vn_address.py` — khách gõ cũ / mới / lẫn lộn), sản phẩm + COD học từ đơn Sale đã làm cùng câu combo
  (`auto_confirm_rules.py`), chuyển "Đã xác nhận". Không chắc thì để nguyên cho Sale. Số ở `talpha_rules.json → auto_confirm`.
  Dừng khẩn: `touch data/auto_confirm.off`; POS lưu lệch điều đã gửi thì máy tự tạo file này. Tồn kho POS âm là bình thường.
  Nới 19/12/2026 (Sỹ Anh duyệt): xã mới thắng xã cũ trùng tên khi khách ghi kiểu mới; tên xã trơ nhận khi huyện / tỉnh đứng
  liền sau; chỉ ghi tên xã vẫn nhận; combo học từ 2 đơn mẫu, COD bầu theo nghìn. Sửa luật địa chỉ thì chấm lại trên đơn Sale đã làm.
  Giữ cho Sale gọi trước (23/12/2026, Sỹ Anh duyệt): SĐT từng hoàn (`hold_returned_phone`) và tỉnh hay hoàn (`hold_provinces`) — đơn nằm
  lại ở "Mới", máy gắn thẻ POS "Gọi trước khi gửi" (`call_first_tag`), lý do cụ thể nằm ở journal và sổ `auto_confirm_log.jsonl`.
* **Tin nhắn Pancake** (17/11/2026): tab 💬 Tin nhắn CHỈ ĐỌC hộp thư từ database (`pancake_pages` / `_conversations` /
  `_messages`, migration 0004, bảng riêng); `sync/talpha/pancake_inbox_sync.py` tự kéo 30 phút/lần — `pancake_inbox.sync_every_minutes` (VPS: `talpha-pancake.timer`
  gọi MỖI PHÚT với `--if-due` — chưa tới lượt, không ai bấm thì thoát ngay; Docker: việc `tin_nhan`), giữ 180 ngày —
  `talpha_rules.json → pancake_inbox`. Nút "Tải tin mới" ghi yêu cầu vào `pancake_sync_runs` (migration 0007, cũng là sổ
  lượt kéo); lượt kế tiếp nhận (VPS ≤ 1 phút, Docker ≤ 15 giây). Token Pancake nhiều tài khoản (`TALPHA_PANCAKE_API_TOKEN`,
  `_2` … `_10` — 10 ô từ 30/11/2026, `PANCAKE_TOKEN_SLOTS`; trang chỉ hiện ô đã có khoá + một ô trống kế tiếp); gói cước tính THEO PAGE — page ngoài gói trả mã 121 (lượt kéo thử token sau, rồi bỏ qua page đó); token
  không đọc được page nào thì lưu khoá bị chặn. API tin bắt buộc `customer_id` = mã khách PANCAKE (`customers[].id`, không
  phải mã Facebook); chữ lấy ở `original_message`. Chỉ leader (page nước của team) + giám đốc. Gán người phụ trách + tag nội
  bộ trên dashboard (migration 0005, không đẩy về Pancake); mọi lần gán / gắn ghi `inbox_events` — nguồn cho KPI người dùng.
* **Bot báo cáo gửi qua TELEGRAM** (30/11/2026 — trước là nhóm Zalo bằng nick phụ + zca-js; Sỹ Anh yêu cầu đổi + làm lại
  khuôn tin): `ops/zalo-alerts/` gửi tin ads + vận đơn vào MỘT nhóm Telegram chung của mọi thị trường bằng Telegram Bot API (`telegram.js`, không
  gói ngoài) và trả lời lệnh gõ / nút bấm. **Thư mục, pm2 `talpha-zalo-alerts`, bảng `zalo_*`, route `/api/talpha/zalo*` giữ
  tên cũ** — đừng đổi tên hàng loạt. Cấu hình ở `/admin` → Khoá kết nối → **Telegram (bot)**. Bot dùng CHUNG
  token với bot báo Sale của AI Chatbot (`AI_TELEGRAM_BOT_TOKEN` — Sỹ Anh chốt 30/11/2026; không còn khoá riêng; AI Chatbot
  chỉ gửi tin, nghe lệnh / nút bấm chỉ có bot báo cáo; menu lệnh "/" đặt riêng từng nhóm đã gán nước; nhóm Sale tự có trong
  danh sách nhóm): thêm bot vào nhóm, chọn nhóm nhận báo cáo, gửi thử. Trang ghi yêu cầu (`zalo_requests`), bot `bot_control.js` nhặt qua `/api/talpha/zalo/bot` (chìa nội bộ)
  và ghi trạng thái (`zalo_bot_status`); nhóm nhận tin + trạng thái bot ở `zalo_market_groups`, `zalo_bot_state` (migration
  0003) qua `bot_store.js`; `zalo_session` không còn ai đọc. Bản tin dựng bằng cờ của `tg_text.js` (`B` đậm · `C` chạm-là-chép
  · `X` khối thu gọn · `F` một dòng một ý) — **đừng viết thẳng HTML / markdown trong tin**; Telegram giới hạn 4096 ký tự + 100
  thẻ định dạng mỗi tin. **Mỗi nhóm mỗi ngày MỘT tin, nhiều MÀN** (Sỹ Anh, lần lượt: 30/11/2026 gộp vận đơn vào báo cáo ads, các
  tin trong ngày thành một tin · 01/12/2026 "gộp lại thành 1 nhóm chung cho tất cả các thị trường" · "cập nhật 1h 1 lần" · "mỗi
  ngày nó gửi 1 lần và nó chỉ cập nhật theo giờ" · chốt cách bày: "làm báo cáo ads tổng, vận đơn tổng và các nút về các thị
  trường riêng (trong thị trường riêng lại có các nút nhỏ như vận đơn, chi tiết camp…)"): gửi 08:30, sau đó bot SỬA TẠI CHỖ mỗi
  giờ lúc HH:30 (09:30 → 23:30 — `config.json → dailyReport.capNhatMoiGio`; phút 30 vì số theo nước ghi lúc :20), không có nút
  "Cập nhật". Bấm nút thì CHÍNH tin đó đổi màn, **nút không bao giờ sinh tin thứ hai**: tầng tổng 📊 Ads tổng (màn mở mỗi sáng) ·
  📦 Vận đơn tổng — CHỈ số tổng, không lặp khối từng thị trường ("Đài Loan, Sing các thứ đã có trong các nút rồi") · mỗi thị trường một nút; trong một thị trường 📊 Tổng quan · 📦 Vận đơn (danh sách khách + câu nhắn soạn sẵn) ·
  📋 Camp · 🔥 Đốt tiền · 📅 Hôm qua · ⏰ Theo page · ⬅️ Tổng — `bot_card.js` (lấy số, gửi / sửa / đổi màn) · `daily_form.js` (ba màn
  có khuôn cố định, hàm thuần) · `bot_config.js → cardButtons`. Đừng thêm tin tự gửi theo giờ hay nút gửi tin riêng: thêm màn
  vào tin. **Một NHÓM CHUNG cho mọi thị trường**: trang chỉ chọn MỘT nhóm (dòng `ALL` của `zalo_market_groups`; nước không có
  dòng riêng thì nhận tin ở nhóm chung). Tin và mốc giờ đi theo BẢNG (nhóm + các nước của nhóm — `bot_session.js → boards`,
  khoá = mã nhóm), không theo nước — `bot_slots.js`; lệnh gõ ở nhóm chung ghi tên nước sau lệnh (`/vandon tw` — `commands.js →
  splitMarket`), trả tin rời. Đừng dựng lại bảng chọn nhóm từng nước trên trang. Chi tiết: `docs/TELEGRAM_BOT.md` mục 2, 3 và 7.
  **Thêm NHÓM THỨ HAI — tin theo mốc** (10/12/2026 — Sỹ Anh: "tạo 1 nhóm mới để làm nơi gửi báo cáo vào, tách riêng với nhóm cũ" ·
  "tự động gửi mỗi ngày 3 tin là 8h sáng, 13h30 chiều và 22h đêm"): ô chọn thứ hai trên trang → dòng `MOC` của `zalo_market_groups`;
  tới 08:00 · 13:30 · 22:00 (`config.json → tinTheoMoc.at`) bot gửi vào đó MỘT tin MỚI, in luôn số từng thị trường —
  `bot_digest.js` · `daily_form.js → buildSlotDigest` · `bot_slots.js`. Dưới tin mỗi thị trường một nút ("ở chỗ này làm thêm các nút như giao diện cũ"):
  bấm thì CHÍNH tin đó đổi sang màn của thị trường (đúng các màn + nút nhỏ của tin ngày, số lấy lúc bấm), "⬅️ Tổng" về ĐÚNG bản báo
  cáo của mốc (chữ đã lưu, không lấy số lại); chỉ tin MỚI NHẤT có nút, bot không tự sửa tin này theo giờ, bot không nghe lệnh gõ ở nhóm này. Nhóm chung KHÔNG đổi (luật "đừng thêm tin tự gửi theo giờ"
  vẫn đúng cho nhóm chung — muốn thêm mốc thì thêm ở nhóm thứ hai); một nhóm Telegram chỉ giữ một vai. Chi tiết: cuối mục 3.
* **Chấm công online** (20/11/2026): tab 🕒 Chấm công — MỌI người đăng nhập (kể cả chưa có team: `PERSONAL_TABS`,
  `lib/talpha/personal-tabs.ts`) tự chấm vào / ra (xen kẽ, một ngày nhiều ca), xem lịch tháng; giám đốc xem cả công ty,
  chấm bù, huỷ lần chấm sai. Tính giờ làm (muộn / sớm / vắng) đang TẠM TẮT: `talpha_rules.json → attendance.schedule_enabled`.
  Nơi được chấm (IP mạng văn phòng / điểm văn phòng + bán kính GPS, "một trong hai" hay "cả hai") khai ở
  `/admin` → Chấm công, có nút lấy IP / vị trí hiện tại và "Kiểm tra ngay" cấu hình chưa lưu. Bảng `attendance_settings`
  · `attendance_punches` (migration 0008, sổ chỉ thêm — huỷ chứ không xoá). Phần thuần + test: `attendance-rules.ts`.
  IP đọc từ `X-Real-IP` nginx ghi đè — ai gọi thẳng cổng 3000 tự khai được header này; toạ độ GPS do trình duyệt gửi.
* **Tính biên lợi nhuận** (28/11/2026; từ 23/12/2026 là mục con của 💼 Kế toán, trước là mục 🧮 riêng dưới Chấm công): bảng tính một combo COD trước khi chạy (giá bán theo nước
  quy VNĐ · tiền hàng theo số lượng combo · phí FFM · tỷ lệ giao ước tính · quảng cáo nhập bằng tiền một đơn HOẶC tỉ lệ ads GTC (quảng cáo ÷
  doanh thu giao thành công, 30/11/2026) → biên lợi nhuận, trần quảng cáo, tỷ lệ giao hoà vốn).
  Không đọc kho số. Đơn hoàn = đóng hàng + phí ship đơn hoàn của nước đó, KHÔNG cộng phí ship của đơn giao thành công (Sỹ Anh
  chốt 29/11/2026 — Saudi 5 + 6 = 11 SAR, khớp bảng ước tính D&T). Công thức thuần + test ở `lib/talpha/margin-calc.ts`; số mặc định từng nước từ `markets` + `shipping_fees`,
  nước đang cân nhắc chưa có shop khai ở `talpha_rules.json → margin_calculator.extra_markets` (đang trống: Ả Rập Saudi thành
  shop thật 01/12/2026, bảng phí dời sang `shipping_fees.SA`). Số người dùng gõ
  chỉ nằm ở localStorage trình duyệt. Chỉ giám đốc từ 18/12/2026 (`access-rules.ts` → `DIRECTOR_ONLY_TABS`).
  **Nhật Bản tính theo bảng giá NAZA** (08/12/2026, báo giá Sỹ Anh gửi — `shipping_fees.JP`): bảng phí THEO CÂN (`weight_fees`) — cước tệ
  bậc 0,5 kg theo loại hàng + phí ủy thác thu hộ theo bậc tiền COD, tính cho từng combo (`weightMarketFees()`); đơn hoàn Nhật vẫn mất
  cước + thu hộ, cộng phí từ chối nhận 800¥ (cờ `ship_on_return` / `cod_on_return` của `MarginFees` — nước kho trong nước không bật).
  **Đài Loan + Singapore cũng theo cân** (23/12/2026, sheet báo giá 3PL "VẬN HÀNH CEO" Sỹ Anh chỉ): `weightFeesFromShippingBlock()` nhận ba kiểu
  khối phí — Nhật (bậc 0,5 kg + thu hộ theo bậc), Đài (`channels`: cước theo kênh giao bậc 1 kg + đóng gói hộ 3 tệ, không thu hộ, phụ thu 1% khi COD
  vượt ngưỡng kênh, đảo xa 220 NT$), Singapore (chặng đầu 0,1 kg + chặng cuối + gửi lẻ, thu hộ 4% tối thiểu 8 tệ chỉ đơn giao được, nhập kho hàng
  hoàn 3 tệ). Cước Đài phải bằng `expectedShipFee()`, cước Singapore phải qua `auditFeeLine()` (có test). Mọi nước đang bán đều tự điền phí.
* **Quy chế** (30/11/2026; từ 23/12/2026 nằm TRONG mục 💼 Kế toán — Sỹ Anh: "gộp quy chế vào mục kế toán", trước là mục 📜 riêng
  dưới Chấm công): mỗi văn bản quy chế một mục con của Kế toán, khai `access: "personal"` + `landing: false` (nhân viên thấy mục
  Kế toán nhưng trong đó chỉ có văn bản; vào dashboard vẫn ra màn làm việc của họ). Văn bản đầu "Cơ chế MKT" (`tabs/mkt-policy-tab.tsx`, tab `mkt-policy`) = bản đọc trên
  dashboard của file Word "Cơ chế nhân sự MKT ANTALO T12.2026.docx" Sỹ Anh chốt 30/11/2026 — đổi cơ chế thì sửa CẢ hai. Văn bản,
  không đọc kho số; ai đăng nhập cũng đọc (`PERSONAL_TABS`).
* **Chatbot Sỹ Anh** (22/12/2026, `docs/ai-chatbot/CHATBOT-SY-ANH.md`): thư mục con 💁 của mục 💬 Tin nhắn & Chatbot (trước
  23/12/2026 là nhóm menu riêng) — AI chat THAY Botcake, dùng chung bộ máy
  `lib/ai-chatbot/` với 🧠 AI Chatbot bên dưới (đừng tách thành bộ máy thứ hai). Thêm: chào khách mới (`takeover.ts`), nhắc khách im
  (`followup.ts`), bình luận (`comments.ts`), Hàng chờ sale (`store-sale-queue.ts`), luật chat chung (`settings.house_rules`). Bảng
  `sale_queue` · `ai_bot_followups` · `ai_bot_comments` (migration 0018, `PRIVATE_TABLES`). UI `tabs/chatbot-sy-anh/`, route
  `/api/talpha/ai-chatbot/{sy-anh,queue}`. Ba công tắc chào / nhắc / bình luận mặc định TẮT, bật từng page. Lối bán hàng của Sỹ Anh (luật SELLING, thuyết phục khách do dự,
  chào khi khách chỉ "hi", im khi khách chỉ "ok", luật chat chung, cụm hay bịa) CHỈ chạy ở page bật một trong ba công tắc đó và hội thoại
  không chat theo món (`router.ts → syAnh`; Tuân 26/12/2026: chỗ trùng thì theo nhánh AI theo camp) — page khác chạy luồng của Tuân. Câu CẤM nói trong hồ sơ /
  luật chat không phải căn cứ khi soát câu trả lời (`text.ts → groundingText`) — thêm ô cấm mới thì giữ luật này. Pancake vẫn là
  đường ống: bật Gửi thật cho page nào thì tắt kịch bản Botcake của page đó trước.
* **Cảnh báo rủi ro** (22/12/2026 — Sỹ Anh: "hệ thống Agent tự động cảnh báo tất cả các rủi ro gặp phải trong quá trình kinh doanh,
  tích hợp vào phần thông báo"): mục 🔔 Thông báo (thư mục, ngay sau Báo cáo — không đặt đầu menu vì mục đầu là trang mở ra khi vào
  `/talpha`) → tab `risk-alerts`, chỉ giám đốc. 7 agent ở `lib/talpha/risk/agents/` (hệ thống · quảng cáo · đơn hàng · giao hàng · tiền
  COD · tồn kho · lợi nhuận) là HÀM THUẦN trên JSON của chính các route dashboard — **agent không tự tính lại số bán / số giao**, muốn
  thêm rủi ro thì đọc thêm route (`risk/sources-plan.ts`) rồi thêm luật vào agent + test (`tests/risk-alerts.test.cjs`). Cảnh báo
  xử lý ở trang Quản trị ghi `tab: "admin:<slug>"` (vd `admin:staff`) — màn tự dựng nút "Quản trị → …" (23/12/2026). Ngưỡng ở
  `talpha_rules.json → risk_alerts` (mặc định + ý nghĩa: `risk/config.ts`). Lượt quét (`risk/engine.ts`) gọi 2 route một lúc — gọi cả
  ~40 route cùng lúc làm cạn pool Postgres, các màn khác chờ kết nối tới hết hạn (đo 22/12/2026). Sổ: `risk_alerts` · `risk_alert_runs`
  (migration 0019, `PRIVATE_TABLES`); khoá cảnh báo đứng yên qua các lượt, hết thấy thì tự đóng (agent thiếu nguồn thì giữ nguyên).
  Lịch: VPS `talpha-risk.timer` phút :45 → `ops/deploy/risk-scan.sh`; Docker việc `canh_bao`. Chưa gửi Telegram — chỉ hiện trên dashboard.
* **Quân sư** (22/12/2026 — Sỹ Anh: "làm quân sư… đưa ra các định hướng, kế hoạch phát triển, nhiệm vụ hằng ngày để tham khảo"): mục 📒 Sổ tay
  quản lí (thư mục, ngay sau Thông báo; từ 23/12/2026 gồm cả Hỏi AI) → "Quân sư AI", tab `advisor`, chỉ giám đốc. Mỗi sáng 07:50 (VPS `talpha-advisor.timer` → `ops/deploy/advisor-brief.sh`; Docker việc `quan_su`)
  `lib/talpha/advisor/engine.ts` đọc số các màn (tập con nguồn của bộ cảnh báo, `loadSources(…, only)`) + cảnh báo đang mở → bản tóm
  (`digest.ts`, thuần, KHÔNG có tên khách / SĐT) → DeepSeek bằng khoá của Hỏi AI (`ASK_AI_DEEPSEEK_API_KEY`, `llm.ts`) → làm sạch theo
  khuôn (`brief.ts → normalizeBrief`) → bảng `advisor_briefs` (migration 0020, `PRIVATE_TABLES`; giữ cả bản tóm đã đưa AI để soát).
  AI lỗi / chưa có khoá thì ghi bản dự phòng dựng bằng luật (`ruleBrief`) kèm lý do — màn không bao giờ trống. Là ý kiến THAM KHẢO.
  Test `tests/advisor.test.cjs`.
  **Soát số lúc ĐỌC** (23/12/2026 — Sỹ Anh: "con số nào AI viết mà không có trong số gốc thì đánh dấu ngay trên màn"): route trả kèm `check` =
  `advisor/verify.ts → checkBrief(bản, bản tóm đã đưa AI)` — thuần, không lưu, nên bản cũ cũng được soát và sửa luật soát không phải lập lại
  bản. Số không có trong bản tóm → tô cam (AI tự đề / tự tính); số chép đúng nhưng gắn kỳ khác ("33,4 triệu/ngày" trong khi là TỔNG 7 ngày)
  → tô đỏ; lý do ghi ở khung soát số đầu bản. Máy KHÔNG bắt được: số đúng gắn nhầm nước / nhầm sản phẩm, số tự đề trùng một số có thật, số
  đếm ≤ 10 — khung trên màn nói rõ điều đó, đừng đổi câu chữ thành "đã soát đúng". Bản dự phòng dựng bằng luật không soát (`check: null`).
  Sửa luật khớp thì chạy lại trên các bản AI THẬT trong `advisor_briefs` (`content` + `digest`), không chỉ chạy test.
  **Mỗi nhóm số trong bản tóm phải nói KỲ ngay ở tên khoá** (`bay_ngay`, `san_pham_7_ngay`, `nguoi_chay_7_ngay`, `thang`; ngày cụ thể ở
  `ky`, lấy từ `risk/sources-plan.ts → sourceWindows`) và phần trăm AI hay nhắc thì tính sẵn (`thay_doi_doanh_so`) — 23/12/2026 bản AI thật
  đầu tiên viết doanh số 7 ngày của một mã thành "mỗi ngày" vì khoá `san_pham` không ghi kỳ. **AI không tự đổi đơn vị, không tự tính**:
  bản đưa cho AI đã viết sẵn tiền bằng chữ ("469,7 triệu", "1,74 tỷ") và tỷ lệ bằng % (`brief.ts → digestForAi`; đưa số đồng trần thì 2
  trong 3 lượt thử AI viết "1,744 triệu") — thêm ô tiền / tỷ lệ vào bản tóm thì khai tên khoá ở đó; sổ vẫn lưu số. Mã nước AI lỡ viết
  trong câu chữ được đổi thành tên nước sau khi AI trả lời (`spellOutMarkets`), không trông vào lời nhắc.
* **Agent kế toán** (23/12/2026 — Sỹ Anh: "1 Agent độc lập đi phân tích, tìm lỗi và báo cho tao về phần kế toán"): 📒 Sổ tay quản lí → tab
  `accounting-audit`, chỉ giám đốc. Mỗi sáng 08:05 (VPS `talpha-accounting.timer` → `ops/deploy/accounting-audit.sh`; Docker việc `ke_toan`)
  `lib/talpha/accounting-audit/engine.ts` đọc JSON các màn Kế toán + Sổ đơn → `audit.ts` (THUẦN, có test) soát. CHỈ ĐỌC sổ kế toán. Lỗi do
  luật tìm ra; AI chỉ viết đoạn tóm tắt, có số không nằm trong danh sách lỗi thì bỏ cả đoạn (`summary.ts`). Bằng chứng chỉ ghi mã đơn, KHÔNG
  tên khách / SĐT. Ngưỡng ở `talpha_rules.json → accounting_audit`; sổ là dòng `accounting_audit` của `app_documents`; dấu "đã xử lý" gắn theo
  câu lỗi nên số đổi thì lỗi hiện lại. Ở Thông báo chỉ có MỘT dòng (agent `accounting`, `risk/store.ts → publishExternal`).
* **Agent chốt đơn** (30/12/2026 — Sỹ Anh: "1 Agent độc lập… vai chuyên gia mkt sale chốt đơn để đọc toàn bộ lịch sử chat bot Sỹ Anh chat
  và đề xuất tối ưu thêm để nâng cao tỉ lệ chốt đơn"): 📒 Sổ tay quản lí → tab `closing-coach`, chỉ giám đốc. Mỗi sáng 08:20 (VPS
  `talpha-closing-coach.timer` → `ops/deploy/closing-coach.sh`; Docker việc `chot_don`) `lib/talpha/closing-coach/engine.ts`: `load.ts` đọc
  mọi hội thoại có dòng trong `ai_bot_runs` (tin đầy đủ ở `pancake_messages`, che SĐT / email ngay lúc đọc) + dấu hiệu có đơn (SĐT khách nhắn
  khớp `sale_order.bill_phone_number`, `ai_pos_fills`, tên khách + page) → `analyze.ts` (THUẦN, có test) chấm kết cục, chỗ rớt, phễu → AI
  (DeepSeek, khoá Hỏi AI) đọc từng lô hội thoại ghi chú vì sao rớt, rồi gom thành bản đề xuất (`report.ts`). CHỈ ĐỌC: không nhắn khách,
  không sửa kịch bản / luật chat. **Số trên màn do máy đếm, AI không được tự đếm**: câu có tỷ lệ % lạ bị bỏ, mã dẫn chứng phải là mã một hội thoại đã
  đọc. Câu trích, câu "nên nói", câu mẫu giữ nguyên như AI viết — Sỹ Anh bảo bỏ khâu máy soát 31/12/2026, đừng thêm lại. Ghi chú từng hội
  thoại nhớ theo mã băm (`notes`) nên lượt sau chỉ đọc hội thoại mới / đổi — lượt đầu ~200 hội thoại mất 5–6 phút, màn gọi `wait: false` rồi
  hỏi lại. Mọi chỗ cắt chữ trước khi đưa AI qua `wellFormed` (cắt đôi một emoji làm DeepSeek trả 400 cho cả lô — đo 30/12/2026). Sổ là
  dòng `closing_coach` của `app_documents`; "đã áp dụng" được đưa lại cho AI ở lượt sau. Ngưỡng ở `talpha_rules.json → closing_coach`.
  Test `tests/closing-coach.test.cjs`. Sửa lời nhắc thì chạy lại trên hội thoại THẬT, không chỉ chạy test.
* **Bộ canh gác + agent sửa lỗi** (22/12/2026 — Sỹ Anh: "hệ thống agent độc lập tự động kiểm soát lỗi và fix lỗi toàn bộ hệ thống"; `ops/guardian/README.md`):
  VPS `talpha-guardian.timer` 5 phút/lượt chạy `ops/guardian/guardian.py` — soát dịch vụ, dashboard, bot, việc nền + lịch, vòng báo cáo, độ
  tươi số, lỗi lặp trong nhật ký, route API chính; TỰ SỬA lỗi vận hành bằng thao tác lặp lại vô hại (`fixes.py`), 2 lần chưa hết thì xếp hàng
  cho agent AI trên máy Mac (`AGENT_PROMPT.md`, tác vụ định kỳ `antalo-agent-sua-loi`) — agent sửa code ở nhánh `guardian/fix-*`, **chờ Sỹ Anh
  duyệt mới deploy**. Thông báo ghi thẳng vào `risk_alerts` với agent `guardian`, tiêu đề "Cập nhật hệ thống: …" (`board.py` ↔
  `risk/types.ts → EXTERNAL_AGENTS`); Telegram là tuỳ chọn. Sổ ở `data/guardian/` (ngoài git). Docker không chạy.
* **Bản cập nhật hệ thống** (28/12/2026 — Sỹ Anh: "thay đổi kiểu như các bản vá cập nhật hệ thống giống với android, ios"): tab
  `system-updates` mở đầu bằng ghi chú phát hành (`tabs/system-updates-tab.tsx`); màn sự cố của bộ canh gác thành màn thứ hai "Sự cố & tự
  sửa". Mỗi lượt deploy THÀNH CÔNG là một bản (số bản năm.tháng.ngày[.lần]); `ops/releases/record.py` ghi sổ `data/releases/` (file, ngoài
  git) — `start` trước khi kéo code, `finish` sau khi chuyển bản (gọi trong `vps-setup.sh`, `vps-deploy.sh`); lượt cài chết dở thành bản
  "cài hỏng"; lần đầu dựng lại bản cũ từ `git reflog`. Sổ chỉ lưu commit thô, xếp loại lúc ĐỌC ở `lib/talpha/releases/notes.ts` (thuần,
  test `tests/system-releases.test.cjs`, `tests/test_releases_record.py`) → `/api/talpha/system-releases`. **Dòng đầu commit là câu người
  dùng đọc trên màn này** — viết "Mảng: việc gì" bằng tiếng Việt. Máy đoán loại theo câu chữ; muốn chắc thì thêm dòng cuối commit
  `Loai: tinh-nang | giao-dien | ban-va | he-thong | so-lieu`; bản vá thay cho một thay đổi sai thì thêm `Sua-cho: <mã commit sai>` (màn
  nối hai đầu: "thay cho thay đổi ở bản …" / "bị sai, đã vá ở bản …").
* **Agent tự vá lỗi + tự build tính năng** (28/12/2026 — Sỹ Anh: "1 agent độc lập tự động vá các lỗi hệ thống và tự động build thêm
  các tính năng hữu ích" · "cả 2 đều phải tao duyệt mới đẩy lên"): tác vụ định kỳ `antalo-agent-va-loi-va-build` chạy mỗi đêm trên máy
  Mac theo `ops/agent/BUILDER_PROMPT.md` — tự đọc nhật ký lỗi máy chủ, chạy phép thử, đọc lại code mới; vá (tối đa 2 / đêm) và build tính
  năng có căn cứ (tối đa 1 / đêm) ở nhánh `agent/va-*` / `agent/tn-*`, KHÔNG push, KHÔNG deploy. Mỗi nhánh một dòng trong sổ
  `ops/agent/proposals.py` (`data/agent/proposals.json`, ngoài git; đủ 5 đề xuất đang chờ thì agent ngừng làm thêm) → mục "Agent làm sẵn,
  chờ mày duyệt" đầu tab `system-updates` (`lib/talpha/releases/proposals.ts` thuần, `/api/talpha/system-releases → proposals`). Lời
  duyệt là câu "duyệt agent/<tên>" Sỹ Anh nói trong Claude — thẻ chỉ có nút CHÉP câu đó; **đừng thêm nút duyệt gọi API**. Vùng cấm của
  agent (luật tính số, ghi đơn POS, kho số, khoá, phân quyền, script deploy) ghi trong file hướng dẫn. Test `tests/test_agent_proposals.py`.
* **AI Chatbot** (25/11/2026, `docs/ai-chatbot/` — đọc ARCHITECTURE.md trước khi sửa): AI trả lời tin nhắn Pancake mà luật
  POS không xử lý, chỉ khi có dữ liệu (Knowledge Base). Code `dashboard-ui/src/lib/ai-chatbot/` (`router.ts` thuần, test
  `tests/ai-chatbot-*.test.cjs`; `npm run test:ai-pg` cần Postgres), bảng `ai_*` (migration 0009, `PRIVATE_TABLES`), luật
  `talpha_rules.json → ai_chatbot`, Kiến thức = sản phẩm POS + file "Trả lời nhanh" Pancake tải lên (`kb-quick-replies.ts`,
  source_ref "pancake_qr:") + mục tự học từ tin mẫu phía page trong `pancake_messages` (`kb-chat.ts`, source_ref "pancake_chat:"; 28/11/2026), worker chạy TRONG tiến trình dashboard (`instrumentation.ts`, tắt: `TALPHA_AI_WORKER=0`).
  Chỉ Public API chính thức của Pancake + token PAGE đọc có sẵn — **không gọi `generate_page_access_token`** (giết token bot
  AI Sale cũ đang gửi thật trên VPS). Mặc định tắt + shadow; đừng bật cùng page với bot AI Sale cũ.
  **Cài đặt theo page** (29/11/2026, migration 0011): chỉ page ĐÃ CHỌN (`ai_bot_pages.selected`) mới hiện + mới được AI xét — page
  chưa chọn bỏ qua; mỗi page có cài đặt riêng (`ai_bot_pages.settings`, `page-settings.ts → applyPageSettings`: chế độ, giọng, giờ
  làm việc, câu báo chuyển Sale, chủ đề cấm, luật ảnh), ảnh (`ai_kb_images`, gửi qua `upload_contents` + `content_ids`), bộ câu hỏi
  mẫu (`ai_test_cases`), sao chép từ page khác. Nước của page tự gán theo tên camp; camp lệch quy ước thì chọn TAY ở Cài đặt → Kết nối → Nước
  (`pancake_pages.market_override`, migration 0015 — thắng luật tự gán, `save_page()` của vòng kéo hộp thư không đè; 30/11/2026). Sổ luật POS đã bỏ (migration tắt hết luật). Tab: `tabs/ai-chatbot/ai-knowledge-tab.tsx`
  + `pages/*`, route `/api/talpha/ai-chatbot/{pages,images,tests}`, lib `admin-pages.ts`, `router-support.ts`. Mọi tin gửi khách (câu trả
  lời, ảnh, câu báo chuyển Sale) phải qua bước soát lại ngay trước khi gửi + outbox riêng từng loại.
  **AI tự lên đơn** (29/11/2026, migration 0012, mặc định TẮT — bật từng page): khách chốt đơn → AI hỏi tên / SĐT / địa chỉ, soát theo nước
  (`talpha_rules.json → ai_chatbot.order_countries`), đọc lại, khách xác nhận → tạo đơn POS trạng thái "Mới" MỘT lần (`order-rules.ts` thuần ·
  `order-flow.ts` · `order-step.ts` · `pos-orders.ts`, bảng riêng `ai_order_drafts`). Ba thứ KHÔNG qua AI: SĐT (code lấy, AI thấy "[sđt]"),
  tiền (giá POS × số lượng; giá combo CHỈ theo bảng giá theo số lượng khai ở cài đặt page — `orders.products[].tiers`), khối đơn đọc lại
  cho khách (code dựng — `orderSummary`). Khách "ok" chỉ thành đơn khi tin page ngay trước là đúng bản đọc lại đã gửi thật và đơn chưa đổi;
  mỗi hội thoại AI lên MỘT đơn (đặt tiếp trong `orders.reorder_block_hours` giờ → Sale). Tiền gửi POS × `posMoneyDivisor()`;
  chế độ thử / Chạy thử không bao giờ tạo đơn POS. Tạo đơn trên POS thật chưa được đo — sửa `pos-orders.ts` thì thử trên hội thoại thử.
  Page CHƯA cấu hình xong sản phẩm (chưa chọn / chưa đặt tên gọi / chưa có giá cho số lượng khách đặt) → AI vẫn hỏi + soát thông tin
  khách, khách xác nhận xong thì gửi Sale qua Telegram đủ thông tin kèm NOTE để lên đơn TAY (`order_manual`) — không tạo đơn POS.
  **Khách hẹn mua sau** (21/12/2026, migration 0021, tab 🧠 → Khách hẹn): khách hẹn tháng sau mới mua → router ghi `ai_reservations` (chưa có SĐT cũng ghi, AI cố xin SĐT)
  (SĐT code lấy, tên / địa chỉ / số lượng / ngày AI tóm vào `later_order`), Sale lên đơn đúng ngày rồi xoá (xoá hẳn) — `router-support.ts → reservationFor`.
  **Chăm khách** (22/12/2026, migration 0023 + 0024, tab 🧠 → Chăm khách): page nhắn cuối rồi khách im (khách nhắn từ 2 lượt — hỏi một lần thì bỏ qua) → AI chấm
  tỷ lệ chốt 0–100; nút xoá xoá hẳn dòng (nhớ lúc xoá ở `ai_bot_conversation_state.nurture_dismissed_at`); đủ điểm thì 3 tin theo giờ
  của khách (chào buổi tối tầm ăn tối xong · chúc buổi sáng + chào hàng · sáng hôm sau nữa) — `nurture.ts` thuần + `nurture-run.ts`, bảng `ai_nurture`, luật
  `ai_chatbot.nurture`. Chỉ trong khung 24 giờ của Facebook (khách từ quảng cáo tới 7 ngày); bật Tắt / Thử / Gửi thật theo page. Đọc Pancake có trần
  mỗi page mỗi vòng (`max_reads_per_scan`) — đọc dồn là 429, mà job trả lời khách dùng chung giới hạn.
  **Tin nhắc chờ thông tin** (24/12/2026, Tuân): page vừa xin khách thông tin đặt hàng / hỏi chốt mà khách im (AI chấm `waiting`, từ
  `chase_min_score` 40 điểm, kể cả khách mới nhắn một lượt "1 set po") → nhắn 15 phút · 2 giờ · 8 giờ sau tin cuối của page (`chase_minutes`) và
  23h45 · 47h45 sau tin cuối của KHÁCH (`chase_after_customer_minutes`, 25/12/2026), đúng mốc kể cả ban đêm (`chase_hours` null — Tuân 25/12: "sao
  thực tế nó k đúng yc vậy"); mốc đã qua thì gửi bù MỘT tin; chỉ lần im trong 24 giờ. Dưới `min_score` / khách một lượt: chỉ tin nhắc. Tin nhắc và
  tin chào tối / sáng là HAI LUỒNG RIÊNG (không lùi / bỏ tin chào; hai tin sát nhau thì chờ `min_gap_minutes`); mỗi tin nhắc một ý, AI thấy tin đã gửi.
  **Điền đơn POS tạo từ chat** (22/12/2026, migration 0025, Cài đặt theo page → Tắt / Thử / Ghi thật): khách gõ SĐT → POS tự tạo đơn "Mới" chỉ tên + SĐT;
  vòng quét đọc hội thoại, AI tách địa chỉ, ghi vào đơn địa chỉ + tỉnh / quận / khu + ghi chú + người nhận + Marketer (`pke_mkter` — trường
  `marketer` POS bỏ qua). Nơi THỨ HAI tự sửa đơn có sẵn trên POS (sau `auto_confirm.py`), phạm vi hẹp: chỉ đơn chat còn "Mới", chưa có hàng / địa
  chỉ; KHÔNG đụng sản phẩm, tiền, trạng thái; đọc lại đơn trước + sau khi ghi. `pos-fill.ts` thuần + `pos-fill-run.ts`, bảng `ai_pos_fills`, luật `ai_chatbot.pos_fill`.
  Nước bật `order_countries[*].infer_province` (UAE, 24/12/2026): khách không ghi emirate mà khu chỉ thuộc MỘT emirate ("Mudon" → Dubai) thì
  bước điền đơn dùng emirate AI suy, nhật ký ghi "máy suy … Sale soát lại"; khu trùng tên nhiều nơi thì vẫn chờ. AI lên đơn / hỏi khách không đổi.
  **Tra địa chỉ rồi hỏi khách** (25/12/2026, Tuân: "tôi cần chatbot tra được địa chỉ như thế, nếu đoán thì confirm lại với khách"): nước khai
  `order_countries[*].lookup_country` (UAE + UAE LDP) — khách gõ địa chỉ thiếu emirate / khu hoặc sai chính tả ("Camila 1 house 170") → AI xin
  tra, máy hỏi bản đồ OpenStreetMap (CHỈ tên nơi — `address-lookup.ts`, luật `ai_chatbot.address_lookup`), AI đọc lại một dòng và hỏi khách
  đúng chưa; nhiều nơi thì hỏi khách chọn. AI tự nhớ địa danh thì sai — đừng bỏ bước tra. Khách xác nhận → điền đơn nhận phần shop bổ sung.
  Địa chỉ thiếu phần nào thì AI nói rõ "địa chỉ còn thiếu <tên phần>" (Tuân 25/12 — tên phần = `order_countries[*].labels`); một nơi / nhiều
  nơi và khách đã có số nhà chưa là MÁY quyết (`distinctPlaces`, `hasHouseNumber`), không để AI tự nhận.
  **Mã bưu chính tự tra** (29/11/2026, migration 0014): nước khai `order_countries[*].postal_lookup` (JP) thì khách không phải gõ mã —
  `postal.ts` (thuần) khớp địa chỉ với bảng `postal_codes` (file chính thức Japan Post, dashboard tự tải + làm mới theo
  `ai_chatbot.postal_sources`; bưu điện đổi đường dẫn thì sửa ở đó), gõ sai nhẹ tên khu thì đề xuất và hỏi một lần.
  **Ảnh** (29/11/2026, migration 0013): ảnh sản phẩm chưa gắn mục = ảnh chung của page, chỉ gửi khi khách xin xem ảnh
  (`image_request_keywords`, `image-step.ts`); "Học từ tin nhắn" tải cả ảnh trong tin chào hàng của page về tab Ảnh (`kb-chat-images.ts`).
  **Đọc ảnh khách gửi** (31/12/2026, migration 0028, Tuân: "chatbot k đọc được ảnh … làm sao để đọc được là được" — khách gửi hoá đơn 7-11
  để báo cửa hàng nhận hàng): ảnh khách gửi trong `ai_chatbot.vision.max_age_hours` giờ được `deepseek-flash` tả + chép NGUYÊN chữ trong ảnh
  (gọi kèm `thinking: disabled` — để model tự suy nghĩ thì 38 giây; tắt thì ~1 giây / ảnh), nhớ ở `ai_image_reads` (mỗi tin MỘT lần,
  `PRIVATE_TABLES`). Chữ đó nằm ở `ChatMessage.imageText`: CHỈ lời nhắc AI (context.ts, order-prompts.ts, nurture.ts) + nhật ký / tin báo Sale
  đọc — luật từ khoá, tách SĐT bằng code vẫn chỉ đọc `text` (ảnh có chữ "certificate" không kích gửi giấy chứng nhận); chủ đề cấm + soát lệnh
  lạ (injection) + soát căn cứ số thì CÓ đọc chữ trong ảnh. Router chỉ gọi model nhìn ảnh SAU các chốt Sale, đọc cả ảnh CHƯA đọc ở lượt trước — khách gửi ảnh rồi nhắn "địa chỉ đó" (`chat.readImages`, bước "image_read"
  — hội thoại Sale đang giữ không tốn tiền đọc ảnh), bước đọc lại trước khi gửi chỉ lấy chữ đã lưu; điền đơn POS đọc ảnh mới
  (`fetchConversation(…, { images: "read" })`). Một lần gọi, hạn 8 giây, không thử lại trong lượt; lỗi tạm → thử lại sau `retry_minutes`, lỗi
  4xx → `hard_error_retry_minutes`; ảnh lớn thu nhỏ bằng sharp. Lượt CHỈ ảnh: không có gì để trả lời thì chuyển Sale (`non_text`), ảnh không
  bao giờ được tính là khách "ok" xác nhận đơn; điền đơn POS lấy địa chỉ từ ảnh thì ghi chú "Sale soát lại" vào đơn. `image-read.ts`
  thuần + `image-read-run.ts`, test `tests/ai-chatbot-image-read.test.cjs`.
  **Trả lời ngay, không chờ** (31/12/2026, Tuân: "muốn chatbot k delay nữa"): `debounce_seconds`, `reply_jitter_seconds`,
  `greeting_wait_seconds`, `pos_grace_seconds` = 0. Còn đúng MỘT chờ: `ad_marker_wait_seconds` (3 giây) cho tin ĐẦU của khách ở page chat theo
  camp khi Pancake chưa gắn mã quảng cáo — không chờ thì AI chọn nhầm sản phẩm. Hệ quả đã biết: khách tách một câu thành nhiều tin có thể
  được trả lời phần đầu; page còn bật kịch bản Botcake thì có thể chào hai lần.
  **Soát địa chỉ Đài Loan KHÔNG cần mạng** (31/12/2026, Tuân: "tải toàn bộ dữ liệu hành chính về db rồi check"): `address_lookup.offline_countries`
  (`tw`) → `postal-store.ts → createListLookup()` khớp với 368 quận / huyện của file chính thức Chunghwa Post (`postal_sources.TW`, format
  `tw_county`, cùng bảng `postal_codes`, tự tải như Nhật) bằng `tw-address.ts` (thuần: chữ Hán giản / phồn, pinyin, Wade-Giles gần đúng → ghi
  "khớp gần đúng" để AI hỏi lại khách). CHỈ tới cấp quận: file đường ↔ quận của bưu điện chỉ có trong bộ cài RAR, danh sách cửa hàng 7-11 /
  FamilyMart không có bản chính thức. Khách nhận ở cửa hàng (`order_countries.TW.pickup_pattern`, xét cả chữ đọc từ ảnh) → không soát địa
  chỉ nhà, không đòi số nhà. Số nhà Đài nhận "No. 12" / "12號" (`house_number_pattern`). Test `tests/ai-chatbot-tw-address.test.cjs`
  (fixture = file thật `tests/fixtures/tw_county.xml`).
* **Người dùng thấy và tự chạy cập nhật số** (15/11/2026): đèn "Cập nhật lúc…" + nút "Cập nhật ngay" trên
  thanh đầu (`components/talpha/refresh-status.tsx` ↔ `/api/talpha/refresh`). Lịch Docker ghi mỗi lượt vào
  `job_runs` và nhặt yêu cầu ở `refresh_requests` (`sync/core/job_log.py`). Thêm việc nền mới thì chạy qua
  `run_and_log()` của `ops/docker/scheduler.py` để nó hiện lên đèn.
  **Máy chủ VPS (28/11/2026):** lịch Docker không chạy ở đó — `talpha-refresh.timer` (dựng trong `ops/deploy/vps-setup.sh`)
  gọi `ops/deploy/refresh_request.py` mỗi 20 giây: có yêu cầu thì `systemctl start talpha-sync` rồi `talpha-report`, ghi
  `job_runs`. Trước đó (16–28/11) nút trên máy chủ không ai nhận, quay "Đang cập nhật…" tới 6 tiếng — dashboard tưởng có lịch
  vì `job_runs` còn dòng cũ chép từ bản Docker. Yêu cầu chờ quá 3 phút không ai nhận thì `getRefreshStatus()` đóng lại và báo rõ;
  giờ kéo số lấy cái mới hơn giữa `job_runs` và `sale_order.sync_time` (lượt mỗi giờ của systemd không ghi `job_runs`).

## Nguyên tắc cứng — vi phạm là số sai hoặc mất dữ liệu

* **Rule nghiệp vụ khai ở `config/talpha_rules.json`, KHÔNG gõ vào code.** Tỷ giá, số
  chia tiền POS, tên marketer, phí 3PL, giá vốn, ngưỡng ROAS đều ở đó. Phía TypeScript đọc
  qua `lib/talpha/rules.ts`; phía Python qua `ops/talpha_reports/talpha_rules.py`.
* **Đường dẫn cấu hình hỏi `lib/talpha/config-path.ts`**, đừng tự ghép `process.cwd()`.
* **Số chia tiền POS không phải lúc nào cũng 100.** Shop Đài lưu nguyên TWD nên chia 1;
  Singapore và UAE chia 100 (đã đo trên đơn thật). Dùng `posMoneyDivisor()`, đừng gõ `/100`.
* **Chi phí quảng cáo đã là VND.** Không quy đổi thêm lần nào.
* **Đơn có mã quảng cáo tính cho CHỦ CAMP; tag POS chỉ dùng khi đơn không có mã** (Sỹ Anh duyệt 23/12/2026). Tag POS là tên
  người thao tác đơn (sale chốt), không phải người chạy quảng cáo. Thứ tự: mã quảng cáo / UTM → tag POS → camp nối theo tên
  page → "(không gán)". Tháng đã chốt không tự dựng lại theo luật mới. Chỉ vòng báo cáo gán người — xem "Số theo người".
* **Kho số: không tự chạy DELETE / DROP / TRUNCATE lên bảng dữ liệu.** Sync ghi `<bảng>_raw` CHỈ THÊM, bảng
  sạch dựng lại từ raw trong MỘT transaction (`sync/core/pg_writer.py`) — fetch hỏng thì bảng cũ còn
  nguyên. Pattern drop-trước-khi-fetch bị CẤM (đã mất trắng dữ liệu ngày 06/07 vì nó).
* **Postgres khác BigQuery ở chỗ ra số sai mà không báo lỗi**: chia hai số nguyên là chia nguyên (dùng
  `safe_divide`), `GROUP BY tên` ưu tiên cột gốc, tên cột không trong nháy bị hạ chữ thường, nháy kép là
  tên cột chứ không phải chuỗi. Bảng dịch đủ: `docs/POSTGRES.md`.
* **Chỉ có MỘT engine sync**: `sync/talpha/talpha_sync.py`. Đừng chép bản thứ hai sang
  runtime — trước đây có hai bản cùng ghi một bộ bảng mỗi giờ và đè lẫn nhau.
* **Chỉ có MỘT file pm2**: `ops/pm2/ecosystem.vps.config.js`.
* **Không commit** `.env`, `bigquery_key.json`, `data/`, `config/manual_data/`.
* **Nhiều phiên Claude có thể sửa cùng thư mục cùng lúc.** Chỉ `git add` đúng file mình sửa,
  xem `git status` trước khi commit, đừng `git add -A`.

## Quy ước giao diện

* **Menu ba tầng: mục → thư mục con → tab** (23/12/2026 — Sỹ Anh gộp menu: Sổ tay quản lí + Hỏi AI; Tin nhắn + Chatbot Sỹ Anh +
  AI Chatbot thành mục 💬 Tin nhắn & Chatbot "tách thành 3 thư mục con"; Quy chế vào Kế toán). Khai ở `lib/talpha/nav-config.ts`:
  mục có thư mục con dựng bằng `sectioned({ sections: […] })` — `tabs` của mục vẫn là danh sách phẳng nên luật quyền, đường dẫn,
  trang Phân quyền không đổi; khung trang (`dashboard-shell.tsx`) vẽ hàng thư mục con rồi hàng tab của thư mục đang mở. Mã tab +
  đường dẫn `/talpha/<slug>` KHÔNG đổi khi dời tab giữa các mục. Trang mở đầu = tab đầu tiên người đó thấy, bỏ qua tab
  `landing: false` (`landingTabId`). Test `tests/nav-config.test.cjs`.

* **Ô chọn (dropdown) luôn có ô tìm kiếm** (29/11/2026 — user): dùng `components/ui/searchable-select.tsx` (gõ không dấu, ↑ ↓
  Enter, chọn nhiều / tạo mới được), KHÔNG dùng `<select>` trần. Chưa đổi hết cả dashboard — **sửa tới màn / component nào thì đổi
  `<select>` của chỗ đó luôn** (đã đổi: tab Tin nhắn, 🧠 AI Chatbot → Cài đặt theo page + Cài đặt chung).

## Chẩn đoán số sai

Không bao giờ so Google Sheet với kho số — cùng nguồn nên cùng sai. Đối chiếu thẳng:

```bash
# Token Meta còn sống không, TKQC nào đọc được
python3 ops/talpha_reports/check_meta_token.py

# Sync lần gần nhất
ssh root@139.180.131.21 'journalctl -u talpha-sync -n 40 --no-pager'

# Vòng ghi Sheet lần gần nhất
ssh root@139.180.131.21 'tail -40 /root/talpha_reports/daily_$(date +%Y%m%d).log'
```

`/api/talpha/sync-health` trả tên TKQC / shop đọc lỗi của vòng gần nhất (`fetch_errors`).

Sheet lệch dashboard **là cố hữu** ở những màn còn tự tính từ kho số: sync theo giờ vs gọi
live, gom đơn theo giờ VN vs timezone từng TKQC. Đừng "fix cho khớp" từng ngày.

## Tài liệu

| File | Nội dung |
|:--|:--|
| `DASHBOARD_MAP.md` | Bản đồ nghiệp vụ — đọc trước tiên |
| `docs/TALPHA_METRIC_RULES.md` | Source of truth về công thức chỉ số |
| `docs/DEPLOY_VPS.md` | Dựng và cập nhật máy chủ |
| `docs/COD_RECONCILIATION.md` | Nghiệp vụ đối soát COD |
| `docs/CAMPAIGN_NAMING.md` | Quy ước đặt tên campaign (quyết định gán marketer) |
| `ops/pm2/README.md` | pm2 và systemd timer |
| `ops/talpha_reports/README.md` | Đường ống báo cáo Google Sheets |
| `docs/POSTGRES.md` | Kho số Postgres, chạy bằng docker compose, bảng dịch SQL BigQuery → Postgres |
| `docs/TELEGRAM_BOT.md` | Bot báo cáo Telegram (trước là bot Zalo): lịch gửi, khuôn tin, nguồn số từng tin, đính chính khi số chưa đủ, vận hành |
