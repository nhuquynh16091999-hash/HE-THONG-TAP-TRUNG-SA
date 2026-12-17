"""
Chuẩn hoá địa chỉ Việt Nam khách tự gõ → xã / huyện / tỉnh trong danh mục địa lý của POS (17/12/2026).

Khách gõ lẫn lộn ba kiểu, J&T nhận cả ba (đo trên 900+ kiện đã gửi), nên KHÔNG ép về một kiểu mà nhận ra kiểu khách dùng:
  • cũ   — xã + huyện + tỉnh trước sáp nhập 07/2025       → mã cũ 3 cấp (POS tự đổi sang mã mới khi có)
  • mới  — xã mới + tỉnh mới, không có huyện              → mã mới 2 cấp (84_VN…)
  • lẫn  — xã cũ + tỉnh mới, hoặc xã mới + huyện / tỉnh cũ → xã khớp tên khách gõ, tỉnh / huyện cũ chỉ làm chứng

Chỉ trả `ok` khi đúng MỘT nơi khớp tốt nhất và có huyện hoặc tỉnh làm chứng. Còn lại trả lý do để Sale hỏi khách —
thà để sót cho Sale còn hơn gửi nhầm xã. Không sửa số nhà, đường, ấp: giữ nguyên chữ khách gõ.
"""
from __future__ import annotations

import re
import unicodedata
from collections import defaultdict
from dataclasses import dataclass

KINDS = ("thanh pho", "thi xa", "thi tran", "dac khu", "tinh", "quan", "huyen", "phuong", "xa")
COMMUNE_KINDS = ("phuong", "xa", "thi tran", "dac khu")
# Chữ đứng ngay trước mà tên sau nó KHÔNG phải xã ("đường Hà Huy Tập", "ấp Tân Bình", "huyện Tân Trụ").
OTHER_PLACE = {"duong", "pho", "ngo", "hem", "ngach", "ap", "thon", "xom", "khom", "khu", "to", "tdp", "doi", "ban",
               "lang", "buon", "cho", "truong", "cau", "quan", "huyen", "tinh", "kdc", "kcn", "cty", "ct"}
FILLER = {"cu", "moi", "viet", "nam", "vn", "nay", "la", "truoc", "day", "thuoc"}
EXPAND = {
    "tphcm": "ho chi minh", "hcm": "ho chi minh", "tphochiminh": "ho chi minh", "sg": "ho chi minh", "hn": "ha noi",
    "hanoi": "ha noi", "bmt": "buon ma thuot", "brvt": "ba ria vung tau", "tbrvt": "ba ria vung tau",
    "daklak": "dak lak", "daclak": "dak lak", "dalat": "da lat", "daknong": "dak nong", "danang": "da nang",
    "tp": "thanh pho", "tx": "thi xa", "tt": "thi tran", "p": "phuong", "f": "phuong", "q": "quan", "h": "huyen",
    "x": "xa", "t": "tinh", "quang nam dn": "quang nam",
}
PAIRS = {("sai", "gon"): "ho chi minh", ("dac", "lac"): "dak lak", ("dak", "lac"): "dak lak", ("dac", "lak"): "dak lak",
         ("dac", "nong"): "dak nong"}


def plain(text: str) -> str:
    """Bỏ dấu + chữ thường. Giữ mỗi ký tự gốc thành đúng một ký tự (NFC vào) để còn cắt lại theo vị trí."""
    s = unicodedata.normalize("NFD", (text or "").replace("đ", "d").replace("Đ", "D"))
    return "".join(c for c in s if not unicodedata.combining(c)).lower()


@dataclass
class Token:
    word: str
    start: int
    end: int


def tokenize(raw: str) -> list[Token]:
    words = [(plain(m.group()), m.start(), m.end()) for m in re.finditer(r"[^\W_]+", raw)]
    out: list[Token] = []
    i = 0
    while i < len(words):
        w, a, b = words[i]
        numbered = re.fullmatch(r"(p|f|q|phuong|quan)0?(\d{1,2})", w)
        if i + 1 < len(words) and (w, words[i + 1][0]) in PAIRS:
            expanded, b = PAIRS[(w, words[i + 1][0])], words[i + 1][2]
            i += 1
        elif numbered:
            expanded = ("quan " if numbered[1][0] == "q" else "phuong ") + numbered[2]
        else:
            expanded = EXPAND.get(w, w)
        out += [Token(x, a, b) for x in expanded.split()]
        i += 1
    return out


def name_key(name: str) -> str:
    """"Xã Tân Bình" → "tan binh"; "Phường 4" giữ "phuong 4" (bỏ chữ phường thì số trần khớp lung tung)."""
    s = " ".join(re.findall(r"[a-z0-9]+", plain(name)))
    for k in KINDS:
        if s.startswith(k + " "):
            rest = s[len(k) + 1:]
            return f"{k} {int(rest)}" if rest.isdigit() else rest
    return s


def name_kind(name: str) -> str:
    s = plain(name)
    return next((k for k in KINDS if s.startswith(k + " ")), "")


