# Chuẩn đặt tên campaign

> Mục đích: máy đọc được **chắc chắn**, không phải đoán. Đặt sai một ô là tiền
> chạy sang ô người khác mà báo cáo vẫn ra bình thường — không lỗi, không cảnh báo.

---

## Công thức

```
NƯỚC/MARKETER/TỆPKHÁCH/MÃSANPHAM/TENTRANG/NGAY/TEST
```

Thêm `/TEST` ở cuối nếu là campaign thử sản phẩm.

### Ví dụ đúng

```
TW/LOC/PHI/042-BLACK/TaiwanPrimeLeather/2808
TW/THUONG/INDO/SET-KIM-CUONG/LuxeGold/0109
TW/THAI/VN/040-VONGVANG1/LumoraJewelry/1908
TW/SANH/TW/BONGTAI-TRON/LuckyClover/2808/TEST
SG/LOC/PHI/042-BLACK/LuxeGold/1509
AE/THAI/PHI/040-VONGVANG1/LumoraJewelry/1509
```

---

## Các ô, theo đúng thứ tự

### 1. Nước — BẮT BUỘC, luôn ở ô đầu

Từ 15/09/2026 công ty chạy ba nước, 08/10/2026 thêm Nhật. Chi tiêu quảng cáo được chia về
nước **bằng chính ô này** (Sỹ Anh chốt) — không có ô thứ hai nào để máy dựa vào.

| Nước | Mã | Tình trạng |
|---|---|---|
| Đài Loan | `TW` | đang bán |
| Singapore | `SG` | đang bán |
| UAE | `AE` | đang bán |
| Nhật Bản | `JP` | đang bán — mở 08/10/2026, shop POS từ 09/10/2026 |
| UAE LDP (UAE bán qua landing page) | `UAELDP` | đang bán — mở 27/11/2026, shop POS riêng 101122738 |
| Ả Rập Saudi | `SAUDI` | đang bán — mở 01/12/2026, shop POS 1022150309 |

Máy cũng nhận `TAIWAN`, `SINGAPORE`, `SING`, `SGP`, `UAE`, `DUBAI`, `JAPAN`, `JPN`, `NHẬT`, `KSA`, `SA`, nhưng
hãy dùng mã hai chữ (Saudi: ghi `SAUDI` cho dễ đọc — `SAUDI/S.ANH/PHI/VÒNG THÁNH GIÁ 1/Zahra Gold Jewelry/1-12`). (Camp Nhật đầu tiên `JP/THANG/…` chạy trước khi khai mã `JP` → mấy giờ đầu
08/10/2026 tiền ads Nhật bị tính về Đài.)

**UAE có HAI thị trường (27/11/2026).** `UAE/…` (hoặc `AE/…`) là UAE **chat-sale** — shop POS của
Lộc. Camp chạy về **landing page** (antalo.io.vn, đơn đổ vào shop POS "ANTALO-LDP") phải ghi ô đầu
**`UAELDP`** (máy nhận cả `UAE LDP` và `UAE-LDP`):

```
UAELDP/THAI/PHI/VÒNG THÁNH GIÁ/Elzaria Jewelry/26-11
```

Máy không nhìn được camp chạy về landing hay về tin nhắn — nó chỉ đọc ô đầu. Camp landing còn ghi
`UAE/…` thì tiền ads cộng vào UAE chat-sale (và tính cho người cầm UAE), còn thị trường UAE LDP có
đơn mà không có đồng ads nào. Máy so NGUYÊN Ô nên `UAE LDP` không lẫn với `UAE`; nhận thêm `LDPUAE`,
`AELDP`. Viết kiểu khác (`LDP UAE`, `UAE_LDP`…) thì máy không nhận ra nước, tính về Đài và liệt kê ở
`KHONG GHI NUOC`. Đổi tên camp đang chạy trong
Trình quản lý quảng cáo là được: vòng kéo lại tháng tự chuyển chi tiêu CẢ THÁNG ĐÓ theo tên mới
(đổi trước khi hết tháng — tháng đã qua không kéo lại).

