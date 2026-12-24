"""
sync/talpha/auto_confirm.py — TỰ XÁC NHẬN đơn landing trên POS (17/12/2026, Sỹ Anh chốt cho Việt Nam).

Mỗi lượt (systemd talpha-auto-confirm.timer, 20 giây/lần — hỏi nhẹ một câu, chỉ quét đủ khi có đơn chưa xét): đơn Mới → chuẩn hoá địa chỉ (`sync/core/vn_address.py`) +
điền sản phẩm / số gói / COD như Sale vẫn làm → "Đã xác nhận". Đơn không chắc thì KHÔNG đụng vào, để Sale
(luật: `auto_confirm_rules.py`, số: talpha_rules.json → auto_confirm). Không tự đẩy sang J&T — kho vẫn gửi như cũ.

Dừng khẩn: `touch /opt/talpha/data/auto_confirm.off` (xoá file là chạy lại). Tắt hẳn: auto_confirm.markets.<mã>.enabled = false.

Usage:
  python sync/talpha/auto_confirm.py --dry-run              # chỉ in quyết định, không ghi POS
  python sync/talpha/auto_confirm.py                        # chạy thật
"""
from __future__ import annotations

import argparse
import fcntl
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
from sync.core.business_rules import pos_shops_from_markets  # noqa: E402
from sync.core.credentials import load_credentials_to_env  # noqa: E402
from sync.core.market_config import load_rules  # noqa: E402
from sync.core.vn_address import VnGeo  # noqa: E402
from sync.talpha.auto_confirm_rules import CALL_FIRST, NEW, decide, held_variations, learn_combos, mismatches, needs_review, tagged_wrong, too_young, untouched  # noqa: E402

POS_API = "https://pos.pages.fm/api/v1"
DATA_DIR = os.path.join(ROOT, "data")
OFF_FILE = os.path.join(DATA_DIR, "auto_confirm.off")
LOG_FILE = os.path.join(DATA_DIR, "auto_confirm_log.jsonl")
SEEN_FILE = os.path.join(DATA_DIR, ".auto_confirm_seen.json")   # đơn đã xét và để Sale — khỏi quét lại mỗi 20 giây
PAGES_AT_ONCE = 4


class PosError(Exception):
    """Lời báo lỗi KHÔNG kèm URL — URL có api_key, in ra là lộ khoá trong journal."""


def call(method: str, path: str, key: str = "", **kw) -> dict:
    params = {**kw.pop("params", {}), **({"api_key": key} if key else {})}
    tries = 4 if method == "GET" else 1                    # ghi đơn: không gửi lại mù, đọc lại đơn rồi mới kết luận
    error = ""
    for attempt in range(tries):
        try:
            r = requests.request(method, f"{POS_API}{path}", params=params, timeout=60, **kw)
            body = r.json()
            is_dict = isinstance(body, dict)               # POS lúc trục trặc trả thẳng một chuỗi JSON, không phải {…}
            if r.ok and is_dict and body.get("success") is not False:
                return body
            message = str((body.get("message") if is_dict else body) or "")
            if key:
                message = message.replace(key, "***")
            error = f"HTTP {r.status_code} {message[:150]}"
        except (requests.RequestException, ValueError) as e:
            error = type(e).__name__
        if attempt + 1 < tries:
            time.sleep(3 * (attempt + 1))
    raise PosError(f"{method} {path}: {error}")


def load_geo(max_age_days: int) -> VnGeo:
    """Danh mục tỉnh / huyện / xã của POS (không cần khoá), giữ ở data/ và tải lại khi cũ."""
    path = os.path.join(DATA_DIR, "pos_geo_84.json")
    fresh = os.path.exists(path) and time.time() - os.path.getmtime(path) < max_age_days * 86400
    if not fresh:
        try:
            def rows(q):
                return call("GET", f"/geo/{q}").get("data") or []
            provinces = rows("provinces?country_code=84&all=true")
            old = [p["id"] for p in provinces if not p["id"].startswith("84_")]
            new = [p["id"] for p in provinces if p["id"].startswith("84_")]
            with ThreadPoolExecutor(6) as ex:
                districts = [d for r in ex.map(lambda p: rows(f"districts?province_id={p}"), old) for d in r]
                communes = [c for r in ex.map(lambda d: rows(f"communes?district_id={d['id']}&province_id={d['province_id']}"),
                                              districts) for c in r]
                communes += [c for r in ex.map(lambda p: rows(f"communes?province_id={p}"), new) for c in r]
            if len(provinces) < 60 or len(communes) < 10000:
                raise PosError(f"danh mục địa lý thiếu ({len(provinces)} tỉnh, {len(communes)} xã)")
            with open(path + ".tmp", "w", encoding="utf-8") as f:
                json.dump({"P": provinces, "D": districts, "C": communes}, f, ensure_ascii=False)
            os.replace(path + ".tmp", path)
        except PosError as e:
            if not os.path.exists(path):
                raise
            print(f"⚠️  không tải lại được danh mục địa lý, dùng bản cũ: {e}", file=sys.stderr)
    with open(path, encoding="utf-8") as f:
        return VnGeo(json.load(f))


