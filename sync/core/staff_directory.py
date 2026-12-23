"""
Danh bạ Nhân sự nhập ở /admin → Nhân sự (23/12/2026) — phủ lên config/talpha_rules.json.

Người chạy quảng cáo / sale vào, nghỉ, đổi tên tài khoản POS, đổi mã ghi trên tên camp là chuyện hằng
tuần; trước đây mỗi lần như vậy phải sửa talpha_rules.json rồi deploy, quên là camp của người mới rơi khỏi
báo cáo (13/12/2026: 4,27 triệu tiền ads của ba người mới không vào TỔNG TEAM). Nay khai trên trang, lưu ở
kho `staff_directory` của bảng app_documents (deploy không đè), và mọi nơi đọc luật phủ nó lên bản gốc —
SAU phần phủ thị trường:
  • Python (sync, view Postgres, vòng ghi báo cáo): file này;
  • dashboard: dashboard-ui/src/lib/talpha/staff-directory.ts;
  • bot: ops/zalo-alerts/staff_directory.js.
Ba bản phải ra CÙNG kết quả — bộ dữ liệu chung tests/fixtures/staff_directory.json.

Mỗi người (khoá = khoá trong `marketers` / `sales`):
  display, full   tên hiển thị / tên đầy đủ
  roles           ["mkt"] · ["sale"] · cả hai. Người đã là marketer trong config thì luôn còn là marketer
                  (dừng một người = nhập ngày ngừng chạy, không gỡ vai — gỡ là camp cũ của họ mất chủ).
  camp_tokens     mã ghi ở ô người chạy trên tên camp → THÊM vào camp_marketer_tokens (+ camp_scan_rules).
                  Mã đang của người khác, mã trùng mã nước thì KHÔNG giành.
  pos_names       tên tài khoản POS, khớp NGUYÊN tên → khối `pos_account_names` (tên → khoá người), tra
                  TRƯỚC các luật chữ `pos_marketer_rules`. Tài khoản của người chỉ làm sale thì tag đó không
                  tính cho ai ở bậc tag (đơn về chủ camp theo page / "(không gán)").
  inactive_from   ngày ngừng chạy: từ ngày đó số mang tên người này về người cầm nước (credited_marketer).
                  null = xoá ngày ngừng của config.
  joined          ngày vào — chỉ để ghi nhớ, không đổi số.

Mỗi lần chạy (mỗi vòng sync, mỗi vòng ghi báo cáo) là một tiến trình mới nên đọc lại kho — lưu trên trang
xong thì vòng kế tiếp dùng ngay.

TALPHA_STAFF_DIRECTORY_FILE (chỉ cho test) trỏ vào một FILE danh bạ thay cho kho. Đang chạy test với
TALPHA_MARKET_OVERRIDES_FILE mà không đặt biến này = không có danh bạ (test soát luật của repo, không
phải người ai đó nhập trên máy đang chạy test).
"""
import copy
import json
import os
import re
import sys
import unicodedata

STORE_NAME = "staff_directory"
KEY_RE = re.compile(r"[A-Za-z][A-Za-z0-9]{1,23}")
TOKEN_RE = re.compile(r"[^\W_]{2,24}")          # chữ / số (kể cả có dấu), không ký tự khác
ASCII_TOKEN_RE = re.compile(r"[A-Z0-9]+")
DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
MAX_NAME = 80


def clean_name(s) -> str:
    """Tên người gõ / tên tài khoản POS: chuẩn Unicode NFC, gộp khoảng trắng, bỏ đầu cuối. Giữ hoa thường."""
    if not isinstance(s, str):
        return ""
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", s)).strip()[:MAX_NAME].strip()


def norm_pos_name(s) -> str:
    """Tên tài khoản POS để SO KHỚP nguyên tên: clean_name rồi viết hoa."""
    return clean_name(s).upper()


def norm_camp_token(s) -> str:
    """Ô người chạy trên tên camp → mã chuẩn: NFC, viết HOA, bỏ dấu chấm và khoảng trắng (≡ norm_nv)."""
    if not isinstance(s, str):
        return ""
    return unicodedata.normalize("NFC", s).strip().upper().replace(".", "").replace(" ", "")


