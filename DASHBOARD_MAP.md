# TALPHA — Bản đồ nghiệp vụ

Một tài liệu, đọc từ trên xuống là hiểu tiền đi đường nào và số hiện trên màn hình
đến từ đâu. Viết lại 11/09/2026 theo đúng code đang chạy.

Rule chỉ số (công thức doanh thu, tỷ giá, số chia): `docs/TALPHA_METRIC_RULES.md`.
Cách vận hành máy chủ: `docs/DEPLOY_VPS.md`.

> **Kho số là Postgres từ 04/11/2026** (nhánh `kho-postgres`, bỏ hẳn BigQuery) — bảng ở `db/migrations/`,
> view ở `db/views/`, chạy cả hệ thống bằng `docker compose up -d`: xem `docs/POSTGRES.md`. `main` là bản này từ
> 16/11/2026, máy chủ VPS chạy nó từ tối 16/11/2026 (`docs/DEPLOY_VPS.md` → "Bản Postgres trên máy chủ").

---

## 1. Việc kinh doanh

Bán trang sức và mỹ phẩm qua Facebook Ads → chat-sale Messenger → **thu tiền COD**.
**Cả ba nước đang bán — Đài Loan, Singapore, UAE**. UAE giao qua D&T Fulfillment (bảng giá `shipping_fees.AE`, 25/09/2026), chưa chạy quảng cáo — đơn tới 25/09 là đơn tự nhiên. Sỹ Anh xác nhận lại 07/10/2026: UAE
VẪN chưa chạy ads (58 đơn 01–07/10, nhập tay trên POS, tag "Tô Lâm" → Lộc, không page/quảng cáo)
— nên tiền ads UAE = 0 là ĐÚNG, không phải thiếu TKQC. Khi UAE bắt đầu chạy: camp đặt `AE/…` và
TKQC chạy nó phải nằm trong `/me/adaccounts` của token, nếu không là ghi thiếu âm thầm.
Hàng Đài đi từ kho Trung Quốc qua 3PL **NAZA供应链**; khách trả tiền cho shipper; NAZA gom
rồi chuyển về theo kỳ. Singapore: bảng giá 3PL khai ở `shipping_fees.SG` (25/09/2026, chưa ghi tên đối tác), chờ sao kê mẫu.

**UAE LDP — UAE bán qua landing page (mở 27/11/2026, Sỹ Anh yêu cầu tách thành thị trường riêng).** Shop POS
"D&T314 x ANTALO-LDP - UAE FULFILLMENT" **101122738** (AED, key `TALPHA_POSCAKE_AEL_KEY`) — khoá nước `UAELDP`,
mã shop **`AEL`**, hiển thị "UAE LDP". Đơn đổ từ landing Webcake (antalo.io.vn), không có page / ad_id; Thái chạy
(`owner: Thai`, nước nằm ở team Đông Nam Á của Thái — Lộc không thấy). Cùng kho + 3PL D&T + hãng giao WeShip + hàng
(tên, mã vạch) với shop UAE chat-sale nên **mượn** của UAE bằng `same_as` chứ không chép: `shipping_fees.AEL`,
`tracking.markets.AEL` (sổ riêng `tracking_ael`), `markets.UAELDP.product_costs_same_as` — dashboard nối lúc nạp
luật (`lib/talpha/market-config.ts → resolveSameAs`), sửa giá / luật WeShip ở UAE là LDP đổi theo. Code không gõ
cứng "AE" nữa: phí D&T nhận theo hình bảng giá (`order-costs.ts → DNT_FEES`), Lãi lỗ + bot Zalo nhận theo
`tracking.markets.<mã>.provider = "weship"` (`isPosWeshipMarket`, `WESHIP_MARKETS`). Tỷ giá 7.000đ/AED, POS chia 100
(đo 27/11: cod 9900 = 99 AED, đúng giá landing), tính đơn từ 24/11/2026. **Camp phải ghi ô đầu `UAELDP`** —
`UAE/…` vẫn là UAE chat-sale (`docs/CAMPAIGN_NAMING.md`); 7 camp landing chạy 24–27/11 còn tên `UAE/THÁI/…`, đổi
tên là vòng kéo lại tháng tự chuyển chi tiêu. Đơn landing gán người theo mã quảng cáo / UTM trước, không có mã mới theo tag POS (thứ tự đổi 23/12/2026 — trước đó tag đứng đầu); UTM tra **ID trước tên sau**
(`report_data.campaign_from_utm`): tên camp ở UTM là tên lúc khách bấm, camp đổi tên thì tra ID ra tên hiện tại.
Nhóm Zalo: "ADS + VẬN ĐƠN UAE LDP". File Sheet riêng: "UAE LDP T<n>" (`report_files.find_mkt` nhận cụm dài trước).