**Camp landing của nước KHÁC UAE: `<NƯỚC> LDP` là chính nước đó (07/12/2026).** Nhật, Singapore, Saudi, Đài
chạy landing thì đơn vẫn đổ vào shop POS sẵn có của nước — không có thị trường "Nhật LDP" riêng. Máy nhận
`JAPAN LDP` · `JAPAN-LDP` · `JP LDP` → Nhật, `SING LDP` · `SING-LDP` · `SG LDP` · `SGP LDP` · `SINGAPORE LDP` →
Singapore, `SAUDI LDP` · `SAUDI-LDP` · `KSA LDP` → Saudi, `TW LDP` · `TAIWAN LDP` → Đài, `VN LDP` · `VN-LDP` ·
`VIETNAM LDP` · `VIỆT NAM LDP` → Việt Nam (13/12/2026):

```
JAPAN LDP/THƯƠNG/PHI/THÁNH GIÁ 2/Luxeora Gold Jewelry/5-12
```

Trước 07/12/2026 các mã này chưa khai: máy so NGUYÊN Ô nên `JAPAN LDP` không phải `JAPAN`, cả camp tính về
Đài. Đo 01–06/12/2026: 9,44tr tiền ads Nhật / Sing / Saudi nằm ở dòng Đài Loan, Nhật 71 đơn mà ads gần 0đ, và
đơn landing mang tên camp đó ở UTM rơi "(không gán)" (camp "khác nước" với shop). Nước nào mở shop landing riêng
(như UAE) thì chuyển mã LDP của nước đó sang thị trường mới ở `talpha_rules.json → market_aliases`.

**Camp chạy tin nhắn: `<NƯỚC> MESS` là chính nước đó (19/12/2026).** Máy nhận `TW MESS` · `TAIWAN MESS` → Đài,
`SING MESS` · `SG MESS` · `SGP MESS` · `SINGAPORE MESS` → Singapore, `UAE MESS` · `AE MESS` → UAE chat-sale (không
phải UAE LDP), `JAPAN MESS` · `JP MESS` → Nhật, `SAUDI MESS` · `KSA MESS` → Saudi, `VN MESS` · `VIETNAM MESS` →
Việt Nam. Trước ngày này chưa khai: 18–19/12/2026 có 944k tiền ads + 93 tin nhắn của `UAE MESS/TUÂN/…`,
`SINGAPORE MESS/HƯỜNG/…`, `JAPAN MESS/HƯỜNG/…` nằm ở dòng Đài.

**Camp chạy về landing page: tham số URL (UTM) phải mang MÃ SỐ.** Đơn landing không có page / ad_id — máy nối
đơn về quảng cáo bằng mã ghi ở UTM, mã nào nằm ô nào cũng được (máy tra mã có thật, không tin vị trí), nhưng
phải có ít nhất một mã. Mẫu nên dùng cho mọi quảng cáo landing (ô "Tham số URL" của quảng cáo):

```
utm_source={{site_source_name}}&utm_medium={{adset.name}}&utm_campaign={{campaign.name}}&utm_content={{ad.id}}&utm_term={{adset.id}}&utm_id={{campaign.id}}
```

Chỉ ghi tên (không mã số nào) thì đơn chỉ gán được người theo ô marketer trong tên camp, không nối được về
đúng quảng cáo — màn Sức khoẻ quảng cáo sẽ thấy quảng cáo đó tiêu tiền mà 0 đơn.

**Campaign không ghi nước** (tên cũ kiểu `Lộc/Philippine/…`) vẫn được tính về **Đài
Loan**, và bị liệt kê trong log báo cáo mỗi giờ dưới dòng `KHONG GHI NUOC`. Bẫy thật
nằm ở đây: một campaign **Singapore** quên ghi `SG/` sẽ lặng lẽ cộng vào tiền Đài —
ROAS Đài xấu đi, Singapore trông như không tiêu đồng nào.

### 2. Marketer — dùng mã, không dùng tên có dấu

| Người | Mã |
|---|---|
| Lộc | `LOC` |
| Sỹ Anh | `SANH` |
| Thái | `THAI` |
| Thương | `THUONG` |
| Quỳnh | `QUYNH` |
| Thắng | `THANG` |
| Hường (từ 13/12/2026) | `HUONG` |
| Chinh (từ 13/12/2026) | `CHINH` |
| Tuân (từ 13/12/2026) | `TUAN` |
| Lam (tách khỏi Lộc 28/12/2026) | `LAM` — không dấu; `LÂM` có dấu máy hiểu là Lộc |