def _is_date(v) -> bool:
    return isinstance(v, str) and DATE_RE.fullmatch(v) is not None


def _plain(d) -> bool:
    return isinstance(d, dict)


def _read_file(p: str):
    """File danh bạ của test (TALPHA_STAFF_DIRECTORY_FILE). Không có file = chưa ai nhập."""
    if not os.path.isfile(p):
        return None
    try:
        with open(p, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception as e:  # noqa: BLE001
        print(f"⚠️  {p} hỏng định dạng ({e}) — bỏ qua danh bạ nhân sự nhập trên trang", file=sys.stderr)
        return None


def read_staff_directory_from_db(conn):
    """Nội dung kho `staff_directory` (bảng app_documents), hoặc None nếu chưa ai nhập."""
    row = conn.execute("SELECT content FROM app_documents WHERE name = %s", (STORE_NAME,)).fetchone()
    return row[0] if row else None


def load_staff_directory(repo=None):
    """Danh bạ, hoặc None nếu chưa ai nhập. Kho lỗi thì KÊU và bỏ qua — không được làm sập cả vòng sync
    (chạy bằng luật gốc, dòng cảnh báo nằm trong log của vòng đó)."""
    path = os.environ.get("TALPHA_STAFF_DIRECTORY_FILE")
    if path:
        return _read_file(path)
    if os.environ.get("TALPHA_MARKET_OVERRIDES_FILE"):
        return None
    if not (os.environ.get("DATABASE_URL") or "").strip():
        return None
    try:
        from sync.core.pg import get_connection
        with get_connection() as conn:
            doc = read_staff_directory_from_db(conn)
    except Exception as e:  # noqa: BLE001
        print(f"⚠️  không đọc được danh bạ nhân sự ({e}) — bỏ qua người nhập trên trang", file=sys.stderr)
        return None
    return doc if _plain(doc) and _plain(doc.get("people")) and doc["people"] else None


def apply_staff_directory(rules: dict, directory) -> dict:
    """Phủ danh bạ nhân sự lên luật (đã phủ thị trường). Không sửa `rules` truyền vào.

    Người xét theo THỨ TỰ KHOÁ (jsonb không giữ thứ tự nhập) — hai người cùng khai một mã / một tên tài
    khoản thì người đứng trước giữ."""
    out = copy.deepcopy(rules)
    people = (directory or {}).get("people") if _plain(directory) else None
    if not _plain(people) or not people:
        return out
    # Khối luật chưa có trong bản gốc mà phủ xong vẫn trống thì không để lại (luật không có danh bạ = luật gốc).
    absent = [b for b in ("marketers", "sales", "camp_marketer_tokens", "camp_scan_rules", "pos_account_names") if b not in out]
    marketers = out.setdefault("marketers", {})
    sales = out.setdefault("sales", {})
    camp_tokens = out.setdefault("camp_marketer_tokens", {})
    scan_rules = out.setdefault("camp_scan_rules", [])
    pos_accounts = out.setdefault("pos_account_names", {})
    # Mã nước (so sau khi chuẩn hoá như mã người: "JAPAN LDP" ≡ "JAPANLDP") — không ai được lấy làm mã người.
    market_tokens = {norm_camp_token(t) for t in (out.get("market_aliases") or {}) if isinstance(t, str) and not t.startswith("_")}
    market_tokens |= {norm_camp_token(t) for t in (out.get("camp_market_tokens") or []) if isinstance(t, str)}

    for key in sorted(people):
        entry = people[key]
        if key.startswith("_") or not _plain(entry) or not KEY_RE.fullmatch(key):
            continue
        base_marketer = _plain(marketers.get(key))
        base_sale = _plain(sales.get(key))
        roles = entry.get("roles") if isinstance(entry.get("roles"), list) else None
        is_marketer = base_marketer or (roles is not None and "mkt" in roles)
        is_sale = ("sale" in roles) if roles is not None else (base_sale or bool(base_marketer and marketers[key].get("also_sale")))
        display = clean_name(entry.get("display"))
        full = clean_name(entry.get("full"))
        if not base_marketer and not base_sale and not display:
            continue                     # người mới mà thiếu tên
        if not is_marketer and not is_sale and not base_sale:
            continue                     # người mới không có vai nào
        # Tên tài khoản POS người này GIỮ ĐƯỢC (tên đã có người khác khai trước thì không giành).
        names = []
        for raw in entry.get("pos_names") if isinstance(entry.get("pos_names"), list) else []:
            name = clean_name(raw)
            if name and name not in names and pos_accounts.setdefault(name.upper(), key) == key:
                names.append(name)

        if is_marketer:
            m = dict(marketers[key]) if base_marketer else {}
            if display:
                m["display"] = display
            if full:
                m["full"] = full
            elif "full" not in m:
                m["full"] = m.get("display", "")
            for field in ("inactive_from", "joined"):
                if field in entry:
                    if _is_date(entry[field]):
                        m[field] = entry[field]
                    else:
                        m.pop(field, None)
            if roles is not None:
                if is_sale:
                    m["also_sale"] = True
                else:
                    m.pop("also_sale", None)
            marketers[key] = m

        if is_sale:
            s = dict(sales[key]) if base_sale else {}
            if display:
                s["display"] = display
            elif "display" not in s:
                s["display"] = marketers[key]["display"] if is_marketer else key
            if full:
                s["full"] = full
            elif "full" not in s:
                s["full"] = marketers[key].get("full", "") if is_marketer else ""
            aliases = list(s.get("aliases") or [])
            for name in names:
                if name not in aliases:
                    aliases.append(name)
            if aliases:
                s["aliases"] = aliases
            if is_marketer:
                s["also_marketer"] = True
            else:
                s.pop("also_marketer", None)
                if "joined" in entry:
                    if _is_date(entry["joined"]):
                        s["joined"] = entry["joined"]
                    else:
                        s.pop("joined", None)
            sales[key] = s
        elif roles is not None and base_sale:
            del sales[key]

        if is_marketer:
            added = []
            for raw in entry.get("camp_tokens") if isinstance(entry.get("camp_tokens"), list) else []:
                token = norm_camp_token(raw)
                if not TOKEN_RE.fullmatch(token) or token in market_tokens or token.startswith("_"):
                    continue
                if camp_tokens.get(token):
                    continue             # mã đã có chủ (người khác: không giành · chính người này: không cần thêm)
                camp_tokens[token] = key
                added.append(token)
            if added:
                rule = next((r for r in scan_rules if _plain(r) and r.get("key") == key), None)
                if rule is None:
                    rule = {"key": key}
                    scan_rules.append(rule)
                for token in added:
                    if len(token) < 3:
                        continue         # mã 2 chữ chỉ khớp nguyên ô — quét cả tên camp dễ vơ nhầm
                    field = "word_tokens" if ASCII_TOKEN_RE.fullmatch(token) else "substrings"
                    values = rule.setdefault(field, [])
                    if token not in values:
                        values.append(token)
    for block in absent:
        if not out[block]:
            del out[block]
    return out


def pos_tag_marketer(name, rules: dict):
    """Tag người chạy trên đơn POS → khoá marketer theo `rules` truyền vào (None = không ai). Tên tài khoản
    đã khai (pos_account_names) tra TRƯỚC: của marketer → người đó, của người chỉ làm sale → None; trượt
    mới tới luật chữ pos_marketer_rules. ≡ norm_pos_nv (talpha_rules.py) · normPosMarketer (rules.ts)."""
    if not name:
        return None
    account = (rules.get("pos_account_names") or {}).get(norm_pos_name(name))
    if account is not None:
        return account if _plain((rules.get("marketers") or {}).get(account)) else None
    u = str(name).upper()
    for r in rules.get("pos_marketer_rules") or []:
        if r["contains"] in u:
            return r["key"]
    return None