def fetch_orders(shop: str, key: str, days: int, now: datetime) -> list[dict]:
    since, out = (now - timedelta(days=days)).isoformat(), []

    def rows_of(page):
        return call("GET", f"/shops/{shop}/orders", key, params={"page": page, "page_size": 100}).get("data") or []
    with ThreadPoolExecutor(PAGES_AT_ONCE) as ex:
        for first in range(1, 200, PAGES_AT_ONCE):
            for rows in ex.map(rows_of, range(first, first + PAGES_AT_ONCE)):
                out += [o for o in rows if o["inserted_at"] >= since]
                if len(rows) < 100 or rows[-1]["inserted_at"] < since:
                    return out
    return out


def load_seen() -> dict:
    try:
        with open(SEEN_FILE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def save_seen(market: str, orders: dict) -> None:
    seen = {**load_seen(), market: {"at": time.time(), "orders": orders}}
    with open(SEEN_FILE + ".tmp", "w", encoding="utf-8") as f:
        json.dump(seen, f)
    os.replace(SEEN_FILE + ".tmp", SEEN_FILE)


def sellable_variations(shop: str, key: str) -> set:
    """Mã sản phẩm còn trong danh mục POS và có ở kho — chỉ lên đơn bằng những mã này."""
    out = set()
    for page in range(1, 100):
        rows = call("GET", f"/shops/{shop}/products/variations", key, params={"page": page, "page_size": 100}).get("data") or []
        out |= {v["id"] for v in rows if v.get("variations_warehouses") and not (v.get("is_removed") or v.get("is_locked") or v.get("is_hidden"))}
        if len(rows) < 100:
            break
    return out


def log(market: str, order_id, result: str, reason: str = "", **more) -> None:
    """Sổ quyết định — KHÔNG ghi tên, SĐT, địa chỉ khách."""
    print(f"[{market}] đơn {order_id}: {result}{' — ' + reason if reason else ''}", flush=True)
    with open(LOG_FILE, "a", encoding="utf-8") as f:
        f.write(json.dumps({"at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "market": market, "order": order_id,
                            "result": result, "reason": reason, **more}, ensure_ascii=False) + "\n")


def confirm(shop: str, key: str, order: dict, body: dict) -> str:
    """Ghi một đơn. Trả "" nếu POS lưu đúng, "bỏ" nếu Sale vừa đụng vào, "từ chối: …" nếu POS không nhận và đơn còn
    nguyên, còn lại là mô tả lỗi (đơn bị lưu dở)."""
    path = f"/shops/{shop}/orders/{order['id']}"
    live = call("GET", path, key)["data"]
    if live["status"] != NEW or live["updated_at"] != order["updated_at"]:
        return "bỏ"
    error = ""
    try:
        call("PUT", path, key, json=body)
    except PosError as e:
        error = str(e)
    time.sleep(2)
    saved = call("GET", path, key)["data"]
    if error and untouched(live, saved):
        return "từ chối: " + error
    bad = mismatches(body, saved)
    if saved.get("assigning_seller_id") != body.get("assigning_seller_id"):      # sai tên Sale không làm hỏng đơn → chỉ báo
        print(f"⚠️  đơn {order['id']}: POS không lưu người phụ trách", file=sys.stderr)
    return f"{error} lệch: {', '.join(bad)}".strip() if bad else ""


def call_first_tag(shop: str, key: str, name: str) -> dict:
    """Thẻ đơn trên POS theo tên; chưa có thì tạo."""
    for t in call("GET", f"/shops/{shop}/orders/tags", key).get("data") or []:
        if t["name"].strip().lower() == name.lower():
            return {"id": t["id"], "name": t["name"]}
    t = call("POST", f"/shops/{shop}/orders/tags", key, json={"name": name, "tag_color": "#f04134"})["data"]
    return {"id": t["id"], "name": t["name"]}


def add_tag(shop: str, key: str, order: dict, tag: dict) -> tuple[str, list[str], dict]:
    """Gắn thẻ, giữ thẻ cũ. Trả (lỗi POS, trường lưu lệch, đơn sau khi ghi). Sale vừa đụng vào thì không ghi."""
    path = f"/shops/{shop}/orders/{order['id']}"
    live = call("GET", path, key)["data"]
    if live["status"] != NEW or live["updated_at"] != order["updated_at"]:
        return "vừa có người sửa", [], live
    error = ""
    try:
        call("PUT", path, key, json={"tags": [{"id": t["id"], "name": t["name"]} for t in live.get("tags") or []] + [tag]})
    except PosError as e:
        error = str(e)
    time.sleep(2)
    saved = call("GET", path, key)["data"]
    return error, tagged_wrong(live, saved, tag["id"]), saved


def stop_job(order_id, problem: str) -> None:
    with open(OFF_FILE, "w", encoding="utf-8") as f:
        f.write(f"đơn {order_id}: {problem}\n")


def run_market(market: str, shop: dict, cfg: dict, dry_run: bool) -> int:
    key = (shop.get("key") or "").strip()
    if not key:
        print(f"[{market}] chưa có khoá POS — bỏ qua", file=sys.stderr)
        return 1
    now = datetime.now(timezone.utc).replace(tzinfo=None)  # POS ghi inserted_at giờ UTC
    new = call("GET", f"/shops/{shop['shop_id']}/orders", key, params={"filter_status[]": NEW, "page_size": 100}).get("data") or []
    if not dry_run and not needs_review(new, load_seen().get(market) or {}, cfg, now, time.time()):
        return 0
    orders = fetch_orders(shop["shop_id"], key, cfg["learn_days"], now)
    waiting = sorted((o for o in orders if o["status"] == NEW), key=lambda o: o["inserted_at"])
    geo = load_geo(cfg["geo_max_age_days"])
    combos = learn_combos(orders, cfg["combo_min_samples"], cfg["combo_min_share"], sellable_variations(shop["shop_id"], key))
    held = held_variations(orders, cfg["held_min_orders"])
    done, left, tag, tag_name = 0, {}, None, cfg.get("call_first_tag")
    for o in waiting:
        body, reason, match = decide(o, orders, geo, combos, held, cfg, now)
        if body is None:
            print(f"[{market}] đơn {o['id']}: để Sale — {reason}", flush=True)
            if not too_young(o, cfg, now):
                left[str(o["id"])] = o["updated_at"]
            if reason.startswith(CALL_FIRST) and tag_name and not dry_run \
                    and tag_name.lower() not in {t["name"].strip().lower() for t in o.get("tags") or []}:
                try:
                    tag = tag or call_first_tag(shop["shop_id"], key, tag_name)
                    error, bad, saved = add_tag(shop["shop_id"], key, o, tag)
                except PosError as e:                      # thẻ chỉ để nhắc: lỗi thì báo, đơn khác vẫn chạy
                    log(market, o["id"], "không gắn được thẻ", str(e))
                    continue
                if [b for b in bad if b != "tags"] and saved["status"] == NEW:
                    log(market, o["id"], "LỖI", f"gắn thẻ làm lệch: {', '.join(bad)}")
                    stop_job(o["id"], f"gắn thẻ làm lệch: {', '.join(bad)}")
                    return 1
                if error or bad:
                    log(market, o["id"], "không gắn được thẻ", error or "POS không lưu thẻ")
                else:
                    log(market, o["id"], "đã gắn thẻ", reason)
                    left[str(o["id"])] = saved["updated_at"]
            continue
        if dry_run:
            print(f"[{market}] đơn {o['id']}: SẼ xác nhận (địa chỉ {match.style})")
            continue
        if done >= cfg["max_per_run"]:
            print(f"[{market}] đủ {done} đơn một lượt — còn lại để lượt sau")
            break
        problem = confirm(shop["shop_id"], key, o, body)
        if problem.startswith("từ chối"):
            log(market, o["id"], "để Sale", "POS " + problem)
            left[str(o["id"])] = o["updated_at"]
        elif problem == "bỏ":
            print(f"[{market}] đơn {o['id']}: để Sale — vừa có người sửa")
        elif problem:
            log(market, o["id"], "LỖI", problem)           # POS lưu khác điều đã gửi: dừng hẳn, đừng làm hỏng thêm đơn
            stop_job(o["id"], problem)
            return 1
        else:
            done += 1
            log(market, o["id"], "đã xác nhận", address=match.style, cod=body["cod"])
    if not dry_run:
        save_seen(market, left)
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    dry_run = ap.parse_args().dry_run
    if os.path.exists(OFF_FILE) and not dry_run:
        print(f"đang DỪNG — có file {OFF_FILE}")
        return 0
    os.makedirs(DATA_DIR, exist_ok=True)
    lock = open(os.path.join(DATA_DIR, ".auto_confirm.lock"), "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print("lượt trước còn chạy — bỏ lượt này")
        return 0
    load_credentials_to_env()
    rules = load_rules()
    shops = {s["label"]: s for s in pos_shops_from_markets(rules.get("markets") or {})}
    settings, rc = rules.get("auto_confirm") or {}, 0
    for market, own in (settings.get("markets") or {}).items():
        cfg = {**settings["defaults"], **own}
        if not cfg.get("enabled") or market not in shops or not shops[market].get("fetch_orders"):
            continue
        try:
            rc |= run_market(market, shops[market], cfg, dry_run)
        except PosError as e:
            print(f"[{market}] lỗi POS: {e}", file=sys.stderr)
            rc = 1
    return rc


if __name__ == "__main__":
    sys.exit(main())