**Ả Rập Saudi — thị trường thứ bảy (mở 01/12/2026, Sỹ Anh gửi key shop + yêu cầu "thêm 1 bộ các tính năng cho thị
trường saudi").** Shop POS "D&T314 x LDP-ANTALO | SAUDI FULFILLMENT" **1022150309** (SAR, key `TALPHA_POSCAKE_SA_KEY`)
— khoá nước `Saudi`, mã shop **`SA`**, hiển thị "Saudi" 🇸🇦. Bán qua landing page, kho + 3PL D&T như UAE LDP nhưng
**bảng phí RIÊNG** `shipping_fees.SA` (D&T gửi 28/11/2026, không mượn UAE): đóng hàng 5 / 4 / 3 SAR theo đơn/ngày · ship
18 SAR + VAT 10% · thu hộ 3 SAR cố định một đơn · đơn hoàn mất thêm 6 SAR chiều về — một công thức cho mọi bảng kiểu
D&T ở `lib/talpha/dnt-fees.ts` (`dntDeliveredFee`; P&L, Lãi lỗ và tab 🧮 dùng chung, có test). Tỷ giá 7.025đ/SAR, POS
chia 100 (đo 01/12 trên đơn thật đầu tiên: cod 14900 = 149 SAR), tính đơn từ 01/12/2026, giờ Riyadh
(`business_rules.MARKET_TIMEZONES`). Sỹ Anh cầm (`owner: SAnh`); **team RIÊNG `saudi`** (Sỹ Anh chốt 01/12/2026: "Saudi
tách thành 1 team riêng" — không nằm trong Đông Á), thành viên + leader tạm thời là Sỹ Anh; cấp quyền xem cho tài khoản
khác ở `/admin` → Người dùng → team Saudi. **Camp ghi ô đầu `SAUDI`** (nhận thêm `KSA`, `SA`) — camp đầu tiên
`SAUDI/S.ANH/PHI/VÒNG THÁNH GIÁ 1/Zahra Gold Jewelry/1-12` trước khi khai mã rơi về Đài Loan. Nút WhatsApp bật (+966,
số trên đơn dạng 05xxxxxxxx). Giá vốn (28/12/2026): bảng RIÊNG `markets.Saudi.product_costs_vnd`, không
mượn bảng UAE vì cùng tên / mã vạch mà là món khác. 'Health Product - 01' (kem Oxyelle, mã vạch `5-1`) dùng
GIÁ TẠM 23.800đ theo giá về UAE, chờ báo giá Saudi. Màn 📦 Vận đơn của bot mở cho Saudi 14/12/2026 (`ops/zalo-alerts/config.json →
vanDon.markets` có `SA`; câu nhắn khách dùng bộ câu tiếng Anh theo lý do của UAE).
**Vận đơn Saudi tra thẳng hãng như UAE từ 14/12/2026** (Sỹ Anh: "chỗ bên saudi … tao muốn lấy theo bên vận chuyển giống như
UAE đang làm luôn", gửi trang tra `weship.dispatchex.com/home/tracking`): `tracking.markets.SA` = `provider: "weship"`, đơn
đọc thẳng từ POS (mã `KSA…` ở `sale_order.partner → extend_code`, POS ghi hãng "AYM LOGISTICS"), trạng thái tra mỗi giờ ở
**cổng WeShip thứ hai** — phần mềm DispatchEx, trả JSON (`weship.portal: "dispatchex"`; UAE là cổng `weshipme`, trả HTML).
`lib/talpha/weship.ts → parseDispatchex` đổi JSON về cùng khuôn `WeshipPage` nên từ đó Sổ đơn, Theo dõi vận đơn, Tiền COD về,
Lãi lỗ (có nguồn kiện từ đây, phí theo `shipping_fees.SA`), báo cáo "DS giao TC" dùng chung đường với UAE. Ba điều RIÊNG của
cổng này, đo trên cả shop 14/12/2026 (158 mã, 1.100 sự kiện) và ghi kèm số ở
`tracking.markets.SA.weship._time_note` · `_duplicate_note` · `_status_rules_note*`: (a) hãng có HAI kiểu ghi giờ —
phần lớn sự kiện ghi SỚM 4 tiếng → `time_shift_minutes: 240` cộng bù; "Assigned to Courier" (`real_time_match`) và
một phần dòng "In OPS" ghi giờ thật → nhận ra bằng thứ tự sự kiện (cộng bù mà vượt giờ dòng kế nó thì không cộng);
(b) nhân viên hãng hay bấm trùng → gộp dòng liền nhau cùng chữ dưới 10 phút; (c) "Out for delivery 1 / 2" KHÔNG phải
đang đi giao (tài xế đi thật sau ~50 tiếng, lúc đó hãng ghi "Out For Delivery"), "In OPS" ngay sau một lần giao hỏng
vẫn là giao hỏng (`keep_failure`). Hoàn: "Sent To Return Dept" → "Received in Return Dept" (đang hoàn) → "Return to
Origin" (đã hoàn về) — đơn 35 là đơn đầu tiên hoàn, 13/12. Trước đó (02–14/12) Sổ đơn lấy trạng thái ĐƠN trên POS (`pos_status_fallback` — đã bỏ hẳn): so
28 mã, POS ghi "đã gửi" cho 22 đơn trong khi hãng đã giao 4, giao hỏng 11.

**Đơn landing page nối về quảng cáo bằng MÃ CÓ THẬT, không tin vị trí ô UTM** (27/11/2026 — Việt Nam + UAE LDP).
`vw_orders_std.resolved_ad_id` từng lấy thẳng `p_utm_term` làm mã quảng cáo; mẫu UTM của landing mỗi camp một kiểu
(đo tháng 11: 299/357 đơn VN và mọi đơn landing UAE ghi `utm_term` = mã NHÓM quảng cáo, mã quảng cáo nằm ở
`utm_content`) nên `vw_pos_by_ad`, `vw_ad_windows`, `vw_campaign_lifecycle` nối trượt — 68 quảng cáo VN tiêu tiền
30 ngày mà chỉ 4 cái thấy đơn POS. Nay view tra trong `fb_ads_all`: mã nào của đơn là mã quảng cáo thì lấy; là mã
nhóm mà nhóm chỉ có MỘT quảng cáo thì lấy quảng cáo đó; không tra ra thì y như luật cũ. Thử trên kho số thật: đơn
VN nối đúng quảng cáo 11 → 357, không đơn nào mất nối / đổi sai, mọi cột khác y nguyên. Sổ đơn + Theo dõi vận đơn
của nước đọc POS (UAE, UAE LDP, VN) gán người theo cùng đường với vòng báo cáo: chủ quảng cáo theo mã → tên camp ở UTM → tag POS
(thứ tự từ 23/12/2026; trước đó tag POS đứng đầu)
(`rules.ts → posOrderMarketerDisplay`); báo cáo tra thêm `utm_id` (mã camp). Mã camp nhận cả `UAE LDP`, `UAE-LDP`;
trang /admin → Thị trường giữ nguyên mã nhiều chữ khi lưu (`market-config.ts → parseTokenInput` — trước đó mở form
Việt Nam rồi bấm Lưu là "VIỆT NAM" thành hai mã mới "VIỆT" + "NAM").

**Camp landing `<NƯỚC> LDP` + camp đổi tên** (07/12/2026 — Sỹ Anh báo số Tổng quan ngày 06/12 "không đồng nhất": dòng
Tổng 40 đơn / 38,5tr trong khi các nước cộng lại 100 đơn / 127,8tr, Nhật 47 đơn ads 0đ, Đài 0 đơn ads 6,49tr). Hai lỗi:
(1) camp `JAPAN LDP/…`, `SING LDP/…`, `SAUDI LDP/…` chưa có mã → tính về Đài, đơn landing của chúng rơi "(không gán)"
— nay `<NƯỚC> LDP` là chính nước đó (`market_aliases`, `docs/CAMPAIGN_NAMING.md`); chỉ UAE LDP là thị trường riêng vì có
shop riêng. (2) Bảng tra mã camp → tên (`report_data._campaign_ids`, `_ad_owner_lookup`) đọc `SELECT DISTINCT` không
xếp thứ tự nên camp ĐỔI TÊN (kho giữ cả tên cũ ở ngày cũ) có lúc ra tên cũ → đơn UAE LDP nối về camp "UAE/…" khác nước
→ "(không gán)" (06/12: Thái 26 đơn, sổ 38); nay tên chạy gần nhất thắng. CHƯA đụng, chờ Sỹ Anh chốt: Thương
(đang `inactive_from` 01/10 → số camp `…/THƯƠNG/…` về người cầm nước).

**Ba người chạy mới: Hường, Chinh, Tuân** (13/12/2026 — Sỹ Anh hỏi "sao báo cáo ads trên dashboard lệch so với trên tele",
rồi chốt "Thêm người chạy mới"). Ô người chạy của camp `TAIWAN LDP/HƯỜNG/…` (từ 11/12), `VN LDP/CHINH/…` (08–10/12),
`TW/TUÂN/…` (04–05/12) chưa có trong `camp_marketer_tokens` → vòng báo cáo BỎ camp: 12 camp / 4,28tr tiền ads tháng 12
không vào TỔNG TEAM, tab Tổng quan và tin Telegram, trong khi tab Marketing & Ads (`vw_fb_ads_std`) và Ads Command
Center (Meta trực tiếp) vẫn đếm — hai nơi lệch nhau đúng khoản đó; đơn landing của các camp ấy rơi "(không gán)". Nay
khai ba người ở `marketers` + `camp_marketer_tokens` + `camp_scan_rules`, Hường / Tuân vào team Đông Á, Chinh vào team
Việt Nam; thêm mã `VN LDP` (· `VN-LDP` · `VIETNAM LDP` · `VIỆT NAM LDP`) = Việt Nam — thiếu mã này camp của Chinh tính về
Đài. CHƯA khai luật tag POS cho ba người: đơn Đài / Việt Nam trên POS không gắn tên nhân viên, đơn về đúng người nhờ
mã quảng cáo / UTM → tên camp (`HUONG` trần nằm trong `THUONG`, `TUAN` trần vơ cả Tuấn). Chạy thử chỉ đọc trên số
thật 01–13/12: camp bị bỏ 12 → 0, tiền ads vào báo cáo 77,32tr → 81,60tr, tổng đơn giữ 946; "(không gán)" Đài 9 → 2 đơn
(7 về Hường), Việt Nam 146 → 12 đơn (134 về Chinh); bộ file Drive tháng 12 không đổi. Gặp lại kiểu lệch này: log vòng
báo cáo có dòng `CANH BAO: N campaign KHONG VAO BAO CAO`.

**LAM tách khỏi Lộc** (28/12/2026 — Sỹ Anh: "Tách LAM riêng"). Trước đó `LAM` khai là tên gọi khác của Lộc nên số của Lam
(camp `UAE LDP/LAM/…` từ 12/12, tài khoản POS "Lam Nguyen") cộng vào dòng Lộc. Ranh giới: viết KHÔNG dấu `LAM` = Lam; có dấu
`LÂM` và tài khoản POS "Tô Lâm" vẫn là Lộc. Lam KHÔNG xếp team nào (Sỹ Anh: "không xếp theo team nữa").

**Số theo người về MỘT mối + danh bạ Nhân sự trên trang** (23/12/2026 — Sỹ Anh: "có nhiều thay đổi từ nhân sự, nền tảng… ra
soát lại số liệu sao cho chuẩn, dễ nhìn", rồi duyệt ba việc dưới). Rà trên số thật 01–22/12 thấy cùng một người mà mỗi màn
một số: tab Chi phí quảng cáo ghi Sỹ Anh 7,9tr ads trong khi Tổng quan + Telegram ghi 57,9tr (tab tự gán theo tên camp gốc,
không chuyển 50tr camp `…/THƯƠNG/…` về người cầm nước); màn Marketing của nhân viên ghi Chinh 27 đơn trong khi báo cáo ghi 383
(route tự tính từ kho số, không đọc UTM). Ba việc:
(1) **Mọi bảng theo người đọc chung bộ số của vòng báo cáo.** `report_store.write_market_report` ghi vào bản số theo nước
(`market_monthly_reports`) thêm `ads_tiktok` từng người và khối `chuyen_so` (số của người đã ngừng chạy đã tính cho ai, theo
nước × ngày); `/api/talpha/ad-spend` (bảng "Theo marketer") và `/api/talpha/marketer-perf` (bảng người của Marketing khi xem
theo team) đọc bản đó qua `lib/talpha/market-report-store.ts → personNumbersFromReports` (phần thuần ở
`market-monthly-report.ts`) — KHÔNG route nào tự gán người nữa. Dưới bảng có dòng "Camp Thương chạy ở Nhật Bản: 50,0tr ·
299 đơn — đã tính cho Sỹ Anh". Bản số tháng còn dạng cũ (chưa có hai trường mới) thì màn vẫn chạy, chỉ thiếu cột TikTok và
dòng ghi chú. Bot chỉ đọc năm trường có tên (ads · mess · đơn · doanh số · DS giao TC) nên hai trường mới không đổi tin.
(2) **Đơn có mã quảng cáo → chủ camp; tag POS chỉ dùng khi đơn không có mã** (`report_data._add_orders`; cùng thứ tự ở
`rules.ts → attributeOrder` / `posOrderMarketerDisplay` cho nhãn người trên từng đơn). Trước đó tag POS đứng trên cùng, mà tag
là tên người THAO TÁC đơn (sale chốt): Saudi tháng 12 có 39 đơn / 44,3tr đến từ camp `SAUDI LDP/S.ANH/…` mang tag tài khoản của
Lộc → tiền ads đứng tên Sỹ Anh, doanh số đứng tên Lộc. Chạy song song bộ cũ / mới trên kho thật (chỉ đọc) 01–22/12: tổng team
và tổng từng nước Y NGUYÊN (1.836 đơn · 1.749,5tr · ads 186,7tr); chỉ đổi Sỹ Anh 325 → 363 đơn (565,5 → 609,2tr), Lộc 440 → 401
đơn (456,1 → 411,8tr), Tuân 10 → 11 đơn. Log mỗi vòng đếm `ma_qc` (đơn gán theo mã) và `ma_qc_khac_tag` (đơn mà tag chỉ người
khác chủ camp — đúng phần đổi chủ). Tháng đã chốt (11 trở về trước) KHÔNG tự dựng lại theo luật mới.
(3) **Danh bạ Nhân sự** — `/admin` → Nhân sự (`/admin/staff`, `components/tabs/staff-tab.tsx` ↔ `/api/talpha/staff`): tên, vai
(MKT / Sale), mã ghi trên tên camp, tên tài khoản POS, ngày vào, ngày ngừng chạy — khỏi sửa `talpha_rules.json` rồi deploy mỗi
lần có người mới. Lưu MỘT dòng `staff_directory` của `app_documents`, PHỦ lên luật SAU phần phủ thị trường ở ba bản đọc luật
(`lib/talpha/staff-directory.ts` · `sync/core/staff_directory.py` · `ops/zalo-alerts/staff_directory.js` — chung bộ dữ liệu
`tests/fixtures/staff_directory.json`, sửa luật phủ thì sửa cả ba): mã camp THÊM vào `camp_marketer_tokens` (mã đang của người
khác / trùng mã nước thì không giành), tên POS vào khối `pos_account_names` (khớp NGUYÊN tên, tra trước `pos_marketer_rules`),
người chỉ làm Sale thì tên họ gắn trên đơn không tính thành số quảng cáo. Lưu xong dashboard tự khởi động lại, bot thấy vân tay
đổi (`market-config?overrides=1` trả thêm `staff`) cũng vậy; vòng kéo số / vòng báo cáo dùng từ lượt kế tiếp. Bỏ phần khai của
người đang đứng tên camp đã tiêu tiền bị CHẶN (tiền đó sẽ rơi khỏi báo cáo) — dừng một người bằng ngày "Ngừng chạy từ". Đầu
trang là ô "Tên máy chưa nhận ra — 30 ngày gần đây": mã người chạy lạ trên camp, tên gắn trên đơn POS và tài khoản lên đơn chưa
có trong danh bạ (`lib/talpha/people-health.ts` thuần + `people-health-sources.ts`, route `/api/talpha/people-health`); chọn
"Của ai?" là mở sẵn form của người đó. Camp không ghi mã nước (không theo quy ước `Nước / Người chạy / …`) gom một dòng riêng,
sửa bằng cách đổi tên camp trên Meta. Agent Hệ thống của bộ cảnh báo đọc cùng route: mã người chạy lạ đang tiêu tiền, tên gắn
trên đơn / tài khoản lên đơn lạ, **TKQC đang tiêu tiền bỗng mất dấu** (vòng kéo số không còn thấy quá `silent_account_hours` —
ca UAE-05 / UAE-06 mất 8 ngày, quá cửa sổ 7 ngày của luật 27/11 bên dưới nên `sync-health` vẫn xanh, ước thiếu 14,5tr ads;
TKQC đã tự ngừng tiêu từ trước thì không báo), TikTok quá `tiktok_stale_hours` (12 giờ) không có số mới. Thử trên số thật: khai
"Huong Huong" là tài khoản POS của Hường thì 1 đơn Singapore / 1,38tr rời "(không gán)" về Hường, tổng không đổi.

**Token Meta hỏng không còn làm TKQC rơi im lặng** (27/11/2026). Một token hỏi `/me/adaccounts` lỗi mà token khác
vẫn sống thì TKQC của token hỏng (thấy trong 7 ngày) vẫn vào vòng kéo → lỗi đúng tên qua "TKQC BỎ QUA" → bot Zalo
nhắc (`sync/core/ad_accounts.py`). Trước đó: 23–27/11 token `_3` bị Meta chặn ("API access blocked"), 5 TKQC
"UAE - … - BM Hoang" (camp `UAE/LOC/…`) biến khỏi sync, vòng vẫn báo `errors: []` — chi tiêu UAE chat thiếu 4 ngày
không ai biết. "API access blocked" là lỗi vĩnh viễn, không thử lại (`ads_sync._is_permanent_meta_error`).

**Mỗi thị trường = một team riêng, không liên quan nhau** (Sỹ Anh chốt 05/10/2026; Nhật thêm 08/10/2026):

| Team | Nước | Leader |
|:--|:--|:--|
| Trung Đông | UAE | Lộc |
| Đông Nam Á | Singapore + UAE LDP (27/11/2026) | Thái |
| Đông Á | Đài Loan + Nhật Bản (gộp 10/10/2026) | Sỹ Anh (tạm thời) |
| Saudi (team riêng, 01/12/2026) | Ả Rập Saudi | Sỹ Anh (tạm thời) |

Thành viên: Trung Đông — Lộc · Đông Nam Á — Thái · Đông Á — Sỹ Anh, Quỳnh, Thương, Thắng, Hường, Tuân (hai người sau từ 13/12/2026) · Việt Nam — Chinh (13/12/2026) · Saudi — Sỹ Anh (một người
có tên ở nhiều team thì nước của mọi team đó đều là nước mình)
(`access.teams.*.members`). **Từ số ngày 01/12/2026 mkt chạy chung lẫn lộn, số giữ tên NGƯỜI CHẠY ở mọi nước**
(Sỹ Anh chốt 19/12/2026, `cross_market_credit.until`). Luật cũ, chỉ còn cho số tới hết 30/11: chạy lấn nước của team khác thì tiền ads,
tin nhắn, đơn, doanh số tính cho **người cầm nước** đó (`markets.*.owner`): Đài → Sỹ Anh
(từ 03/11/2026, trước là Thương), Singapore → Thái, UAE → Lộc, Nhật → Sỹ Anh (Sỹ Anh chốt
10/10/2026), UAE LDP → Thái, Saudi → Sỹ Anh. **Người đã ngừng chạy** (`marketers.*.inactive_from` — Thương từ 01/10/2026): từ
ngày đó mọi số mang tên họ (tag POS khi họ tạo đơn với vai sale, camp cũ) cũng về người cầm
nước. Áp ở `format_all.py`
(Sheet, file riêng, số cho bot) và bot Zalo (`rules.js → creditedCampaignOwner`); từ 23/12/2026 bảng người của tab Chi phí
quảng cáo và Marketing đọc chính các số đã chuyển tên này, kèm dòng "Camp Thương chạy ở … — đã tính cho …". Màn còn tự tính từ
kho số (Ads Command Center, nhãn người trên từng đơn ở Sổ đơn / vận đơn) vẫn ghi tên người CHẠY camp. Thư mục Drive tháng: `Tháng N / TEAM … / <NGƯỜI> / <NƯỚC> T<n>` —
người nhận theo thư mục gần file nhất, nước theo tên file.

**Nhật Bản (mở 08/10/2026)** — camp đặt `JP/…` (Thắng, Thương chạy từ 08/10). Shop POS **JAPAN**
1022115860 nối 09/10/2026 (`TALPHA_POSCAKE_JP_KEY`), JPY lưu nguyên yên (chia 1, đã đo), tỷ giá 1 JPY =
160đ (Sỹ Anh chốt). Vận đơn từ 13/10/2026 giống Singapore: bảng đối tác "BS UP DATA JAPAN"
(`partner_orders.sheets` → bảng `partner_orders`, market "Japan") + 17TRACK hãng **Japan Post 10021**
(`tracking.markets.JP`, sổ `tracking_jp` trong bảng `app_documents`) → Sổ đơn, Theo dõi vận đơn, Tiền COD về và tin Zalo
vận đơn 08:30 · 22:00 vào nhóm ADS + VẬN ĐƠN JAPAN. 13/10 khai Sagawa 100040 nhưng 17TRACK API TỪ CHỐI
mọi mã ("carrier temporarily does not support registration") nên Nhật chạy theo bảng đối tác; 21/10/2026
bên lên đơn báo hàng đi JAPAN POST → đổi sang 10021, 17TRACK nhận (thử mã 256500726156). CHƯA CÓ: phí ship 3PL Nhật (P&L ship 0).
**Meta không báo số tin nhắn cho quảng cáo ở Nhật** (luật bảo vệ thông tin liên lạc của Nhật) —
camp Nhật là camp tin nhắn mà insights trả 0 mess. Số tin nhắn thật đếm từ Pancake:
`/api/talpha/pancake-messages?market=JP&date=` (`lib/talpha/pancake.ts`, token tài khoản Pancake
`TALPHA_PANCAKE_API_TOKEN`) — tin nhắn / bình luận mới / SĐT theo page + đơn, doanh số theo page.
Bot Zalo dùng cho tin MỖI GIỜ của nhóm Nhật và số mess trong bản tin ads Nhật. Vòng ghi Sheet đếm
mess Nhật từ Pancake (ops/talpha_reports/pancake_mess.py, 09/10/2026) → file TỔNG TEAM, tab Nhật Bản và
bản số theo nước (bảng `market_monthly_reports`) đã có mess thật. Dashboard (13/10/2026): Ads Command Center
(`/api/talpha/realtime`) thay mess camp Nhật bằng hội thoại mới Pancake của page trong tên camp, chia
camp/ad theo click Messenger (`lib/talpha/pancake-api.ts`, dấu "P" ở cột mess); tab Marketing lấy ô
Messages theo Sheet, bảng từng người (xem theo team) cộng mess Nhật từ bản số (`lib/talpha/market-monthly-report.ts`).
Nước dùng luật này khai `markets.<nước>.mess_source = "pancake"` (`MESS_PANCAKE` trong rules.ts).

| Vai (`role`) | Người | Thấy gì |
|:--|:--|:--|
| Giám đốc (`director`) | Sỹ Anh | Cả ba team, mọi tab, Quản trị (người dùng, TKQC) |
| Leader (`leader`) | Lộc · Thái | Mọi tab của team mình (báo cáo, P&L, đơn, vận đơn, quảng cáo, kho, khách, chân dung khách) — chỉ nước của team. **Không** vào Kế toán và Tính biên lợi nhuận (chỉ giám đốc, 18/12/2026) |
| Sale · vận đơn (`sale`) | Thương (cả ba team) | Sổ đơn (kể cả đòi NAZA tiền đơn quá hạn), Giao hàng theo SP (không có tiền ads), Kho, Khách hàng — **không** vào Kế toán |
| Marketer (`marketer`) | — (khai khi cần) | Marketing, quảng cáo, kho, chân dung khách của team — **không** vào Kế toán, Tính biên lợi nhuận |

**Phân quyền chặn ở máy chủ, không chỉ ẩn nút.** Luật ở `talpha_rules.json → access` (team →
nước, vai → tab); mỗi tài khoản trong bảng `users` mang `role` + `teams` (sửa ở `/admin` →
Quản lý User; đăng nhập bằng **tên đăng nhập + mật khẩu**, mỗi người một tài khoản). Cửa vào là
`dashboard-ui/src/proxy.ts`: chưa đăng nhập thì không trang nào, API nào mở; route một nước (sổ
đơn, đối soát, vận đơn) bị từ chối nếu nước không thuộc team, và tab mở thẳng ở nước đầu tiên
của team; route gộp nhiều nước (sheet-report, pnl-costs, product-pnl, inventory, marketer-perf,
ad-spend, realtime, `/api/query`) tự cắt theo team — chi tiêu Meta theo nước ở tên campaign, đơn
theo shop; `/api/query` thay mỗi bảng trong câu SQL bằng câu con đã lọc nước
(`lib/talpha/access-rules.ts → scopeQuery`). Bot Zalo và việc nền gọi API bằng **chìa nội bộ**
`data/.internal_token` (dashboard tự sinh lúc khởi động; `ops/zalo-alerts/config.js` tự gắn vào
mọi lượt gọi). Phân quyền chỉ có tác dụng khi `DASHBOARD_PUBLIC` tắt (tắt từ 05/10/2026).

Mỗi nước một shop POS Poscake — Đài "TAIWAN SỸ ANH" 1022091930 · Singapore 715135541 ·
UAE 101090498 (đổi 25/09/2026) · 8 tài khoản quảng cáo Meta đọc được, chạy chung cho mọi nước. Tỷ giá:
**800đ/TWD**, **20.000đ/SGD**, **7.000đ/AED**.

**Singapore chỉ tính đơn tạo từ 14/09/2026** (`markets.Singapore.orders_from`): lúc nối,
shop có 54 đơn là bản sao đơn Đài (cùng SĐT, cùng phút tạo). Số chia tiền Singapore và
UAE đặt 100 nhưng **chưa đo** trên đơn SGD/AED thật — có đơn đầu tiên thì soát lại (log
sync cảnh báo "số chia CHƯA ĐO" ngay khi shop có đơn ghi SGD/AED có tiền).

**Nước nằm ở `config/talpha_rules.json → markets`**, cộng phần thêm / sửa / tắt ở `/admin` →
Thị trường (lưu bảng `market_overrides`, phủ lên file gốc ở mọi nơi đọc luật — 04/11/2026). Shop
POS sinh từ chính các khối này. Mỗi nước một khối có `status` (tên tiếng Anh từ 16/11/2026 — trước là
`dang_ban` / `sap_chay` / `da_tat`):
`active` (đã nối shop, có tỷ giá và số chia — số tiền được tính), `upcoming` (máy
đã nhận ra trong tên campaign nên chi tiêu tách đúng nước, nhưng chưa kéo đơn, chưa
tính tiền) hoặc `disabled` (04/11/2026 — đã tắt: ngừng kéo đơn mới, không gọi POS, ẩn khỏi
Sổ đơn, vận đơn, Kho, Ads Command Center, bot Zalo; GIỮ tỷ giá, số chia, đơn cũ, danh mục SP
nên báo cáo những ngày nó còn chạy không đổi, Tiền COD về vẫn mở để thu nốt tiền). **Đừng xoá
khối của nước đã tắt**: sync dựng lại bảng đơn chỉ từ shop có trong danh sách, xoá khối là đơn
cũ của nước đó biến khỏi báo cáo. Chi tiêu quảng cáo gán về nước bằng **ô đầu tên campaign**
(`TW` · `SG` · `AE` · `JP`); tên cũ không ghi nước tính về Đài. Đơn gom ngày theo **giờ Việt
Nam** cho mọi nước.

---

## 2. Một đơn hàng đi qua những đâu

```
  Facebook Ads ──► khách nhắn tin ──► sale chốt trên POS Poscake
                                            │
                                            ▼
                                     đơn có mã vận đơn
                                            │
                     ┌──────────────────────┼──────────────────────┐
                     ▼                      ▼                      ▼
              NAZA nhận hàng          17TRACK theo dõi        POS đổi trạng thái
                     │                hành trình kiện          GIAO_THANH_CONG
                     ▼                      │                      │
            khách trả tiền mặt              │                      │
                     │                      │                      │
                     ▼                      ▼                      ▼
            sao kê NAZA theo kỳ      tab Theo dõi vận đơn    sync giờ → Postgres
                     │                                             │
                     ▼                                             ▼
            tab Tiền COD về   ◄──── khớp mã vận đơn ────►  6 tab đọc kho số
```

Ba câu hỏi tiền, ba màn hình khác nhau — **đừng trộn**:

| Câu hỏi | Màn hình | Nguồn |
|:--|:--|:--|
| Bán được bao nhiêu? | Tổng quan | Bảng **TỔNG TEAM** (`monthly_report_tabs`, cùng số file Sheet) — doanh số đơn đã chốt + DS giao TC |
| Lãi gộp tạm tính? | P&L | Bảng TỔNG TEAM + giá vốn (mã SP trên đơn POS × bảng Giá tới Taiwan) + phí ship ước tính (trung bình sao kê NAZA) |
| Đang tiêu bao nhiêu, ngay lúc này? | Ads Command Center | Meta + POS **gọi thẳng**, đơn **ĐÃ ĐẶT** |
| Tiền có về đủ không? | Kế toán: Tiền COD về · Thanh toán quảng cáo | File sao kê người dùng tải lên |
| **Lãi thật sau mọi khoản?** | **Kế toán: Lãi lỗ** | TỔNG TEAM (doanh số, ads) + kiện 3PL thật (giao/hoàn/đang đi) + phí trong sao kê + chi phí vận hành nhập tay |

> **Hai định nghĩa doanh thu.** Tab đọc kho số đếm đơn đã giao xong; Ads Command Center
> đếm đơn vừa đặt. ROAS hai nơi **không so trực tiếp được**. Đây là thiết kế, không
> phải lỗi cần "fix cho khớp".

---

## 3. Số chảy vào bằng hai đường

### Đường chốt số — theo giờ, qua kho số Postgres

```
Meta API (10 TKQC) ─┐
                    ├─► sync (:00 mỗi giờ) ─────────────► Postgres (DATABASE_URL)
POS Poscake (1 shop)┘         sync/talpha/talpha_sync.py
                                                              │
                              talpha-report.timer (:20) ──────┤
                              daily_guarded.sh                │
                                ├─ sync_month.py  (kéo lại tháng hiện tại)
                                └─ format_all.py  (bảng monthly_report_tabs; + Google Sheets nếu có khoá)
                                                              │
                                            /api/query ◄──────┘──► 6 tab báo cáo
```

`talpha-report` **không ghi Sheet khi sync hỏng**. Chốt 03/09: một Sheet cũ toàn
phần đọc được, còn Sheet nửa mới nửa thiếu thì không. Lý do có chốt này: token Meta
chết 02/09, spend về 0, mà spend nằm ở mẫu số nên Sheet sai theo hướng **đẹp giả**
(CPO 103.735đ khi thật ~165.000đ) — 46 tiếng không ai nghi.

### Đường phản ứng — gọi thẳng, không qua kho số

```
Meta API + POS ──live──► /api/talpha/realtime   ──► Ads Command Center
POS            ──live──► /api/talpha/inventory  ──► tab Sản phẩm & Kho
                            (POS chết → rơi về bảng inventory_snapshot trong kho số)
```

### Đường thứ ba — file người dùng tải lên

Ba màn hình **không đụng kho số lẫn POS**, chạy được cả khi hai thứ kia chết:

| Màn hình | File đầu vào | Kho lưu (bảng `app_documents`, dòng…) |
|:--|:--|:--|
| Tiền COD về | Sao kê NAZA (xlsx) + Google Sheet tiền hàng (chỉ đọc) | `cod_statements` (+ `_sg`, `_ae`), `cod_actions` |
| Thanh toán quảng cáo | Chi phí TKQC + sao kê thẻ | `ads_recon`, `ads_recon_rows` |
| Giao hàng theo SP · Sổ đơn hàng | Bảng đơn của đối tác (Google Sheet) — **tự nạp mỗi giờ phút :10**, hoặc bấm “Đọc bảng đối tác” | `tracking` (+ `_sg`, `_ae`, `_jp`) |
| Lãi lỗ → Chi phí vận hành | Giám đốc gõ tay từng khoản theo tháng (lương, mặt bằng, phần mềm…) | `operating_expenses` |

Trước 15/11/2026 các kho này là file `data/<kho>.json` (ngoài git); nay nằm trong Postgres
(`lib/talpha/store.ts`), file cũ được chép vào một lần ở bước migrate. Deploy code không còn đụng
tới chúng.

---

## 4. Màn hình — 9 nhóm, 19 tab

Vào `/` → `proxy.ts` kiểm đăng nhập → `/talpha` → `components/talpha/dashboard-shell.tsx` (menu
chỉ hiện tab tài khoản được xem — `/api/talpha/me`).

**Mỗi tab một địa chỉ** (15/11/2026): `/talpha/<slug>` — slug = mã tab (`overview`, `order-ledger`,
`tracking`, `cod-recon`…), riêng Lãi lỗ là `income-statement`; khai ở `components/talpha/nav-config.ts`.
Khoảng ngày và nước đang chọn nằm ở tham số `?from=YYYY-MM-DD&to=YYYY-MM-DD&market=SG` (Sổ đơn, Vận
đơn, Tiền COD về đọc `market`), chuyển tab mang theo — tải lại hay gửi link là mở đúng chỗ đang xem.
Quản trị: `/admin/ad-accounts` · `/admin/users` · `/admin/staff` (Nhân sự, 23/12/2026) · `/admin/markets` · `/admin/credentials`. Khung trang
nằm ở layout (`app/talpha/(dashboard)/layout.tsx`, `app/admin/layout.tsx`) nên chuyển tab không dựng
lại khung; `/talpha/ads-command-center` nằm ngoài nhóm, vẫn là trang riêng. **Đổi slug là link cũ
người ta đã gửi nhau hết mở được.**

| Nhóm | Tab | Component | Số từ đâu |
|:--|:--|:--|:--|
| 📋 Báo cáo | Tổng quan | `tabs/ceo-overview-tab.tsx` | `/api/talpha/sheet-report?from&to` (đọc thẳng file TỔNG TEAM) + `targets`. Khối Lãi gộp (dự kiến) dời sang Kế toán → Lãi lỗ, CEO Smart Insights dời sang Sản phẩm & Kho (28/12/2026). Cụm biểu đồ (28/12/2026): `tabs/ceo-overview/trend-charts.tsx` — doanh số, tiền ads Facebook / TikTok, % Ads/DT, số đơn, CPO theo ngày; doanh số + ads theo nhân viên và theo thị trường; khoảng trên 62 ngày gộp theo tuần (`lib/talpha/trend-series.ts`) |
| | P&L | `tabs/pnl-tab.tsx` | `sheet-report?from&to` + `pnl-costs` |
| | P&L theo SP | `tabs/product-pnl-tab.tsx` | `/api/talpha/product-pnl` (đơn đã chốt × giá vốn × ads theo mã SP trong tên camp) |
| 🧾 Đơn hàng | Sổ đơn hàng (+ khung Đòi tiền NAZA) | `tabs/order-ledger-tab.tsx` · `tabs/order-ledger-market.tsx` | `/api/talpha/order-ledger` + `cod-actions` (Đài) · `order-ledger/market` (Singapore, UAE) · `order-handling` (hai cột nhập tay, mọi nước). Ô **lọc theo marketer** (26/12/2026, Tuân — `order-ledger-shared-ui.tsx → MarketerFilter`): lọc ngay trên trình duyệt theo nhãn cột MKT của các đơn trong kỳ (có mục "Chưa gán marketer"); bảng, thẻ, CSV và ô đếm theo chặng cùng lọc |
| | Giao hàng theo SP (17/12/2026, thay tab Theo dõi vận đơn) | `tabs/product-delivery-tab.tsx` | `/api/talpha/product-delivery` — tính ở `lib/talpha/product-delivery.ts`, nhận diện sản phẩm ở `lib/talpha/product-key.ts`. Từ 19/12/2026 gom theo SẢN PHẨM TRÊN CAMP (chạy A ship B): đơn → quảng cáo / UTM → tên camp → ô sản phẩm, ở `lib/talpha/camp-product.ts`; hai tên cùng một món thì khai `camp_product_aliases`. Nước quá nửa đơn không tra được camp (UAE chat-sale) vẫn gom theo hàng ship. Route `/api/talpha/tracking` (+ `/import`) VẪN CÒN: việc nền mỗi giờ, bot và nút “Đọc bảng đối tác” / “Tra WeShip ngay” của Sổ đơn gọi |
| 💼 Kế toán (ba màn tiền chỉ giám đốc, 18/12/2026; từ 23/12/2026 thêm mục con Cơ chế MKT của Quy chế — `tabs/mkt-policy-tab.tsx`, ai đăng nhập cũng đọc) | Lãi lỗ (04/11/2026) | `tabs/income-statement-tab.tsx` | `/api/talpha/income-statement` (TỔNG TEAM + kiện 3PL + sao kê + kho `operating_expenses`); khối Lãi gộp (dự kiến) = `tabs/expected-profit.tsx` (`sheet-report` + `pnl-costs`, cùng số tab P&L) |
| | Tiền COD về | `tabs/cod-recon-tab.tsx` | `/api/talpha/order-ledger` + `cod-recon` + `cod-actions` (Đài) · `cod-recon/market` (Singapore, UAE) |
| | Thanh toán quảng cáo (chỉ giám đốc) | `tabs/ads-recon-tab.tsx` | `/api/talpha/ads-recon` |
| | Tính biên lợi nhuận — `/talpha/margin-calc` (28/11/2026; chỉ giám đốc từ 18/12/2026; vào mục Kế toán 23/12/2026, trước là mục 🧮 riêng) | `tabs/margin-calc-tab.tsx` | `/api/talpha/margin-calc` — KHÔNG đọc kho số: bảng tính một combo COD trước khi chạy. Nhập giá bán theo nước (tỷ giá → VNĐ), tiền hàng theo số lượng combo (số lượng × giá vốn + phần kèm mỗi đơn, hoặc gõ thẳng), phí FFM một đơn (đóng hàng · ship đơn giao thành công · VAT phí ship · thu hộ COD cố định / % · ship đơn hoàn), tỷ lệ giao ước tính, quảng cáo (không bắt buộc — nhập MỘT trong hai ô, ô kia tự quy đổi theo combo đang chọn: tiền quảng cáo một đơn gửi đi, hoặc TỈ LỆ ADS GTC = quảng cáo ÷ doanh thu giao thành công, cùng nghĩa "% Ads/DT giao" ở Tổng quan; nhập theo tỉ lệ thì tiền quảng cáo từng combo = tỉ lệ × doanh thu giao được của combo đó — Sỹ Anh yêu cầu 30/11/2026) → biên lợi nhuận = lợi nhuận ÷ doanh thu thực thu, tính BÌNH QUÂN MỘT ĐƠN GỬI ĐI (đơn hoàn không ra tiền nhưng mất phí đóng hàng + phí ship ĐƠN HOÀN của nước đó — Saudi 6 SAR, UAE miễn phí, J&T Việt Nam 16.000đ; KHÔNG cộng phí ship của đơn giao thành công, không VAT, không thu hộ — Sỹ Anh chốt 29/11/2026, bản sáng cùng ngày cộng thêm ship chiều đi + VAT vào đơn hoàn là sai, đã bỏ; hàng hoàn về kho không mất tiền hàng), kèm trần quảng cáo một đơn, tỷ lệ giao hoà vốn, và "chi phí FFM ÷ COD" (cùng kiểu cột trong file báo giá D&T — Saudi 99 SAR giao 65%: 21,47% khi thu hộ 2% COD như bảng ước tính D&T, 22,14% khi thu hộ 3 SAR/đơn như bảng phí). Số mặc định: tiền + tỷ giá ở `markets`, phí ở `shipping_fees.<mã>` (khối phí cố định một đơn — D&T UAE / Saudi, J&T Việt Nam; hàng gửi từ TQ tính theo cân bằng tệ — Nhật, Đài Loan, Singapore — đọc thành bảng phí THEO CÂN, xem tiếp; từ 23/12/2026 không nước đang bán nào còn phải tự gõ phí). **Nhật Bản có bảng phí THEO CÂN (08/12/2026, báo giá NAZA Sỹ Anh gửi — `shipping_fees.JP` → `weightFeesFromShippingBlock()`):** khung phí đổi thành loại hàng (hàng thường 45 + 9 tệ / mỹ phẩm 55 + 13,5 tệ mỗi bậc 0,5 kg) · tỷ giá tệ (`cost_rate_rmb_vnd`) · cân 1 sản phẩm + bao bì (gam) · phí từ chối nhận 800¥ · % đơn vùng xa (× 1.600¥); bảng combo thêm cột "Cân tính cước (kg)" (để trống = số lượng × cân sản phẩm + bao bì, làm tròn lên bậc 0,5 kg; kiện cồng kềnh gõ cân thể tích D×R×C ÷ 8000). Cước và phí ủy thác thu hộ (bậc tiền COD: 480 / 570 / 810 / 1.335¥) tính cho TỪNG combo theo cân và giá bán của combo đó (`weightMarketFees()`); đơn hoàn Nhật = cước + phụ thu vùng xa + thu hộ ("thu dù khách có ký nhận hay không") + phí từ chối nhận — khác kho trong nước vì hàng gửi từ TQ, cước trả lúc gửi (cờ `ship_on_return` / `cod_on_return`; cùng cách tab Lãi lỗ tính kiện Nhật). Chưa tính: giao lại lần hai 700¥, khách trả hàng sau khi nhận, lưu kho quá 30 ngày. **Đài Loan + Singapore cũng theo cân (23/12/2026 — Sỹ Anh chỉ sheet báo giá 3PL "VẬN HÀNH CEO", mỗi nước một tab; `weightFeesFromShippingBlock()` nhận khối phí theo HÌNH, không gõ mã nước):** ĐÀI LOAN (`shipping_fees.TW`, NAZA) — chọn KÊNH GIAO: cửa hàng tiện lợi 27 / HCT 32 / Yamato 38 tệ cho 1 kg đầu, mỗi kg tiếp 15 tệ (kiện từ 3 kg: 19 tệ), phần lẻ làm tròn lên 1 kg + đóng gói hộ 3 tệ / đơn; bảng giá KHÔNG thu phí thu hộ, riêng đơn COD vượt 5.000 NT$ (HCT) / 10.000 NT$ (Yamato) phụ thu 1% tiền COD (`channels[].cod_surcharge`); vùng đảo xa +220 NT$ theo % đơn (`remote_surcharge_twd`); đơn hoàn = cước + đóng gói (NAZA thu cả kiện hoàn), nhập kho hàng hoàn miễn phí. Cước bằng ĐÚNG `naza-statement-config.ts → expectedShipFee()` của phần đối soát sao kê (test giữ hai bên bằng nhau). SINGAPORE (`shipping_fees.SG`) — chọn LOẠI HÀNG: chặng đầu 2,8 tệ (hàng đặc thù 3,5 tệ) mỗi 0,1 kg + chặng cuối 28 tệ cho 2 kg đầu, mỗi kg tiếp 6 tệ + gửi lẻ 3 tệ / đơn; thu hộ 4% tiền COD, tối thiểu 8 tệ, CHỈ đơn giao được; đơn hoàn = cước + gửi lẻ + nhập kho hàng hoàn 3 tệ; cân thể tích ÷ 6000. Cùng bảng giá mà `cod-market-ledger.ts → auditFeeLine()` soát từng dòng phí sao kê và tab Lãi lỗ ước kiện Singapore (test giữ khớp). Chưa tính ở hai nước: khách trả hàng sau khi nhận, giao lại / chuyển tiếp hàng hoàn, lưu kho. Bản lưu cũ ở trình duyệt (v1–v3) của hai nước này có ba ô loại hàng / tỷ giá tệ / phí đơn hoàn rỗng → tab tự lấy mặc định theo bảng giá, giữ nguyên giá bán + combo đã nhập (`readSaved()`, bản lưu v4). Cộng nước ĐANG CÂN NHẮC chưa có shop ở `talpha_rules.json → margin_calculator.extra_markets` (Ả Rập Saudi — bảng phí D&T Sỹ Anh gửi 28/11/2026). Người xem theo team chỉ thấy nước của team + nước đang cân nhắc. Số người dùng gõ chỉ lưu `localStorage` trình duyệt đó (mỗi nước một bảng), không ghi về máy chủ. Phần thuần + test: `lib/talpha/margin-calc.ts` · `tests/margin-calc.test.cjs` |
| 📦 Sản phẩm | Sản phẩm & Kho | `tabs/products-tab.tsx` · `tabs/products/product-detail.tsx` (chi tiết) · `tabs/ceo-smart-insights.tsx` (cảnh báo tồn kho + ROAS / biên theo khoảng ngày) | `/api/talpha/inventory` · `/api/talpha/product-profile` (20/12/2026): bấm một dòng → hồ sơ sản phẩm cho AI Chatbot (bảng `product_profiles`, ảnh ở `ai_kb_images.product_key`, migration 0017), số liệu đơn 60 ngày, combo, landing page. Bản nháp máy soạn ở `config/product_profiles_seed.json`; AI chỉ đọc hồ sơ ĐÃ DUYỆT (chỉ giám đốc duyệt), ghép vào mục `pos_sync` khi đồng bộ (`kb-sync.ts`). Mỗi món một khoá `productKey()` ở `lib/talpha/product-profile.ts` (UAE LDP chung UAE, Saudi riêng) — bảng tồn cũng gom theo khoá này. **Khuôn mới 21/12/2026** (migration 0018, `products/profile-form.tsx` · `product-images.tsx`): tên gọi · tên trong camp · từ khoá · MỘT ô nội dung chung (`## Tên mục`, mục `## KHÔNG ĐƯỢC NÓI` luôn lên đầu) · phần RIÊNG từng nước (mã nước = shop gốc của nhóm, `countryOf()`) · bằng chứng. AI chỉ đọc phần chung + phần của nước shop đó (`renderProfile(info, nước)`, `kb-sync.ts`). Hồ sơ 17 ô cũ đọc là tự chuyển (`fromLegacy`: dòng giá mở đầu bằng tên nước → nước đó, tên gọi thêm ở `product_profiles.country_names`), lưu là ghi đè bằng khuôn mới — không giữ bản cũ. Ảnh: nhiều tag (`ai_kb_images.tags`), giới hạn nước (`markets` = mã shop đã nở theo nhóm), thứ tự (`sort_order`); đường gửi ảnh hiện tại bỏ ảnh Giấy chứng nhận và ảnh khác nước — gửi theo tag là việc của luồng chat. **Combo trên dashboard** (21/12/2026, migration 0020, bảng `product_combos` — `lib/talpha/product-combo.ts` thuần + `product-combo-store.ts`, route `/api/talpha/product-combos`, `products/combo-list.tsx` · `combo-parts.tsx`): kho POS chỉ có món lẻ, nên camp bán bộ (vd. "Birthstone - combo") tạo một món ảo ở thẻ "Combo" trên đầu tab — khoá `productKey(shop, tên)`, vào `productShops()` như món POS nên có hồ sơ, ảnh, camp chọn được như thường. Combo khai các món lẻ POS (variation + số lượng, ghi được "mẫu" như January) để sau này lên đơn tách ra món lẻ (`partsForOrder`) — luồng lên đơn CHƯA đọc combo. Tên combo trùng món POS bị chặn; bỏ combo là xoá mềm (`deleted_at`), tạo lại cùng tên thì hồi lại |
| 👤 Marketer | Marketing & Ads | `tabs/marketing-tab.tsx` | `/api/query` (số Meta) + `sheet-report?from&to` (từng người, KPI) + `marketer-perf?from&to` (bảng người khi xem theo team, dòng "đã tính cho…") — bảng người là số của vòng báo cáo, tách cột Facebook / TikTok (23/12/2026) |
| 🎯 Quảng cáo | Chi phí quảng cáo | `tabs/ad-spend-tab.tsx` | `/api/talpha/ad-spend` — theo ngày / TKQC / camp từ kho số; bảng "Theo marketer" từ bản số theo nước của vòng báo cáo, cùng số Tổng quan + Telegram (23/12/2026) |
| | Ads Command Center | `app/talpha/ads-command-center/page.tsx` (+ `_components/`) | `/api/talpha/realtime` |
| | Sức khoẻ quảng cáo | `tabs/ad-health-tab.tsx` | `/api/query` |
| 👥 Khách hàng | Khách hàng · Market Intel | `tabs/customer-tab.tsx` · `market-intel-tab.tsx` | `/api/query` |
| | Chân dung khách (21/12/2026) — `/talpha/customer-portrait` | `tabs/customer-portrait-tab.tsx` | `/api/talpha/customer-portrait` (lib `lib/talpha/customer-portrait.ts`; `?part=meta` hỏi Meta tuổi × giới tính) |
| | Tệp khách (14/11/2026) — `/talpha/customer-segments` | `tabs/customer-segments-tab.tsx` | `/api/talpha/customer-segments` (đọc `config/customer_segments.json` — số tham chiếu, không phải số bán hàng) |
| | Soi đối thủ (15/11/2026) — `/talpha/competitor-research` | `tabs/competitor-research-tab.tsx` | `/api/talpha/competitor-research` (đọc `config/competitor_research.json` + ảnh `public/competitor-research/` — kết quả soi nhóm bán khác) |
| 💬 Tin nhắn & Chatbot (gộp 23/12/2026) → thư mục con 💬 Tin nhắn (17/11/2026, leader + giám đốc) | Tin nhắn — `/talpha/messages` | `tabs/messages-tab.tsx` (+ `tabs/messages/`) | `/api/talpha/messages` — hộp thư Pancake CHỈ ĐỌC từ database (bảng `pancake_*`, migration 0004); việc nền `sync/talpha/pancake_inbox_sync.py` tự kéo 30 phút/lần (`sync_every_minutes`) mọi page các token Pancake (Khoá kết nối: Token Pancake, 2, 3 — gói cước tính theo page, page ngoài gói báo mã 121 và bị bỏ qua) thấy, giữ 180 ngày (`talpha_rules.json → pancake_inbox`). Nút "Tải tin mới" → `pancake_sync_runs` (migration 0007, `lib/talpha/inbox-sync.ts`): lượt kéo kế tiếp nhận yêu cầu (VPS timer mỗi phút `--if-due`, Docker nhặt mỗi 15 giây), tab hỏi trạng thái tới khi xong rồi đọc lại. Leader chỉ thấy page gán nước của team (gán theo tên page trong tên camp / đuôi mã nước); page chưa gán chỉ giám đốc. Gán NGƯỜI PHỤ TRÁCH + TAG NỘI BỘ cho hội thoại (migration 0005, `lib/talpha/inbox-meta.ts` · `inbox-rules.ts`) — chỉ gán cho người xem được nước của hội thoại; mọi lần gán / gắn ghi `inbox_events` để tính KPI (hội thoại hết hạn giữ thì xoá, nhật ký giữ). Bộ lọc nước · page · tag · người là ô chọn gõ-để-tìm (`components/ui/searchable-select.tsx`); tìm không dấu (unaccent, migration 0006). Dữ liệu thử máy dev: `ops/dev/seed_inbox_demo.py` |
| 🕒 Chấm công (20/11/2026, MỌI người đăng nhập) | Chấm công — `/talpha/attendance` | `tabs/attendance-tab.tsx` (+ `tabs/attendance/`) | `/api/talpha/attendance` — bảng `attendance_punches` (migration 0008, sổ CHỈ THÊM). Mỗi người tự bấm "Chấm vào" / "Chấm ra" cho CHÍNH MÌNH: máy chủ soát IP (nginx ghi đè `X-Real-IP`) thuộc mạng văn phòng và / hoặc toạ độ GPS trình duyệt gửi nằm trong bán kính điểm văn phòng — cách soát khai ở `/admin/attendance` (bảng `attendance_settings`). Vào / ra XEN KẼ, một ngày nhiều ca (vào → ra → vào → ra…; giờ làm = tổng các ca, `punchAllowed` / `buildSessions`). **Giờ làm TẠM TẮT** (20/11/2026, `talpha_rules.json → attendance.schedule_enabled = false`): lịch chỉ còn đủ vào – ra / đang làm / thiếu chấm + tổng giờ, Quản trị ẩn khung Giờ làm; bật `true` là có lại đúng giờ / muộn / về sớm / vắng (tính từ lần chấm đầu tiên của từng người, ngày trước đó không tính vắng) và khung Giờ làm — giờ đã lưu vẫn giữ. Lịch tháng màu theo trạng thái; bấm ngày xem từng lần chấm (IP, vị trí, khoảng cách). Giám đốc: chọn người xem lịch, bảng cả công ty, CHẤM BÙ (bắt buộc lý do) và HUỶ lần chấm sai (giữ dòng, ghi ai huỷ + lý do). Tab riêng của người dùng (`PERSONAL_TABS`, `lib/talpha/personal-tabs.ts`): người chưa có team / vai lạ vẫn thấy. Phần thuần + test: `lib/talpha/attendance-rules.ts` · `tests/attendance.test.cjs`; đụng kho: `attendance.ts`; bản đồ: `components/ui/mini-map.tsx` (ô ảnh OpenStreetMap lấy qua máy chủ — `attendance/tile`, không thư viện). Tháng + người trên địa chỉ: `?month=2026-11&user=<id>` |
| 💬 Tin nhắn & Chatbot → thư mục con 💁 Chatbot Sỹ Anh (22/12/2026, mặc định chỉ giám đốc — CHƯA bật) | Hai tab từ 28/12/2026: Tổng quan (có quản lý page) · Cài đặt chung (Luật chat chung · Chạy thử · Dạy AI) — `/talpha/chatbot-overview`, `/talpha/chatbot-settings`; link cũ của các tab đã gộp vẫn mở đúng chỗ | `tabs/chatbot-sy-anh/*.tsx` (Dạy AI dùng lại tab của 🧠 AI Chatbot; nhật ký xem ở 🧠 AI Chatbot → Nhật ký AI) | `/api/talpha/ai-chatbot/sy-anh` + các route của 🧠 AI Chatbot. AI chat THAY Botcake, cùng bộ máy `lib/ai-chatbot/`: chào khách mới bằng sản phẩm chính của page (giá + ảnh từ hồ sơ ĐÃ DUYỆT ở Sản phẩm & Kho), nhắc khách im 1 · 4 · 20 giờ, trả lời bình luận, luật chat chung + luật riêng page (màn Hàng chờ sale bỏ 28/12/2026 — bảng `sale_queue` vẫn ghi). Bảng `sale_queue`, `ai_bot_followups`, `ai_bot_comments` (migration 0018). Pancake vẫn là đường ống; phải tắt kịch bản Botcake của page trước khi Gửi thật. Tài liệu: `docs/ai-chatbot/CHATBOT-SY-ANH.md` |
| 🔔 Thông báo (22/12/2026; thư mục, chỉ giám đốc) | 2 tab từ 23/12/2026, cùng component + cùng sổ: Cập nhật hệ thống — `/talpha/system-updates` (chỉ dòng agent `guardian`) · Cảnh báo — `/talpha/risk-alerts` (7 agent quét mỗi giờ) | `tabs/risk-alerts-tab.tsx` | `/api/talpha/risk-alerts` — sổ cảnh báo (bảng `risk_alerts`, migration 0019) do 7 AGENT ghi mỗi giờ phút :45 (`talpha-risk.timer` → `ops/deploy/risk-scan.sh`; Docker: việc `canh_bao`): Hệ thống & dữ liệu · Quảng cáo · Đơn hàng · Giao hàng · Tiền COD · Tồn kho · Lợi nhuận (`lib/talpha/risk/agents/*.ts`, hàm thuần). Agent KHÔNG tự tính số: lượt quét gọi chính các route của dashboard bằng chìa nội bộ, 2 route một lúc (`risk/engine.ts` · danh sách route ở `risk/sources-plan.ts`: sync-health, refresh, ads-alerts, ad-accounts, people-health 7 ngày (23/12/2026), inventory, targets, sheet-report 7 ngày trọn / 7 ngày trước / tháng này, pnl-costs, income-statement, order-ledger, và mỗi nước product-delivery 45 ngày + 7 ngày, cod-recon/market, order-ledger/market) rồi so với ngưỡng ở `talpha_rules.json → risk_alerts`. Mỗi cảnh báo là một RỦI RO GỘP theo nước (khoá đứng yên, vd `delivery:failed:AEL`), có mức Nguy cấp / Cần xử lý / Theo dõi, tiền đang rủi ro, việc cần làm, nút mở đúng màn xử lý. Lượt sau không còn thấy thì tự đóng — trừ khi agent đó lượt này không đọc đủ nguồn (giữ nguyên, màn ghi rõ agent nào bị che mắt). "Đã nắm" (kèm ghi chú) đẩy xuống nhóm riêng; nặng lên một mức hoặc quay lại sau khi đóng thì tự nổi lại. Chấm đỏ trên menu = số Nguy cấp + Cần xử lý chưa ai nhận. Nút "Quét ngay" chạy một lượt (1–2 phút). Agent Hệ thống báo thêm từ 23/12/2026 (nguồn `people-health`): mã người chạy lạ trên camp đang tiêu tiền · tên gắn trên đơn POS / tài khoản lên đơn chưa có trong danh bạ · TKQC đang tiêu tiền bỗng mất dấu · TikTok quá 12 giờ không có số mới; cảnh báo xử lý ở trang Quản trị ghi `tab: "admin:<slug>"` nên nút mở thẳng `/admin` → Nhân sự / TKQC. Test: `tests/risk-alerts.test.cjs` |
| 🔔 Thông báo → Cập nhật hệ thống (28/12/2026) | Mở đầu bằng **Bản cập nhật**: mỗi lượt deploy thành công một bản, ghi chú xếp theo Tính năng mới · Giao diện · Bản vá lỗi · Hệ thống & độ mượt · Số liệu & cấu hình; lượt cài chết dở hiện là "Bản cài hỏng". Nguồn: sổ `data/releases/` (`ops/releases/record.py` ghi lúc deploy) → `/api/talpha/system-releases`. Màn thứ hai **Sự cố & tự sửa** = dòng agent `guardian` của `risk_alerts` như trước. |
| 📒 Sổ tay quản lí → Quân sư AI (22/12/2026; thư mục, chỉ giám đốc) | `/talpha/advisor` | `tabs/advisor-tab.tsx` | `/api/talpha/advisor` — bản tham mưu AI lập mỗi sáng 07:50 (`talpha-advisor.timer` → `ops/deploy/advisor-brief.sh`; Docker: việc `quan_su`) từ số các màn + cảnh báo đang mở: nhận định · việc hôm nay (tích được) · định hướng · kế hoạch. Bảng `advisor_briefs` (migration 0020). Code `lib/talpha/advisor/`; AI = DeepSeek khoá Hỏi AI, lỗi thì bản dự phòng dựng bằng luật. Mỗi bản AI trả kèm kết quả soát số (`advisor/verify.ts`, soát lúc đọc): số AI viết mà không có trong số gốc tô cam, số bị nói sai kỳ tô đỏ |
| 📒 Sổ tay quản lí → Agent kế toán (23/12/2026, chỉ giám đốc) | `/talpha/accounting-audit` | `tabs/accounting-audit-tab.tsx` | `/api/talpha/accounting-audit` — mỗi sáng 08:05 (`talpha-accounting.timer` → `ops/deploy/accounting-audit.sh`; Docker: việc `ke_toan`) đọc JSON các màn Kế toán + Sổ đơn hàng rồi soát 4 nhóm: các màn có khớp nhau · sao kê đối tác · tiền về tay · lãi lỗ. Luật soát là hàm thuần `lib/talpha/accounting-audit/audit.ts`, ngưỡng ở `talpha_rules.json → accounting_audit`. AI chỉ viết đoạn tóm tắt, có số lạ thì bỏ (`summary.ts`). Lưu 30 lượt + dấu "đã xử lý" ở `app_documents` dòng `accounting_audit`; lỗi nguy cấp ghi MỘT dòng ở Thông báo (agent `accounting`). Chỉ đọc sổ kế toán, không sửa |
| 💬 Tin nhắn & Chatbot → thư mục con 🧠 AI Chatbot (25/11/2026; từ 21/12/2026 leader, marketer, sale có Tổng quan AI · Cài đặt theo page · Nhật ký AI của nước mình — sửa page + Cài đặt chung chỉ giám đốc) | Tổng quan AI · Cài đặt theo page (29/11/2026, slug `ai-knowledge`; từ 21/12/2026 mỗi page ba tab: Sản phẩm & camp — món mặc định của page + camp chạy về page (so tên page ở ô sau ô sản phẩm, `camp-match.ts → pageOfCamp`) + dòng gập camp nhắn tin cùng nước chưa nhận ra page (`campUnmatched`) — ai thấy camp nào (marketer camp mang tên mình) chọn món được; camp = có khách nhắn 7 ngày qua (`fb_ads_all`) + camp nhắn tin đang bật mà nút **Tải camp mới** hỏi thẳng Meta lúc bấm (25/12/2026 — camp vừa lên, chưa có khách; bảng `ai_meta_camps`, migration 0026, `lib/talpha/meta-camps.ts` + `meta-camps-store.ts`; quảng cáo lạ lúc chat cũng tự tra Meta ra camp) · Cài đặt — chế độ, câu chờ, phần Nâng cao gập lại, Kết nối · Chạy thử; nút ⋯ giữ Sao chép / Xoá) · (tab Camp → Sản phẩm `ai-camps` bỏ 21/12/2026 — gộp vào tab của page; route `/api/talpha/ai-camps` giữ) · Nhật ký AI (lọc Quyết định → "Chưa trả lời": AI không trả lời hoặc chỉ một phần, mỗi lượt kèm câu chưa trả lời được — thay tab AI Learning, bỏ 21/12/2026) · Cài đặt chung · Khách hẹn (21/12/2026, slug `ai-reservations` — khách hẹn mua sau, chưa có SĐT cũng ghi (AI cố xin SĐT): link page / hội thoại, tên Facebook, tên nhận, địa chỉ, số lượng, ngày lên đơn; xếp ngày gần nhất trước, xoá là xoá hẳn; bảng `ai_reservations`, migration 0021; ai thấy Nhật ký AI thì thấy, route lọc theo nước) · Chăm khách (22/12/2026, slug `ai-nurture` — AI chấm tỷ lệ chốt 0–100 các hội thoại page nhắn cuối rồi khách im; khách đủ điểm nhận 3 tin theo giờ của khách: chào buổi tối 20:00 (tầm ăn tối xong) · chúc buổi sáng + chào hàng 08:30 · sáng hôm sau nữa, chỉ trong khung 24 giờ của Facebook (khách từ quảng cáo tới 7 ngày); khách mới hỏi một lần thì không chấm, không liệt kê; nút xoá xoá hẳn khỏi danh sách; bật Tắt / Thử / Gửi thật theo page — chỉ giám đốc; bảng `ai_nurture`, migration 0023 + 0024; luật `ai_chatbot.nurture`) · Điền đơn POS (22/12/2026, ô trong Cài đặt của page — đơn POS tạo từ chat chỉ có tên + SĐT → AI điền địa chỉ, tỉnh / quận / khu, ghi chú, người nhận, Marketer; không đụng hàng / tiền / trạng thái; Tắt / Thử / Ghi thật theo page; bảng `ai_pos_fills`, migration 0025; luật `ai_chatbot.pos_fill`) · Tra địa chỉ (25/12/2026, nước khai `order_countries[*].lookup_country` — UAE + UAE LDP: khách gõ địa chỉ thiếu emirate / khu hoặc sai chính tả → AI xin tra tên khu, máy hỏi bản đồ OpenStreetMap — chỉ TÊN NƠI, không tên / SĐT / số nhà; `address-lookup.ts`, luật `ai_chatbot.address_lookup` — rồi AI đọc lại một dòng địa chỉ và hỏi khách đúng chưa; nhiều nơi trùng tên thì hỏi khách chọn; khách xác nhận xong bước Điền đơn POS nhận phần shop bổ sung) — `/talpha/ai-overview` … `/talpha/ai-nurture` | `tabs/ai-chatbot/*.tsx` + `tabs/ai-chatbot/pages/*` | `/api/talpha/ai-chatbot/{stats,pages,knowledge,images,tests,logs,settings,sandbox,conversation,worker,reservations,nurture}` + webhook `/api/webhooks/pancake`. Chỉ page ĐÃ CHỌN ở "Cài đặt theo page" mới được AI xét (page rác bỏ qua); mỗi page có cài đặt riêng (giọng, giờ làm việc, câu báo chuyển Sale, chủ đề cấm, chế độ thử / gửi thật), kiến thức theo loại (sản phẩm, dịch vụ, chính sách, hướng dẫn sử dụng, FAQ, trả lời nhanh Pancake), ảnh sản phẩm + phản hồi, chạy thử + bộ câu hỏi mẫu, sao chép từ page khác (migration 0011). Sổ luật POS đã bỏ. **AI tự lên đơn** (migration 0012, mặc định tắt, bật từng page): hỏi thông tin → soát SĐT / địa chỉ theo nước → khách xác nhận → tạo đơn POS "Mới" + Telegram Sale (bảng `ai_order_drafts`). AI trả lời tin Pancake mà luật POS KHÔNG xử lý, CHỈ khi có dữ liệu trong Kiến thức (sản phẩm POS + file "Trả lời nhanh" Pancake tải lên ở tab Kiến thức — `kb-quick-replies.ts` + mục học từ TIN MẪU phía page trong `pancake_messages` — `lib/ai-chatbot/kb-chat.ts`, 28/11/2026); thiếu → tag "Bot AI - Cần hỗ trợ" + Telegram + ghi câu chưa trả lời được (`ai_learning_*`, xem ở Nhật ký AI). Code `lib/ai-chatbot/` (router.ts = mọi quyết định), bảng `ai_*` (migration 0009), luật `talpha_rules.json → ai_chatbot`, worker trong tiến trình dashboard. Mặc định TẮT + shadow (không gửi). Tài liệu: `docs/ai-chatbot/` |
| 📒 Sổ tay quản lí → Agent chốt đơn (30/12/2026, chỉ giám đốc) | `/talpha/closing-coach` | `tabs/closing-coach-tab.tsx` | `/api/talpha/closing-coach` — mỗi sáng 08:20 (`talpha-closing-coach.timer` → `ops/deploy/closing-coach.sh`) đọc lịch sử chat của Chatbot Sỹ Anh (`ai_bot_runs` + `pancake_messages`), nối đơn POS, đếm phễu (`lib/talpha/closing-coach/analyze.ts`), AI chuyên gia sale đề xuất cách tăng tỷ lệ chốt kèm hội thoại dẫn chứng (`report.ts`). Chỉ đọc; sổ là dòng `closing_coach` của `app_documents` |
| 📒 Sổ tay quản lí → Hỏi AI (15/11/2026, chỉ giám đốc; trước 23/12/2026 là mục riêng 🤖 Hỏi AI) | Hỏi AI — `/talpha/ask-ai` | `tabs/ask-ai-tab.tsx` | `/api/talpha/ceo-ask` (Gemini viết SQL chỉ đọc; model chọn ở Khoá kết nối → tab Gemini). Nút "Khoá AI" (16/11/2026): khoá Gemini riêng chỉ lưu localStorage của trình duyệt đó, có thì thắng khoá mặc định — `lib/talpha/gemini-key.ts` |

Tab lớn tách component con vào thư mục cùng tên cạnh file tab (`tabs/cod-recon/`, `tabs/order-ledger/`,
`tabs/tracking/`, `tabs/income-statement/`, `tabs/ads-recon/`, `tabs/products/`) — file `*-tab.tsx` vẫn là cửa vào.

Ngoài shell còn `/login` và `/admin` (người dùng, nhân sự, TKQC, thị trường, khoá kết nối, chấm công). **TKQC tự động** (04/11/2026):
mọi TKQC các token Meta đọc được; chỉ loại "vào báo cáo" cộng vào số — `fb_ads_data` là view lọc theo loại,
chi tiêu đủ mọi TK ở `fb_ads_all`. Xem `sync/core/ad_accounts.py`.

**Mốc gốc 15/09/2026** (`talpha_rules.json → report_start_date`, Sỹ Anh chốt 25/09/2026):
tab Tổng quan · P&L · P&L theo SP · Marketing · Chi phí quảng cáo không tính ngày trước mốc
(`FLOOR_TABS` trong shell) — chọn sớm hơn mốc thì tự kéo về. **Khoảng ngày mặc định** (15/11/2026, Sỹ Anh chốt): **tháng này** (ngày 1 → hôm nay) cho MỌI tab — danh sách dài là trang nặng. Việc cần làm của tháng trước không mất: cảnh báo ở Theo dõi vận đơn soát mọi kiện đã nạp (danh sách thì chỉ kiện lên đơn trong khoảng; đơn POS Đài nạp lùi 60 ngày cho cảnh báo), Đòi tiền NAZA / kỳ sao kê tính mọi đơn. Đã chọn ngày (`?from=&to=`) thì áp cho mọi tab. Tab
vận hành (Sổ đơn, Tiền COD về, Vận đơn, Kho, Khách hàng) không chặn: đơn cũ còn chờ thu tiền.

**Tổng quan đọc bảng số TỔNG TEAM, không tự tính** (`monthly_report_tabs` — format_all.py ghi cùng lúc với
file Sheet; trước 04/11/2026 route đọc thẳng file Sheet). Trước 25/09/2026 tab tính lại từ BigQuery theo
luật riêng (doanh thu chỉ đơn đã giao, tên marketer là tên tài khoản POS, không mốc ngày) nên
lệch Sheet cả trăm triệu. Muốn đổi cách tính thì sửa `format_all.py` — Sheet, bot Zalo và
tab đổi theo cùng lúc.

**Tab NƯỚC của TỔNG TEAM = mọi đơn đã chốt của shop POS nước đó** (Sỹ Anh chốt 29/11/2026: "theo thị trường
không cần có tag mkt mới đẩy doanh số lên, lấy hết doanh số trong POS") — gồm cả đơn "(không gán)"
(`report_tables.team_summary_tabs`). Tab "Tổng" và tab từng người KHÔNG đổi: vẫn chỉ người trong team. Nên
**cộng các tab nước = Tổng + (không gán)**, lớn hơn ô Doanh số đầu tab Tổng quan. Đọc tab nước: bảng Theo thị
trường (Tổng quan), P&L theo thị trường, Lãi lỗ (doanh số + ads từng nước, chia chi phí chung), số "cả team" của
leader (cộng tab nước team cầm), số đầu tin bot Zalo từng nước (người trong team + ô không gán của
`market_monthly_reports`). Lãi dự kiến ở Kế toán → Lãi lỗ / P&L vẫn tính trên doanh số dòng Tổng
(`lib/talpha/pnl-expected.ts`: ngày nào tab nước lớn hơn dòng Tổng thì nhân tỉ lệ giao bình quân của ngày đó).
Tháng ghi trước 29/11/2026 giữ luật cũ (tab nước chỉ người trong team) tới khi dựng lại:
`TALPHA_REPORT_MONTH=YYYY-MM python format_all.py`. Tiền ads KHÔNG đổi: vẫn chia theo ô đầu tên campaign —
camp landing UAE còn ghi `UAE/…` thì tiền vẫn về UAE chứ không về UAE LDP.

**"DS giao TC" của TỔNG TEAM = theo HÃNG VẬN CHUYỂN, không theo trạng thái ghi trên POS** (Sỹ Anh chốt 29/11/2026:
"số giao thành công lấy từ API của bên vận chuyển để được số mới nhất và chính xác nhất") —
`ops/talpha_reports/carrier_delivery.py`, gọi từ `report_data.collect_cells`. Vòng báo cáo KHÔNG gọi hãng lần nữa:
đọc đúng các sổ mà Theo dõi vận đơn / Sổ đơn / Tiền COD về / Lãi lỗ đang đọc (bảng `app_documents`: `tracking`,
`tracking_sg`, `tracking_jp`, `tracking_ae`, `tracking_ael`; bảng `partner_orders`). UAE + UAE LDP: WeShip, nối chắc
bằng mã AWB trên đơn POS. Việt Nam: giữ trạng thái POS (shop nối thẳng J&T). Đài / Sing / Nhật: đơn POS không
mang mã vận đơn và mã đơn 3PL (T1934, S1172…) không phải mã đơn POS → nối kiện với đơn bằng SỐ ĐIỆN THOẠI khách +
ngày lên đơn gần nhất + tiền COD (`talpha_rules.json → tracking.order_match`; đo 29/11: nối 98–99% đơn). Luật chọn
như Lãi lỗ: hãng đã kết thúc thì tin hãng → chưa thì POS ghi kết thúc → còn lại chưa giao. Số đo 29/11/2026 tháng 11
(POS → hãng): UAE 118,9 → 132,4 triệu · UAE LDP 0,7 → 6,0 · Đài 9,6 → 26,1 · Sing 0 → 14,9 · Nhật 0 → 7,2. Cuối log
vòng báo cáo có dòng `GIAO TC THEO HANG: <shop> …` (nối được bao nhiêu kiện, lệch POS chỗ nào) và CANH BAO khi một
shop không nối được kiện nào. Sổ vận đơn làm tươi MỖI GIỜ phút :10 (`talpha-tracking.timer`, trước đó 06:00 + 21:30)
để kịp vòng báo cáo phút :20. CHƯA đổi: các màn tự tính từ kho số (Marketer, CEO hỏi, Tiền COD về Đài bước
"đơn đã giao") vẫn đọc `status_category = 'GIAO_THANH_CONG'` của POS.

Các tab **bỏ qua bộ chọn ngày** (`IGNORES_DATE_RANGE`): Ads Command Center và Sức khoẻ
quảng cáo có cửa sổ thời gian cố định trong view; Thanh toán quảng cáo lấy kỳ từ chính
file sao kê; Tệp khách và Soi đối thủ là số tham chiếu theo từng bản đo / bản soi; Tin nhắn xếp theo tin
mới nhất; Chấm công có ô chọn tháng riêng; Tính biên lợi nhuận là bảng tính, không theo ngày.

**Tệp khách (Sỹ Anh yêu cầu lưu 14/11/2026)** — nghiên cứu thị trường để tham chiếu khi chọn
tệp chạy quảng cáo: người Việt / Phi / Indo ở Đài Loan, Nhật Bản, Singapore. Mỗi tệp có số
người theo thống kê nhà nước (Bộ Lao động Đài Loan, Cục Xuất nhập cảnh Nhật; Singapore chỉ có
ước tính đại sứ quán) và quy mô đối tượng Facebook đo trong Ads Manager (khoảng thấp–cao, tách
nam nữ, 4 nhóm tuổi), kèm bảng theo thành phố / tỉnh / loại visa, xu hướng nhiều năm, nhận định
thứ tự ưu tiên và nguồn. Số nằm ở `config/customer_segments.json`: **mỗi lần đo lại thêm một bản vào ĐẦU
mảng `snapshots`, không sửa bản cũ** (tab có ô chọn bản đo khi có từ hai bản). Khoá thị trường là
mã nước của dashboard (TW · JP · SG), khoá tệp là VN · PH · ID. Hàm thuần + kiểu ở
`lib/talpha/customer-segments.ts` (test `tests/customer-segments.test.cjs` soát cả khuôn file). Leader và
marketer thấy tab, route cắt thị trường theo team như mọi route gộp nhiều nước.

**Soi đối thủ (Sỹ Anh yêu cầu 15/11/2026)** — kết quả soi nhóm bán khác để chọn hàng và học cách chạy
quảng cáo. Bản đầu: **Team 5 KIOT Taiwan** (soi 12/11/2026) — kho Pancake POS của nhóm đó (shop
1021976535, chỉ thấy tồn kho, không thấy đơn và giá), 24 kênh TikTok bán các sản phẩm top, Meta Ad
Library Đài Loan. Tab có: đọc nhanh, tổng quan kho, top xuất 7 ngày, tín hiệu (đặt thêm hàng, đang
test, hoàn cao, ôm tồn), **thư viện 35 sản phẩm có ảnh + link spy** (kênh TikTok, video top, tìm
TikTok, Ad Library), công thức quảng cáo, Facebook, kế hoạch áp dụng. Số ở `config/competitor_research.json`:
**mỗi lần soi thêm một bản vào ĐẦU mảng `snapshots`, không sửa bản cũ**; mỗi bản gắn một thị trường
(`market`, mã nước dashboard) để route cắt theo team. Ảnh ở `dashboard-ui/public/competitor-research/<nguồn>/`
(ảnh tĩnh, không qua đăng nhập — chỉ để ảnh quảng cáo công khai). Hàm thuần + kiểu ở
`lib/talpha/competitor-research.ts` (test `tests/competitor-research.test.cjs` soát khuôn file và ảnh có thật).
Lịch tự soi lại hằng tuần chạy trên máy Mac của Sỹ Anh (Claude, thứ Năm 9:00), báo cáo tuần lưu ở
`~/Desktop/AI Phân tích Ads SP/KIOT TAIWAN/theo-doi/` — chưa tự đẩy vào file này.

**Mục Kế toán (Sỹ Anh chốt 07/10/2026, thêm Lãi lỗ 04/11/2026)** = Lãi lỗ + Tiền COD về (tên cũ "Đối soát COD") + Thanh toán
quảng cáo (tên cũ "Đối soát chi phí QC"). Từ 23/12/2026 có thêm Tính biên lợi nhuận (bảng tính trước khi chạy, không theo kỳ)
và Cơ chế MKT (văn bản). Hai màn Tiền COD về + Thanh toán quảng cáo cùng trả lời *tiền thật có khớp không*, cùng
cách làm (tải sao kê → máy soát → gõ số ngân hàng), cùng tính theo kỳ.

* Tiền COD về: leader nước đó + giám đốc kiểm soát chung — leader xem, tải sao kê NAZA, nhập
  tiền về. Không có vai trò kế toán riêng. Sale không vào; ghi tiền về / hỏi / bỏ qua khoản
  lệch bị chặn ở `cod-actions` (`canWriteCodAction` trong `access-rules.ts`).
* Đòi NAZA tiền đơn quá hạn **ở lại Sổ đơn hàng** (khung "Đòi tiền NAZA"): việc theo từng đơn,
  cần tên khách + số điện thoại ngay cạnh, và sale cũng phải làm được. Lần đầu tách Đơn hàng /
  Đối soát đã phải gộp lại vì người dùng nhảy qua nhảy lại giữa hai màn cho cùng một đơn.
* **Lãi lỗ** (Sỹ Anh chốt 04/11/2026) đứng đầu mục — một góc nhìn đủ về kết quả kinh doanh:
  Doanh số (TỔNG TEAM) → Doanh thu (tiền COD kiện giao thành công; kiện đang đi × tỉ lệ giao thật
  của nước, đo trên kiện lên đơn 90 → 21 ngày trước) → − Giá vốn → − Chi phí 3PL (vận chuyển +
  thao tác · thu hộ COD · phí hàng hoàn · chênh tỷ giá 3PL quy đổi; phí thật từ sao kê, thiếu thì
  ước) → − Chi phí khai thác (= tiền ads + chi phí vận hành nhập tay) → Lợi nhuận sau cùng. Luôn
  hai mức: dự kiến và tối thiểu (coi mọi kiện đang đi là hoàn). Đơn hoàn theo cơ chế từng 3PL
  (`shipping_fees`): Đài/Sing/Nhật mất giá vốn nếu không gửi lại (hàng hoàn còn hạn lưu kho được
  liệt kê riêng), UAE hàng về kho D&T nên không mất. Luật số ở `talpha_rules.json → income_statement_rules`.
  Mọi vai xem nước của team mình; từng khoản vận hành (lương từng người) chỉ giám đốc thấy và ghi.
  Tab P&L (mục Báo cáo) giữ nguyên làm số tạm tính nhanh (coi mọi đơn giao hết).
* Thanh toán quảng cáo vẫn chỉ giám đốc: thẻ và TKQC chạy chung cả công ty, không chia theo team.
  Không đặt tên "Chi phí quảng cáo" — trùng tab trong mục Quảng cáo (*tiêu bao nhiêu, ROAS*),
  trùng tên là sớm muộn có người đem số đối soát đi tính ROAS.

---

## 5. Tầng API

### `/api/query` — cổng SQL dùng chung của 4 tab

Chỉ nhận `SELECT` / `WITH`; chặn `;` và toàn bộ DDL/DML bằng danh sách từ khoá cấm. Câu chạy bằng vai
CHỈ ĐỌC của Postgres (đăng nhập riêng, transaction READ ONLY, tối đa 30 giây, `RESET ALL` trước khi trả kết nối).
Phải đăng nhập (proxy.ts). Người chỉ xem một phần nước: mỗi bảng trong câu bị thay bằng câu con
đã lọc nước (`vw_orders_std.market`, `sale_order.shop_label`, `order_items` theo shop, chi tiêu
Meta theo nước ở tên campaign); bảng gộp mọi nước (`vw_attribution_quality`) và mọi đường vòng
(bảng khác, bảng hệ thống `pg_*`, `information_schema`, nháy kép, chuỗi `$$`, hàm chạy câu SQL nằm
trong chuỗi) bị từ chối; vai `talpha_readonly_market` của họ cũng chỉ được database cho đọc 5 bảng lọc được.

### `/api/talpha/*`

| Route | Việc | Ai gọi |
|:--|:--|:--|
| `realtime` | Meta + POS live, dựng số Ads Command Center | Giao diện, bot WA |
| `inventory` | Tồn kho POS live; POS chết → snapshot kho số | Giao diện, bot WA |
| `order-ledger` | Sổ đơn Đài: mỗi đơn một dòng, khách + tiền + vòng đời (bảng NAZA + sao kê). `?from&to` (27/10/2026): `rows` chỉ còn đơn lên trong khoảng (`filterByOrderDate`); kỳ sao kê, Đòi tiền NAZA, cảnh báo vẫn tính mọi đơn. Không có `from` (Tiền COD về) = mọi đơn | Giao diện |
| `order-ledger/market?market=SG\|AE` | Sổ đơn Singapore, UAE (29/09/2026): đơn + khách + hàng + trạng thái giao + đèn việc phải làm; `&from&to` (27/10/2026) chỉ giữ đơn lên trong khoảng đang chọn — ô đếm, tỉ lệ giao/hoàn theo đó; cùng nguồn `loadMarketShipments` với Theo dõi vận đơn và Tiền COD về. Hàng: Sing ở cột SKU bảng đối tác, UAE ở `order_items`. `nguon.hang` + `nguon.tra_duoc` (30/11/2026) cho hàng ô “Theo hãng vận chuyển” và nút “Tra WeShip ngay”. Đơn “Mới” trên POS nạp thêm (02/12/2026, `loadPosDraftShipments`, nhãn “Chưa xác nhận”; đọc hỏng → `canh_bao_don_moi`). Chưa có sao kê nên chưa có cột tiền về | Giao diện (nút Đài Loan / Singapore / UAE) |
| `cod-recon` | Khớp sao kê 3PL với đơn đã giao | Giao diện |
| `cod-recon/market?market=SG\|AE` | Tiền COD về nước ngoài Đài, bước 1 (26/09/2026): tiền còn ở đâu — đã giao / chưa giao / hoàn-huỷ. SG đọc bảng đối tác + 17TRACK, UAE (từ 28/09/2026) đọc đơn POS + trạng thái tra ở WeShip — cả hai chung `lib/talpha/tracking-market.ts` với Theo dõi vận đơn. Bước 2 (08/10/2026): POST tải sao kê / DELETE xoá kỳ, kho riêng `cod_statements_<sg|ae>` (bảng `app_documents`), nhận file NAZA hoặc bảng .xlsx/.csv có mã vận đơn + tiền COD, khớp từng đơn (`lib/talpha/cod-statement-market.ts`); sổ cùng bố cục Đài — việc hôm nay, ngân hàng, luồng tiền, máy soát, tỷ giá (`lib/talpha/cod-market-ledger.ts`, ghi việc qua `cod-recon/market/actions`) — xem `docs/COD_RECONCILIATION.md` | Giao diện (nút Đài Loan / Singapore / UAE, nút “Tải sao kê …”) |
| `tracking` · `tracking/import` | 17TRACK + nạp bảng đơn đối tác. `?market=SG`: Singapore sổ riêng (kho `tracking_sg`), đơn đọc từ bảng `partner_orders`. `?market=AE` (28/09/2026): UAE không có bảng đối tác, 17TRACK không có hãng — đơn đọc từ POS (mã AWB ở `sale_order.partner → extend_code`), POST tra thẳng trang WeShip `portal.weshipme.com/tracking` (`lib/talpha/weship.ts`, miễn phí, không quota), sổ `tracking_ae`; `?market=AEL` (27/11/2026) UAE LDP y hệt, sổ `tracking_ael`. `?market=SA` (14/12/2026) Saudi cũng đơn POS + tra WeShip nhưng ở cổng `weship.dispatchex.com` (JSON — `parseDispatchex`), sổ `tracking_sa`, luật chữ riêng ở `tracking.markets.SA.status_rules`. Chữ trạng thái của hãng → trạng thái chuẩn khai ở `tracking.markets.AE.status_rules` (AEL mượn); soát lại trên đơn thật 28/11/2026: "RETURN TO ORIGIN" = đã hoàn, còn "Return to Hub" là giao chưa xong, hàng về lại kho hãng chờ giao tiếp → xếp giao hỏng, tiền COD vẫn tính chờ về (trước đó xếp nhầm "đang hoàn"); 04/12/2026: ô Current Status chỉ ghi đang trên đường ("In Transit", "Submitted") mà hoạt động mới nhất trong History là một lần giao hỏng ("NO RESPONSE"…) thì lấy lần giao hỏng — trước đó đơn hiện "Đã vào kho hãng", rơi khỏi danh sách giao hụt cần gọi (`weship.ts → pickWeshipRule`) | Giao diện (nút Đài Loan / Singapore / UAE, nút “Tra WeShip”) · `talpha-tracking.timer` 6h + 21:30 (nạp bảng Đài + đồng bộ từng nước) · bot Zalo 08:30 + 22:00 (mỗi nước một tin, vào nhóm "ADS + VẬN ĐƠN" của nước đó) |
| `ads-recon` | Đối soát chi phí TKQC với sao kê thẻ | Giao diện |
| `cod-actions` | Đánh dấu đã đòi / đã nhận tiền | Giao diện |
| `ad-spend` · `marketer-perf` · `product-costs` · `targets` | Số phụ trợ cho tab. Phần THEO NGƯỜI của `ad-spend` và `marketer-perf` đọc bản số theo nước của vòng báo cáo (`lib/talpha/market-report-store.ts → personNumbersFromReports`, 23/12/2026) — không tự gán người; trả thêm `transfers` (số của người ngừng chạy đã tính cho ai) | Giao diện |
| `staff` | Danh bạ Nhân sự (23/12/2026): GET mọi người (config + khai trên trang) + tên máy chưa nhận ra 30 ngày; POST thêm / sửa một người (soát mã trùng, vai, ngày — sai trả 400 kèm từng lỗi); DELETE bỏ phần khai trên trang (409 khi người đó đang đứng tên camp đã tiêu tiền). Ghi kho `staff_directory` của `app_documents` rồi tự khởi động lại. Chỉ người có quyền Quản trị | `/admin` → Nhân sự |
| `people-health` | Soát tên lạ (23/12/2026, `lib/talpha/people-health.ts` hàm thuần + test): mã người chạy trên camp, tên gắn trên đơn POS, tài khoản lên đơn chưa có trong danh bạ; TKQC đang tiêu tiền mà vòng kéo số không còn thấy; số TikTok ghi lần cuối lúc nào. `?days=&silent_hours=` | Bộ cảnh báo (agent Hệ thống) · `/admin` → Nhân sự |
| `ceo-ask` | Trang 🤖 Hỏi AI (`/talpha/ask-ai`, chỉ giám đốc — trước là ô ở Tổng quan): Gemini viết SQL, chạy bằng vai CHỈ ĐỌC rồi trả lời. Khoá + model ở Khoá kết nối → tab Gemini; model treo / hết quota / bị gỡ thì tự đổi model (`lib/talpha/gemini-models.ts`, 15/11/2026). Header `x-gemini-key` = khoá riêng của trình duyệt (16/11/2026): dùng cho đúng câu đó, không lưu, không ghi log; "model tạm bỏ" nhớ theo từng khoá. `ceo-ask/check-key` kiểm khoá riêng trước khi trang lưu | Giao diện |
| `export-report` | Nút "Xuất Sheet" → chạy đúng `format_all.py` của vòng ghi Sheet mỗi giờ (cùng python, cùng khoá `/root/talpha_reports/.lock`; vòng :20 đang chạy thì trả 409). Sửa 30/10/2026 | Giao diện |
| `sync-inventory` | Ghi snapshot tồn kho làm dự phòng cho tab Kho | `talpha-snapshot.timer` mỗi giờ :40 → `snapshot_cron.sh` |
| `ads-alerts` · `sync-health` | Cảnh báo spend, sức khoẻ sync | Bot Zalo |
| `refresh` | Đèn "Cập nhật lúc…" trên thanh đầu (15/11/2026): GET = đang cập nhật không, kéo số / dựng báo cáo xong lúc nào, TKQC / shop đọc lỗi (bảng `job_runs`, `refresh_requests`, `sync_health`); POST = nút "Cập nhật ngay" — ghi yêu cầu, người nhận lệnh nhặt trong ~15–20 giây (Docker: `ops/docker/scheduler.py`; máy chủ VPS: `talpha-refresh.timer` → `ops/deploy/refresh_request.py`, 28/11/2026 — trước đó trên máy chủ không ai nhặt, nút quay mãi), kéo số rồi dựng báo cáo (~2 phút). Chờ quá 3 phút không ai nhận thì đóng yêu cầu và báo rõ. Ai đăng nhập cũng bấm được; vừa xong thì chờ 3 phút | Thanh đầu dashboard (`components/talpha/refresh-status.tsx`) |
| `sheet-report` | Số từ file TỔNG TEAM — `?date=` một ngày, `?from&to=` cộng cả khoảng | Bot Zalo · tab Tổng quan |
| `report-config` | Mốc gốc báo cáo cho bộ chọn ngày | Giao diện |
| `market-config` (trước 16/11/2026: `thi-truong`) | Thị trường (04/11/2026): GET mọi nước đã phủ + nguồn (config / sửa trên trang / thêm trên trang) + có key POS chưa; POST thêm / sửa / bật / tắt một nước, kèm `key_pos` thì gọi thử shop rồi lưu luôn key POS (mã hoá, bảng `api_credentials` — 15/11/2026, khỏi sang Khoá kết nối; chỉ đổi key thì không khởi động lại) (soát mã shop, mã campaign trùng nước khác, tỷ giá, số chia; bật bán thì gọi thử shop POS trước) → ghi bảng `market_overrides` rồi tự khởi động lại; `?overrides=1` trả phần phủ + danh bạ nhân sự (`staff`, 23/12/2026) + vân tay cho bot; DELETE bỏ phần sửa trên trang của nước có trong config; nước thêm trên trang thì XOÁ HẲN (kèm key POS) nhưng chỉ khi chưa có đơn trong `sale_order` và chưa có chi tiêu Meta của camp mang mã nước đó (15/11/2026, cho nước tạo nhầm) — có số rồi thì chỉ tắt được. Chỉ giám đốc | `/admin` → Thị trường |
| `credentials` · `credentials/reveal` · `credentials/gemini-models` (trước 16/11/2026: `khoa`) | Khoá kết nối (04/11/2026): GET trạng thái từng khoá (đã che, `?kiem=1` gọi thử), POST gọi thử khoá mới với Meta / POS / Pancake / 17TRACK / Gemini / hãng AI của AI Chatbot / Telegram rồi mới lưu vào bảng `api_credentials` (mã hoá), DELETE quay về `.env.local`. Trang chia tab theo loại khoá (`/admin/credentials?tab=meta|pos|pancake|track17|gemini|ai_chatbot`, 15/11/2026; tab `ai_chatbot` 28/11/2026 — khoá AI Chatbot chuyển từ Cài đặt AI về đây). Chỉ giám đốc | `/admin` → Khoá kết nối |
| `pnl-costs` | Giá vốn + phí ship ước tính của đơn đã chốt, theo ngày và nước; liệt kê mã chưa có giá. Từ 28/12/2026 giá vốn Đài · Singapore · Nhật tính theo mã + số cái ở bảng gửi kho, ghép đơn POS bằng số điện thoại (`lib/talpha/shipped-goods.ts`); đơn chưa có ở bảng kho tính theo POS. `cogs_basis` = số đơn mỗi cách | Tab P&L · Kế toán → Lãi lỗ · Sản phẩm & Kho |
| `income-statement` (trước 16/11/2026: `lai-lo`) | Lãi lỗ đủ mọi khoản theo nước (`lib/talpha/income-statement.ts` hàm thuần + test, nạp kiện ở `income-statement-sources.ts`). Doanh số + ads đọc TỔNG TEAM qua `lib/talpha/team-summary-sheet.ts` (chung với `sheet-report`); kiện Đài qua `lib/talpha/tw-order-ledger.ts` (chung với `order-ledger`). Route tự cắt nước theo team; chi phí chung chia theo doanh số MỌI nước | Tab Lãi lỗ |
| `income-statement/opex` (trước: `lai-lo/van-hanh`) | POST thêm/sửa · DELETE xoá một khoản chi phí vận hành — chỉ người xem hết (giám đốc) | Tab Lãi lỗ |
| `messages` | Hộp thư Pancake đã kéo về database (17/11/2026): GET = page + tag + người; `?list=1&page_id&market&q&label&assignee&before` = hội thoại (mới nhất trước, 50/lượt; label / assignee `none` = chưa gắn / chưa gán); `?page_id&conversation_id` = tin của một hội thoại. POST `assign` · `tag` · `create_tag` (người dùng đăng nhập, không nhận chìa nội bộ). Cắt page theo nước của người xem | Tab Tin nhắn |
| `attendance` | Chấm công (20/11/2026): GET `?month&user_id` = lịch tháng (ngày công + từng lần chấm) + hôm nay của tôi; giám đốc thêm `users` + `team` (tổng tháng + hôm nay từng người), người khác chỉ xem được mình. POST `check` (soát IP + vị trí, không ghi) · `punch` in/out (chỉ người đăng nhập — chìa nội bộ / chế độ mở không chấm được) · `manual` chấm bù · `void` huỷ (hai cái sau chỉ giám đốc). Phần cấu hình trả cho người chấm KHÔNG có danh sách IP văn phòng (`publicSettings`) | Tab Chấm công |
| `attendance/tile/{z}/{x}/{y}` | Ô ảnh OpenStreetMap cho bản đồ nhỏ (`components/ui/mini-map.tsx`) — máy chủ lấy hộ + giữ trong bộ nhớ 7 ngày, trình duyệt không gọi thẳng OSM (máy / mạng người xem có thể không tới được OSM: trên máy chủ thật từng ra toàn ô vỡ, 20/11/2026). Ô lỗi thì bản đồ ẩn ô đó | Bản đồ ở tab Chấm công + `/admin` → Chấm công |
| `attendance/settings` | GET cấu hình + IP máy chủ đang thấy của người mở trang; PUT lưu (sai → 400 + từng lỗi, không lưu gì). Chỉ giám đốc | `/admin` → Chấm công |
| `margin-calc` | Số mặc định từng nước cho bảng tính biên lợi nhuận (28/11/2026): tiền, tỷ giá, phí FFM một đơn, bậc phí đóng hàng, tỷ lệ giao điền sẵn — dựng từ `talpha_rules.json` (`markets` + `shipping_fees` + `margin_calculator`) bằng `buildMarginPresets()`; nước có bảng phí theo cân (Nhật 08/12/2026 · Đài Loan, Singapore 23/12/2026) trả thêm `weight_fees` (các chặng cước tệ theo loại hàng / kênh giao, phí cố định một kiện, thu hộ theo bậc tiền COD / theo % có mức sàn / phụ thu khi COD vượt ngưỡng, phí riêng của đơn hoàn, phụ thu vùng xa, tỷ giá tệ `cost_rate_rmb_vnd`); chỉ nước người gọi xem được + nước đang cân nhắc. Không đọc kho số, không ghi gì | Tab Tính biên lợi nhuận |
| `risk-alerts` | Cảnh báo rủi ro (22/12/2026): GET = cảnh báo đang mở + đã tự đóng 7 ngày, lượt quét gần nhất (agent nào thiếu nguồn); `?count=1` = số đếm cho chấm đỏ trên menu; POST `{action:"scan"}` quét ngay · `{action:"ack"\|"unack", key, note}` đánh dấu Đã nắm. Chỉ giám đốc + chìa nội bộ | Tab Cảnh báo rủi ro · `talpha-risk.timer` |
| `customer-portrait` | Chân dung khách một nước (21/12/2026): đơn POS trong khoảng (bỏ huỷ / nháp) → giới tính + nhóm khách đoán theo họ tên, khu vực + nơi nhận đọc từ địa chỉ (Sing theo mã bưu chính, Đài theo cửa hàng nhận, Nhật theo tỉnh, vùng Vịnh theo villa / căn hộ / chỗ làm / camp), mặt hàng, mức giá, giờ + thứ lên đơn của MỌI đơn POS tách inbox / LDP (giờ nước khách; đơn inbox là lúc sale tạo đơn) và riêng giờ khách đặt LDP, tỷ lệ giao theo nhóm (trạng thái từ sổ đơn như tab Giao hàng theo SP), khách quay lại trên mọi đơn từ ngày nước bắt đầu tính (đơn cách dưới 3 ngày là đặt trùng). `?part=meta` = tuổi × giới tính sống từ Meta (camp có mã nước trong tên, nhớ 30 phút); tiền ads chỉ trả cho người có tab P&L theo SP. Hàm thuần + test ở `lib/talpha/customer-portrait.ts` / `tests/customer-portrait.test.cjs` | Tab Chân dung khách |
| `customer-segments` | Số tham chiếu tệp khách (người Việt / Phi / Indo theo thị trường) từ `config/customer_segments.json`; cắt thị trường theo team, `seen_all` báo người xem có thấy đủ nước không | Tab Tệp khách |
| `competitor-research` | Kết quả soi nhóm bán khác từ `config/competitor_research.json`; chỉ trả bản soi của thị trường người xem được phép | Tab Soi đối thủ |
| `product-pnl` | P&L từng sản phẩm: doanh số chia theo số lượng, ads theo mã SP trong tên campaign. Gom theo món ĐÃ BÁN (khớp camp), giá vốn theo hàng kho gửi (như `pnl-costs`) | Tab P&L theo SP |

Hạ tầng: `auth/[...nextauth]`, `auth/validate`, `users`, `ad-accounts` (trước 16/11/2026 là `tkqc`). Tin nhắn Pancake
theo page: `pancake-messages` (trước là `pancake-nuoc`). Route lớn (`order-ledger`, `realtime`, `tracking`,
`cod-recon`) để `route.ts` chỉ nhận / trả, phần dựng nằm ở `<route>/_lib/*.ts`.

---

## 6. Kho số — Postgres (`DATABASE_URL`)

View mà dashboard đụng tới, đếm theo số lần tham chiếu trong `dashboard-ui/src`:

```
vw_orders_std           31×   ← xương sống đơn hàng
vw_fb_ads_std           16×   ← xương sống chi tiêu
vw_ad_windows            4×
vw_attribution_quality   2×
vw_product_pnl · vw_product_catalog_std · vw_marketer_momentum
vw_fact_daily_pnl · vw_fact_daily_marketer · vw_daily_momentum
vw_creative_fatigue · vw_campaign_lifecycle
```

Sửa `vw_orders_std` hoặc `vw_fb_ads_std` là đụng gần như cả dashboard.
Tên bảng / cột / hàm là tiếng Anh từ đầu (`db/migrations/0001_initial_schema.sql`, 16/11/2026): `ad_accounts`,
`fb_*_all`, `monthly_report_tabs`, `view_fingerprints`, hàm `date_in_tz` (tên cũ thời kho-postgres: `tkqc`,
`fb_*_tat_ca`, `bao_cao_tab`, `view_van_tay`, `ngay_theo_mui` — bảng đối chiếu ở `docs/POSTGRES.md`).
Định nghĩa view: `db/views/`, dựng bằng `sync/core/pg_view.py` — tự dựng lại ở đầu vòng sync khi SQL sinh
từ luật (tỷ giá, số chia, giá vốn, múi giờ TKQC…) đổi. Bảng: `db/migrations/` (thêm file mới, đừng sửa file cũ).

Bảng thô dashboard đọc thẳng: `sale_order`, `order_items`, `fb_ads_data`,
`fb_adset_data`, `inventory_snapshot`, `sync_health`, `monthly_report_tabs` (số báo cáo tháng).

`attendance_settings` (một dòng) · `attendance_punches` — chấm công (migration 0008, 20/11/2026): bảng riêng,
vai chỉ đọc không thấy (`PRIVATE_TABLES`). Sổ chấm chỉ thêm: chấm bù là dòng `source = 'manual'`, chấm sai thì
huỷ (`voided_at`), không xoá dòng. Ngày công (`work_date`) tính theo `talpha_rules.json → attendance.timezone`
lúc ghi.

`partner_orders` — bảng đơn của đối tác 3PL (Google Sheet) chép vào bảng này mỗi vòng
talpha-sync (cần khoá Google): mã vận đơn, ngày xuất kho, trạng thái giao, COD đối tác thu (đơn vị gốc, cột
`currency`). Khai bảng ở `talpha_rules.json → partner_orders.sheets`; hiện có Singapore
("BS UP DATA SGP", 25/09/2026). Bảng phải chia sẻ quyền Người xem cho tài khoản dịch vụ.

---

## 7. Cái gì chạy ở đâu

| Thành phần | Nơi chạy | Khởi động bằng |
|:--|:--|:--|
| Dashboard | VPS `139.180.131.21:3000`, `/opt/talpha` | pm2 `talpha-dashboard` — `ops/pm2/ecosystem.vps.config.js` |
| HTTPS + app cài được (PWA) | `https://139.180.131.21` (06/10/2026) — nginx 443 → `127.0.0.1:3000` | `ops/deploy/nginx-talpha-https.conf`, `vps-setup.sh` tự chép mỗi lần deploy. Dùng chung chứng chỉ Let's Encrypt **cho IP** (hạn 6 ngày, `certbot-renew.timer` của AI Sale gia hạn). App: `src/app/manifest.ts`, `public/sw.js` (KHÔNG lưu số liệu — chỉ trang mất mạng), nút "Cài app" `components/talpha/pwa-install-prompt.tsx`. Điện thoại chỉ cài được qua HTTPS |
| Kéo số vào kho số | VPS, mỗi giờ phút :00 | systemd `talpha-sync.timer` → `sync/talpha/talpha_sync.py` |
| Dựng báo cáo tháng (+ Google Sheets) | VPS, mỗi giờ phút :20 | systemd `talpha-report.timer` → `/root/talpha_reports/daily_guarded.sh` |
| Snapshot tồn kho (dự phòng tab Sản phẩm) | VPS, mỗi giờ phút :40 (30/10/2026) | systemd `talpha-snapshot.timer` → `ops/talpha_reports/snapshot_cron.sh inventory`, do `vps-setup.sh` dựng mỗi lần deploy. Log `/root/talpha_reports/snapshot_<ngày>.log` |
| Danh mục sản phẩm `product_catalog` | VPS, mỗi ngày 05:10 (30/10/2026) | systemd `talpha-catalog.timer` → `ops/talpha_reports/catalog_cron.sh` → `sync/talpha/sync_product_catalog.py`, khoá POS lấy từ `dashboard-ui/.env.local`. Bảng này nối mã biến thể POS → mã SKU: thiếu nó thì `vw_orders_std.cogs_vnd` = 0. Script tự dừng nếu đọc được 0 dòng hoặc hụt >30%. Log `/root/talpha_reports/catalog_<ngày>.log` |
| Nạp bảng đơn đối tác + đồng bộ vận đơn | VPS, mỗi giờ phút :10 + 21:30 (29/11/2026; trước đó 06:00 + 21:30) | systemd `talpha-tracking.timer` → `ops/deploy/tracking-import.sh` (gọi route `tracking/import`) |
| Bot Zalo ads + vận đơn | VPS — MỖI NƯỚC MỘT NHÓM "ADS + VẬN ĐƠN TAIWAN · SGP · UAE · JAPAN" (08/10/2026; bỏ nhóm BÁO CÁO ADS gộp + 3 nhóm VẬN ĐƠN cũ): ads 08:30 · 13:00 · 18:00 · 22:00, vận đơn 08:30 · 22:00, lệnh `/baocao` `/canhbao` `/vandon` trả số đúng nước của nhóm. Số theo nước × người đọc `data/bao_cao_nuoc/<tháng>.json` do `format_all.py` ghi cùng lúc file TỔNG TEAM | pm2 `talpha-zalo-alerts` — nick Zalo phụ ghép 15/09/2026; bot tự nhận nhóm theo tên; ghép lại, đổi nhóm: `ops/zalo-alerts/README.md` |
| Docker — máy bất kỳ | `docker compose up -d` (04/11/2026; lần đầu sau 16/11/2026 thêm `--remove-orphans` — service lịch đổi tên `lich` → `scheduler`) | Postgres + dashboard + lịch việc nền (service `scheduler`, `ops/docker/scheduler.py`) cùng giờ với các timer ở trên. Lịch ghi mỗi lượt vào `job_runs` và nhận nút "Cập nhật ngay" (`refresh_requests`, 15/11/2026, `sync/core/job_log.py`). Máy chủ VPS (systemd) CHƯA ghi hai bảng này — đèn vẫn hiện giờ kéo số (từ `sale_order.sync_time`) nhưng nút bị tắt. Xem `docs/POSTGRES.md` |

Việc nền hỏng hoặc chưa có lịch (soát 13/09/2026) đã xử lý hết 30/10/2026: snapshot tồn
kho, danh mục sản phẩm, nút "Xuất Sheet".

Deploy: **`bash ops/deploy/from-mac.sh`** từ máy Mac. Máy chủ không có khoá GitHub —
nó mượn khoá của máy Mac qua `ssh -A` trong lúc chạy script. `git pull` thẳng trên
máy chủ **không** chạy được, và tệ hơn là nó vẫn in ra `origin/main` cũ nên trông như
đã mới nhất.

`npm run build` ở máy Mac **không phải deploy** — nó chỉ đổi bản chạy ở localhost.

---

## 8. Cấu trúc repo

```
dashboard-ui/            Next.js 16 + React 19 — toàn bộ giao diện và API
  src/app/api/talpha/      route nghiệp vụ (route lớn: phần dựng ở <route>/_lib/)
  src/lib/talpha/          rule gán người, logic đối soát, vận đơn, sổ đơn (hàm thuần, có test);
                           dữ liệu người dùng nhập qua store.ts (bảng app_documents)
  src/instrumentation.ts   nạp sẵn luật phủ thị trường + khoá kết nối lúc khởi động (lib/talpha/startup-data.ts)
  src/lib/talpha/config-path.ts   MỘT chỗ biết cấu hình nằm ở đâu
config/                  talpha_rules.json — NGUỒN RULE DUY NHẤT
  projects/talpha.yaml     app Meta, múi giờ TKQC cũ (danh sách TKQC nay tự động — bảng ad_accounts)
sync/                    engine sync POS + Meta → Postgres (bản DUY NHẤT)
  talpha/                  talpha_sync.py điều phối · order_sync · ads_sync · campaign_sync · partner_orders_sync
  core/                    pos_client · meta_client · pg · pg_writer · pg_view · business_rules · ad_accounts ·
                           market_config · credentials
ops/docker/              lịch việc nền khi chạy bằng docker compose (scheduler.py)
ops/deploy/              5 script dựng và cập nhật máy chủ
ops/pm2/                 ecosystem.vps.config.js — file pm2 DUY NHẤT
ops/talpha_reports/      đường ống báo cáo Google Sheets
ops/zalo-alerts/         bot báo cáo ads + vận đơn vào nhóm TELEGRAM từng nước (30/11/2026; thư mục giữ tên cũ — docs/TELEGRAM_BOT.md)
ads-reconciliation-cli/  bản dòng lệnh của Thanh toán quảng cáo (engine dùng chung src/lib/talpha/ads-recon/)
db/migrations/           bảng (chạy theo thứ tự, như Laravel)
db/views/                16 view (13 phân tích + 3 lọc TKQC vào báo cáo) — luật đúc vào lúc dựng
docker-compose.yml       chạy cả hệ thống trên một máy
docs/                    TALPHA_METRIC_RULES.md là source of truth về chỉ số
```

---

## 9. Ba rule dễ tính sai nhất

1. **Doanh thu** = `SUM(cod ÷ số chia của shop)`, chỉ đơn `GIAO_THANH_CONG` và `cod > 0`.
   Shop Đài lưu **nguyên TWD** nên số chia là **1**, không phải 100. Gõ `/100` là tiền
   tụt đúng 100 lần (AOV ra 8.987đ/đơn). Tra ở `talpha_rules.json → markets.*.pos_money_divisor`,
   đọc qua `posMoneyDivisor()`.
2. **Chi phí quảng cáo đã là VND** — không quy đổi lần nào nữa. Cột ngày là `date`,
   không phải `date_start`.
3. **Chẩn đoán số sai: không bao giờ so Sheet với kho số** — cùng nguồn nên cùng sai.
   Đối chiếu thẳng Meta API cho chi phí và POS API cho đơn.

---

**Hai cột nhập tay “Xử lý” + “Ghi chú xử lý” ở Sổ đơn hàng** (Sỹ Anh yêu cầu 01/12/2026: “1 cột trạng thái sale, vận đơn xử lí
chưa. 1 cột là ghi chú xử lí gì rồi”). Sổ đọc trạng thái GIAO HÀNG từ hãng nhưng không có chỗ ghi người của mình đã làm gì với
đơn. Nay sổ MỌI nước (kể cả Đài) có hai cột — đứng ngay sau nút WhatsApp ở nước có nút (UAE, UAE LDP — Sỹ Anh dời
01/12/2026; không ghim, cuộn ngang thì trượt dưới cột WhatsApp), ngay sau cột “Mã đơn · trạng thái” ở nước không có: **Xử lý** — bấm là đánh dấu sale · vận đơn đã xử lý,
bấm lần nữa là bỏ (hai trạng thái, không dropdown); **Ghi chú xử lý** — một dòng chữ, gõ xong Enter / bấm ra ngoài là lưu (≤ 500 ký
tự). Chú thích ô ghi ai sửa gần nhất, lúc nào; ô tìm kiếm của sổ tìm cả trong ghi chú; CSV có thêm ba cột. Điện thoại: hai ô nằm
ngay trên thẻ đơn. Lưu ở bảng `order_handling` (migration 0016, bảng riêng — `PRIVATE_TABLES`), khoá = mã nước + mã đơn (đúng chữ cột
“Mã đơn”); đọc / ghi qua `/api/talpha/order-handling?market=…` (GET cả nước, POST từng ô — ô không gửi thì giữ nguyên), ai thấy Sổ
đơn của nước đó thì ghi được (`API_RULES`). Luật soát đầu vào + test: `lib/talpha/order-handling.ts`, `tests/order-handling.test.cjs`;
giao diện: `tabs/order-ledger/handling-cells.tsx`. Hai cột KHÔNG đổi đèn / chặng của đơn và chưa nối sang tab Theo dõi vận đơn hay bot.

**Đơn “Mới” trên POS hiện ở Sổ đơn hàng (nước ngoài Đài) từ 02/12/2026** (Sỹ Anh: POS Saudi 3 đơn mà sổ hiện 1 → “Có, hiện
đơn Mới”). Trước đó sổ (như mọi màn) bỏ đơn `status_category = DON_THO` (POS trạng thái `new`, chưa xác nhận). Nay route
`order-ledger/market` nạp THÊM các đơn này bằng `loadPosDraftShipments` (`lib/talpha/tracking-market.ts` — mọi nước có shop POS, kể cả
Sing / Nhật đọc bảng NAZA: đơn Mới chưa sang NAZA) → `posDraftShipment` (`market-ledger.ts`): mã trạng thái `DRAFT_STATUS` = `"Draft"`,
nhãn **“Chưa xác nhận”** (màu cam), ô chặng riêng `chua_xac_nhan` (sau “Chờ gửi hàng”, trước “Huỷ” — tiền đơn Mới không cộng vào ô nào
khác), đèn vàng, khoá dòng `MOI-<mã đơn>`, hàng lấy ở `order_items` của chính đơn, nút WhatsApp soạn tin xác nhận đơn. Đơn Mới KHÔNG đi
qua `buildAlerts`. **Chỉ Sổ đơn** đọc đơn Mới — Theo dõi vận đơn, Đối soát COD / Tiền COD về, bot, báo cáo, Lãi lỗ vẫn bỏ chúng (chưa phải
đơn chốt). Đọc đơn Mới hỏng thì sổ vẫn hiện đơn đã chốt + báo `canh_bao_don_moi`. Đo 02/12/2026: đơn Mới phần lớn 0 tiền, chưa có hàng,
có cả đơn thử (“TEST ORDER…”) — sale huỷ trên POS là sổ sạch. Sổ Đài (bảng NAZA) chưa hiện đơn Mới — Đài không có đơn Mới nào từ 25/10/2026.

**Hàng ô “Theo hãng vận chuyển” ở Sổ đơn hàng** (Sỹ Anh yêu cầu 30/11/2026: “các trạng thái theo WeShip đổ lên
đây, tương tự NAZA cho Nhật, Đài, Sing”). Sổ vốn đã đọc trạng thái hãng cho từng đơn, nhưng đầu sổ chỉ đếm theo ĐÈN việc
phải làm. Nay đầu sổ có một hàng ô đếm đơn + cộng tiền (quy VND) theo MƯỜI chặng dùng chung mọi nước: Giao thành
công · Hoàn · Giao hỏng · Sự cố · Đang giao · Đợi khách lấy · Đang trung chuyển · Đã lên đơn · Chờ gửi hàng · (từ 02/12/2026:
Chưa xác nhận — đơn Mới trên POS) · Huỷ (chặng không
có đơn thì ẩn, trừ hai ô đầu). Bấm một ô là lọc danh sách theo chặng đó. **Hàng ô đếm theo đèn (Tất cả · Phải xử ·
Đang chờ · Xong sạch · Không đòi) + hai ô tỉ lệ giao thành công / hoàn nằm trên hàng này đã BỎ 01/12/2026** (Sỹ Anh: “chỗ này là
sao, tao chưa hiểu… xoá đi”; lúc đó ô tỉ lệ — chia trên đơn đã có kết quả — ghi UAE LDP 96,2% ngay trên ô cùng tên “Giao thành
công” 18,7% của hàng theo hãng) — đèn chỉ còn là vạch màu đầu mỗi dòng, hàng theo hãng là kiểu lọc duy nhất; đừng dựng lại.
Luật chia chặng: `lib/talpha/delivery-stage.ts → deliveryStage` (test `tests/delivery-stage.test.cjs`); “Giao thành công /
Hoàn / Huỷ” lấy thẳng từ `deliveryOutcome`. Tên ô trùng chữ nhãn trạng thái trên
từng dòng. Nguồn trạng thái ghi ngay đầu hàng: UAE, UAE LDP = **WeShip** (kèm nút **“Tra WeShip ngay”** — gọi lại đúng route
`POST /api/talpha/tracking?market=…` của nút “Tra WeShip” và việc nền mỗi giờ, chừng một phút); Đài, Sing, Nhật = **bảng đơn
NAZA + 17TRACK** (tên đối tác khai ở `talpha_rules.json → tracking.partner_label`, không có nút tra ngay: 17TRACK tốn quota,
bảng NAZA nạp theo lịch mỗi giờ); Việt Nam = J&T theo đơn POS. Cùng lượt: bảng NAZA Sing/Nhật ghi “Đang hoàn” (mã Exception,
không sub_status) nay hiện đúng chữ “Đang hoàn” và vào ô Hoàn (trước hiện “Sự cố”); khai thêm chữ NAZA đang có trên
bảng thật mà `status_map` Sing/Nhật thiếu — “Đã hoàn về kho” (Sing 32 dòng, Nhật 18), “TIÊU HỦY”, “Người nhận vắng mặt”,
“Địa chỉ này không tồn tại”, “Đơn hàng có vấn đề” — trước đó các dòng này không có mã chuẩn (tab Theo dõi vận đơn đếm vào
“Chưa có thông tin”). Chữ lạ sau này vẫn hiện nguyên văn; `deliveryStage` đoán chặng theo chữ để không rơi vào “Chờ gửi hàng”.

**Nút WhatsApp — chỉ UAE** (Sỹ Anh chốt 29/09/2026): Sổ đơn UAE có cột ghim “Xác nhận khách”,
Theo dõi vận đơn UAE có nút to dưới mỗi khách. Bấm là mở `wa.me/<số quốc tế>` kèm tin xác nhận
đơn soạn sẵn tiếng Anh (hàng, tiền COD, địa chỉ POS, hỏi giờ giao — `orderConfirmationMessage`). Bật/tắt từng
nước ở `talpha_rules.json → markets.*.phone.whatsapp` (Đài, Singapore: false). Số chuẩn hoá ở
`lib/talpha/whatsapp.ts` (mã nước, độ dài số trong nước, số 0 đầu); số không khớp luật thì
không có nút, để khỏi nhắn nhầm người.

**Nhật bật nút WhatsApp** (Sỹ Anh 19/12/2026 — khách là người nhập cư Philippines, Indonesia, Việt Nam): Sổ đơn hàng
Nhật có nút như UAE/Saudi. Chỉ số di động 070/080/090 (`phone.mobile`) mới có link — số bàn 048… cũng dài
10 chữ số, không chặn là ra link sai. Câu nhắn riêng (`phone.wa_style = "jp"` → `jpWaMessage`): tiếng Anh + một dòng
Indonesia + một dòng Việt, hỏi ngày giờ ở nhà; riêng giao hỏng vì vắng nhà dùng nguyên văn câu tiếng Anh Sỹ Anh đưa 20/12/2026 (nhắc phiếu
trong hộp thư, quét QR hẹn giao lại, kèm mã vận đơn). Nút chỉ mở tin chữ, KHÔNG chép ảnh (Sỹ Anh bảo bỏ 20/12/2026); đã giao / huỷ / hoàn / sự cố dùng câu chung.

**KPI** (30/10/2026) chỉ có KPI cả team, đo trên doanh số bán được (đơn đã chốt):
`talpha_rules.json → targets.monthly_revenue_vnd` — T10 600tr · T11 900tr · T12 1,2 tỷ. Thanh
tiến độ ở hero tab Báo cáo; tháng không khai thì không có thanh.

**Sale** (30/10/2026) lấy theo người bán gán trên POS (`sale_order.seller_name`), qua `resolveSale()`
trong `lib/talpha/rules.ts`: gán tay → người bán POS → page → tag. Tên POS khác tên trong
`talpha_rules.json → sales` thì thêm vào `aliases`.

## 10. Còn nợ

* **Phí thao tác NAZA 3 RMB/đơn** — bảng giá ghi miễn phí, thực tế thu đều trên 463 đơn
  (1.389 RMB qua 7 kỳ). Chưa hỏi được NAZA khoản này là gì.
* **Tên đầy đủ của giám đốc và bạn sale thứ hai** chưa có.
* **6 mã vận đơn bị gán cho hai đơn khác nhau** và **39 dòng trống mã vận đơn** trong
  file đơn tổng — tab Đối soát đang cảnh báo.
* Giá vốn 3 mã nhiều biến thể (004, 012, 017) đang lấy giá cao nhất; 12 sản phẩm trong
  bảng mua hàng chưa có mã SKU.

Danh sách đầy đủ: `config/talpha_rules.json → _todo`.