Người mới chạy mà CHƯA có mã (từ 23/12/2026 khai ở `/admin` → Nhân sự, khỏi sửa `talpha_rules.json`; bảng trên là phần có sẵn
trong file luật) thì máy
không nhận ra ô marketer và **bỏ cả camp khỏi báo cáo** — tiền ads vẫn hiện ở tab Marketing & Ads / Ads Command Center
nhưng không vào TỔNG TEAM, tab Tổng quan, tin Telegram (04–13/12/2026: camp của Hường, Chinh, Tuân, 4,28tr). Báo
giám đốc thêm mã TRƯỚC khi lên camp đầu tiên. Quên thì mục 🔔 Thông báo có cảnh báo "tiền ads không tính cho ai — mã người
chạy lạ trên tên camp" và trang Nhân sự liệt kê mã lạ để gán cho đúng người; camp không ghi mã nước ở đầu thì phải đổi tên camp.

**Vì sao phải là mã không dấu:** chữ hoa tiếng Việt **vẫn giữ dấu**. `"Thắng"`
viết hoa ra `"THẮNG"` — máy so với `"THANG"` là **không khớp**. Đây là lỗi thật,
đã có test canh riêng trong hệ thống.

Máy nhận ra marketer bằng chính mã trong bảng trên chứ không bằng vị trí, nên vẫn
đọc được tên cũ đặt khác thứ tự. Nhưng đặt đúng chỗ thì chắc chắn hơn.

### 3. Tệp khách — cộng đồng ở nước bán mà quảng cáo nhắm tới

| Tệp khách | Mã |
|---|---|
| Người Philippines | `PHI` |
| Người Indonesia | `INDO` |
| Người Việt | `VN` |
| Người Đài bản địa | `TW` |

**Đây KHÔNG phải thị trường.** Hàng vẫn giao ở Đài qua 7-Eleven và FamilyMart,
vẫn thu TWD. Bốn mã trên là các cộng đồng đang **sống tại Đài** — lao động
Philippines, Indonesia, Việt Nam, và người Đài bản địa.

⚠️ **`TW` xuất hiện ở hai ô với hai nghĩa khác nhau:** ô 1 là thị trường Đài Loan,
ô 3 là tệp *người Đài bản địa*. Nên `TW/SANH/TW/...` là hoàn toàn hợp lệ — Sỹ Anh
chạy quảng cáo nhắm người Đài, bán tại Đài.

Máy phân biệt được: khi tìm tệp khách nó **loại ô thị trường và ô marketer ra
trước**. Không loại thì mọi campaign đều bị gán tệp "người Đài" vì vớ ngay ô đầu —
không lỗi, không cảnh báo, chỉ có toàn bộ bảng tệp khách sai. Đã thử và dính thật.

Bổ chi tiêu theo tệp là chiều phân tích đáng tiền. Đo 30 ngày thật:

| Tệp | Chi tiêu | Ngân sách | Giá mỗi tin nhắn |
|---|---|---|---|
| Người Philippines | 31,5 tr | 69% | 20.172đ |
| Người Indonesia | 10,0 tr | 22% | 23.473đ |
| **Người Việt** | 2,6 tr | 6% | **10.504đ** ← rẻ nhất |
| Người Đài | 948 k | 2% | 30.594đ |

Tệp người Việt ra tin nhắn rẻ chưa bằng nửa tệp Philippines, mà chỉ được 6% ngân sách.

### 4. Mã sản phẩm — BẮT BUỘC bắt đầu bằng mã SKU ba số

```
042-BLACK        036-BROWN        040-VONGVANG1        053-SET10
```

Ba số đầu là mã SKU, phần sau là biến thể. **Phải có ba số đầu** — đó là thứ nối
chi phí quảng cáo với giá vốn, tức là thứ cho biết mã hàng nào thật sự có lãi.

**Đang test sản phẩm chưa có mã thì ghi `TEST` vào chính ô này:**

```
TW/THUONG/VN/TEST/BaloDaGiaTot/0709          ← đang thử, chưa nhập hàng
TW/THUONG/VN/058-BALO-DA/BaloDaGiaTot/0709   ← win rồi, thay đúng ô đó
```

Cách này gọn ở chỗ: lên mã thật chỉ việc thay **một ô**, số ô không đổi, marketer
và tệp khách giữ nguyên nên số lịch sử không gãy làm đôi.

Hệ thống phân biệt **ba loại** chứ không gộp một rổ:

| Ô mã | Nghĩa | Có phải lỗi không |
|---|---|---|
| `042-BLACK` | có mã | không |
| `TEST` | đang thử, chưa có mã | **không** — đúng quy trình |
| `SET-KIM-CUONG` | quên ghi mã | **có** — cần sửa tên |

Gộp chung thì không biết chỗ nào đáng đi nhắc người đặt lại tên.

Viết `SET-KIM-CUONG` không có mã thì tiền chạy vào ô "không rõ mã". Đo 30 ngày
thật: **23,5 triệu** đang nằm ở ô đó, không quy được về sản phẩm nào.

Và trong số đã có mã, **20 triệu chạy vào mã CHƯA KHAI GIÁ VỐN** — lãi gộp của
phần này đang ảo cao. Dashboard có đánh dấu ⚠ ở bảng "Theo mã sản phẩm"; thấy dấu
đó thì khai giá vốn vào `config/talpha_rules.json → products`.

### 5. Tên trang — viết liền hoặc nối gạch

```
TaiwanPrimeLeather      LuxeGold      LumoraJewelry
```

Bỏ dấu, bỏ khoảng trắng, bỏ ký tự trang trí. Tên trang kiểu
`𝑻𝒂𝒊𝒘𝒂𝒏 𝑷𝒓𝒊𝒎𝒆 𝑳𝒆𝒂𝒕𝒉𝒆𝒓` là chữ Unicode đặc biệt — nhìn giống chữ thường nhưng
máy đọc ra ký tự khác hẳn.

### 6. Ngày — bốn số `DDMM`, KHÔNG có dấu gạch chéo

```
2808   ✅
28-8   ✅ cũng được
28/08  ❌ SAI
```

**Đây là lỗi âm thầm tệ nhất.** Dấu `/` là ký tự ngăn ô. Viết `27/08` là tự đẻ
thêm một ô, mọi ô phía sau lệch vị trí hết. Đã gặp thật:

```
TW/THUONG/PHI/SET KIM CƯƠNG/LuxeGold Jewelry - 27/08
                                                  ↑ đẻ thêm ô, mọi ô sau lệch
```

**Trong tên campaign, `/` chỉ được dùng để ngăn ô. Không dùng ở chỗ nào khác.**

### 7. `/TEST` — chỉ thêm khi là campaign thử

```
TW/SANH/TW/BONGTAI-TRON/LuckyClover/2808/TEST
```

Campaign test bị tách khỏi báo cáo doanh số nhưng vẫn được tính vào tổng chi —
tiền thật đã tiêu, không giấu.

---

## Bốn quy tắc cứng

1. **`/` chỉ để ngăn ô.** Không dùng trong ngày tháng, tên sản phẩm hay tên trang.
2. **Không dấu tiếng Việt** ở ô marketer và ô tệp khách.
3. **Đúng thứ tự.** Nước ô 1, marketer ô 2, tệp khách ô 3.
4. **Không đổi tên campaign sau khi đã chạy.** Đổi tên là số lịch sử gãy làm đôi:
   nửa cũ gán một người, nửa mới gán người khác.

---

## Đang chuyển đổi thì sao

Hệ thống **đọc được cả tên cũ lẫn tên mới** — không phải đi sửa lại campaign đang
chạy. Nhưng tên cũ đọc bằng cách đoán, còn tên mới đọc chắc chắn.

Áp chuẩn này cho **campaign tạo mới từ nay**. Tên cũ để nguyên cho tới khi tự tắt —
campaign Đài tên cũ vẫn tính đúng về Đài. Riêng campaign **Singapore và UAE thì không
có ngoại lệ**: thiếu ô nước là tiền chạy nhầm sang Đài.

---

## Kiểm nhanh trước khi bấm tạo

- [ ] Ô 1 có phải mã nước `TW` / `SG` / `AE` không — và đúng nước đang chạy?
- [ ] Ô 2 có phải mã marketer không dấu trong bảng trên không?
- [ ] Ô 3 có phải mã tệp khách (`PHI` / `INDO` / `VN` / `TW`) không?
- [ ] Trong tên còn dấu `/` nào không phải để ngăn ô không?
- [ ] Ô 4 có bắt đầu bằng **mã SKU ba số** không?
- [ ] Đếm đủ 6 ô chưa? (7 nếu là campaign test)

Sai một ô là tiền chạy sang người khác, mà báo cáo vẫn ra bình thường.