@dataclass
class Match:
    ok: bool
    reason: str = ""
    commune: dict | None = None
    street: str = ""
    style: str = ""          # cũ · mới · lẫn


@dataclass
class _Hit:
    score: float
    commune: dict
    start: int
    end: int
    marked: bool
    province: bool
    district: bool
    old_words: bool          # khách có nhắc huyện / tỉnh trước sáp nhập


class VnGeo:
    """Danh mục POS: {"P": tỉnh, "D": huyện, "C": xã} — cả mã cũ lẫn mã mới (84_VN…), `new_id` nối cũ → mới."""

    def __init__(self, data: dict):
        self.provinces = {p["id"]: p for p in data["P"]}
        self.districts = {d["id"]: d for d in data["D"]}
        self.communes = {c["id"]: c for c in data["C"]}
        self.by_key = defaultdict(list)
        self.sources = defaultdict(list)                  # xã mới ← các xã cũ gộp vào
        for c in data["C"]:
            self.by_key[name_key(c["name"])].append(c)
            if c.get("new_id"):
                self.sources[c["new_id"]].append(c)
        self.max_words = max(len(k.split()) for k in self.by_key)
        self.pkey = {i: name_key(p["name"]) for i, p in self.provinces.items()}
        self.dkey = {i: name_key(d["name"]) for i, d in self.districts.items()}
        self._district_keys = set(self.dkey.values())
        self._evidence: dict[str, tuple[set, set, set]] = {}

    def destination(self, c: dict) -> str:
        """Nơi giao thật: xã mới mà xã cũ nhập vào (không có thì chính nó)."""
        return c["id"] if self.is_new(c) else (c.get("new_id") or c["id"])

    @staticmethod
    def is_new(c: dict) -> bool:
        return str(c["id"]).startswith("84_")

    def evidence(self, c: dict) -> tuple[set, set, set]:
        """(tên tỉnh hiện tại, tên tỉnh cũ, tên huyện cũ) có thể đi cùng xã này trong địa chỉ khách."""
        if c["id"] not in self._evidence:
            old = [c] if not self.is_new(c) else self.sources[c["id"]]
            old_p = {self.pkey[o["province_id"]] for o in old}
            new_p = {self.pkey[c["province_id"]]} if self.is_new(c) else set()
            for o in old:
                nid = self.provinces[o["province_id"]].get("new_id")
                if nid in self.pkey:
                    new_p.add(self.pkey[nid])
            self._evidence[c["id"]] = (new_p, old_p, {self.dkey[o["district_id"]] for o in old if o.get("district_id")})
        return self._evidence[c["id"]]

    # ── tìm tên trong câu ──
    @staticmethod
    def _spans(words: list[str], key: str) -> list[tuple[int, int]]:
        k = key.split()
        return [(i, i + len(k)) for i in range(len(words) - len(k) + 1) if words[i:i + len(k)] == k]

    def _last_province(self, words: list[str]) -> tuple[str, int, int] | None:
        """Tỉnh khách ghi = tên tỉnh đứng CUỐI câu nhất (tên đường "Hà Nội" nằm phía trước)."""
        found = [(e, s, k) for k in set(self.pkey.values()) for s, e in self._spans(words, k)]
        if not found:
            return None
        e, s, k = max(found, key=lambda x: (x[0], x[0] - x[1]))
        return k, s, e

    def _hits(self, words: list[str]) -> list[_Hit]:
        prov = self._last_province(words)
        hits = []
        for n in range(1, self.max_words + 1):
            for i in range(len(words) - n + 1):
                key = " ".join(words[i:i + n])
                for c in self.by_key.get(key, ()):
                    h = self._score(words, i, i + n, c, prov)
                    if h:
                        hits.append(h)
        return sorted(hits, key=lambda h: -h.score)

    def _score(self, words, i, j, c, prov) -> _Hit | None:
        before = " ".join(words[max(0, i - 2):i])
        said = next((k for k in COMMUNE_KINDS if before == k or before.endswith(" " + k)), "")
        if words[i] == "phuong" and words[i + 1:i + 2] and words[i + 1].isdigit():
            said = "phuong"
        if not said and i and (words[i - 1] in OTHER_PLACE or before in ("thanh pho", "thi xa")):
            return None
        new_p, old_p, old_d = self.evidence(c)
        has_p = old_word = False
        if prov:
            k, s, e = prov
            overlap = s < j and e > i
            if not overlap and k not in new_p | old_p:
                return None                                # khách ghi rõ tỉnh khác
            has_p = not overlap
            old_word = has_p and k not in new_p
        has_d = False
        for d in old_d:
            for s, e in self._spans(words, d):
                same_as_province = prov and (s, e) == (prov[1], prov[2])   # "Thái Nguyên" vừa là tỉnh vừa là thành phố
                if s >= j and not same_as_province:
                    has_d = True
        if not (has_p or has_d) or self._other_district(words, old_d):
            return None
        score = 4 * has_p + 4 * has_d + 3 * bool(said) + (1 if said and said == name_kind(c["name"]) else 0) + .5 * min(j - i, 3)
        if has_d and not self.is_new(c):
            score += 1.5                                   # có huyện = khách đang dùng địa chỉ cũ → ưu tiên xã cũ
        return _Hit(score, c, i, j, bool(said), has_p, has_d, old_word or has_d)

    def _other_district(self, words: list[str], own: set) -> bool:
        """Khách ghi rõ "huyện / quận X" mà X là huyện có thật, không phải huyện của xã này."""
        for i, w in enumerate(words):
            if w in ("huyen", "quan"):
                said = {k for n in (1, 2, 3, 4) if (k := " ".join(words[i + 1:i + 1 + n])) in self._district_keys}
                said |= {f"quan {words[i + 1]}"} if w == "quan" and words[i + 1:i + 2] and words[i + 1].isdigit() else set()
                if said and not said & own:
                    return True
        return False

    def resolve(self, raw: str) -> Match:
        raw = unicodedata.normalize("NFC", (raw or "").strip())
        tokens = tokenize(raw)
        words = [t.word for t in tokens]
        hits = self._hits(words)
        if not hits:
            return Match(False, "không thấy xã/phường kèm huyện hoặc tỉnh")
        top = hits[0]
        dest = self.destination(top.commune)
        rivals = [h for h in hits if self.destination(h.commune) != dest]
        if any(h.score >= top.score - 1 for h in rivals):
            return Match(False, "nhiều xã cùng khớp")
        # Không có huyện để phân xử mà câu còn nhắc một xã khác ở chỗ khác → không đoán.
        if not top.district and any(h.start >= top.end or h.end <= top.start for h in rivals):
            return Match(False, "địa chỉ nhắc hai xã khác nhau")
        # "kênh Tân Hóa phường Hòa Thạnh": đã ghi chữ phường / xã cho tên khác thì không lấy tên đứng trơ.
        if not top.marked and re.search(r"\b(phuong|xa|thi tran)\b", " ".join(words)):
            return Match(False, "chữ xã/phường đi với tên khác")
        if not (top.marked or (top.province and top.district)):
            return Match(False, "chưa đủ chắc: thiếu chữ xã/phường hoặc thiếu huyện/tỉnh")
        # Cùng nơi giao mà có cả mã cũ lẫn mới: có huyện thì dùng mã cũ, không thì mã mới.
        same = [h for h in hits if h.commune["id"] != top.commune["id"] and self.destination(h.commune) == dest
                and h.score >= top.score - 1 and (h.start, h.end) == (top.start, top.end)]
        if not top.district and not self.is_new(top.commune):
            top = next((h for h in same if self.is_new(h.commune)), top)
        street = self._street(raw, tokens, top)
        if len(re.findall(r"[^\W_]", street)) < 2:
            return Match(False, "thiếu số nhà / thôn / ấp", top.commune)
        style = "cũ" if not self.is_new(top.commune) and top.old_words else "mới" if self.is_new(top.commune) and not top.old_words else "lẫn"
        return Match(True, "", top.commune, street, style)

    def _street(self, raw: str, tokens: list[Token], hit: _Hit) -> str:
        """Phần trước tên xã. Sau tên xã còn chữ nào KHÔNG phải huyện / tỉnh thì giữ nguyên cả câu khách gõ."""
        c = hit.commune
        new_p, old_p, old_d = self.evidence(c)
        known = FILLER | {w for k in KINDS for w in k.split()}
        known |= {w for k in new_p | old_p | old_d | {name_key(c["name"])} for w in k.split()}
        if any(t.word not in known for t in tokens[hit.end:]):
            return raw.strip(" ,.;-")
        start = hit.start
        for k in COMMUNE_KINDS:
            n = len(k.split())
            if [t.word for t in tokens[max(0, start - n):start]] == k.split():
                start -= n
                break
        return raw[:tokens[start].start].strip(" ,.;-(") if start else ""

    def shipping_fields(self, m: Match) -> dict:
        """Các trường địa chỉ gửi POS — đúng khuôn đơn Sale chọn tay (đo 17/12/2026)."""
        c = m.commune
        p = self.provinces[c["province_id"]]
        d = self.districts.get(c.get("district_id") or "")
        return {
            "address": m.street, "country_code": "84", "render_type": "new" if self.is_new(c) else "old",
            "province_id": p["id"], "province_name": p["name"],
            "district_id": d["id"] if d else None, "district_name": d["name"] if d else None,
            "commune_id": c["id"], "commune_name": c["name"], "commnue_name": c["name"],
            "full_address": ", ".join(x for x in (m.street, c["name"], d and d["name"], p["name"]) if x),
        }


def vn_phone(raw: str) -> str | None:
    """SĐT di động Việt Nam → 0xxxxxxxxx; landing gửi cả dạng +84. Sai dạng → None."""
    d = re.sub(r"\D", "", raw or "")
    d = re.sub(r"^84(?=0?\d{9}$)", "", d)
    d = d if d.startswith("0") else "0" + d
    return d if re.fullmatch(r"0[35789]\d{8}", d) else None
