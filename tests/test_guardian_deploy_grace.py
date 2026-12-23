"""Bộ canh gác: lượt soát rơi đúng lúc deploy khởi động lại dashboard / nginx thì không báo nhầm (ops/guardian/checks.py)."""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "ops", "guardian"))
import checks as c  # noqa: E402

T0 = 1_800_000_000
ZALO = {"name": "talpha-zalo-alerts", "pm2_env": {"status": "online", "restart_time": 0}}


def setup(monkeypatch, deploying, https_code=200):
    monkeypatch.setattr(c, "deploy_running", lambda: deploying)
    monkeypatch.setattr(c, "sh", lambda *a, **k: (0, json.dumps([ZALO])))     # talpha-dashboard vắng khỏi pm2
    monkeypatch.setattr(c, "http", lambda path, **k: (https_code if k.get("insecure") else 200, ""))


def keys(findings):
    return [f["key"] for f in findings]


def test_pm2_missing_during_deploy_is_skipped_once_then_reported(monkeypatch):
    setup(monkeypatch, deploying=True)
    state = {}
    assert keys(c.check_pm2({"state": state, "now": T0})) == []
    out = c.check_pm2({"state": state, "now": T0 + 300})           # lượt kế vẫn vắng → báo, không tự khởi động lại lúc deploy
    assert keys(out) == ["pm2:talpha-dashboard"] and out[0]["fix"] is None


def test_pm2_missing_without_deploy_is_reported_at_once(monkeypatch):
    setup(monkeypatch, deploying=False)
    out = c.check_pm2({"state": {}, "now": T0})
    assert keys(out) == ["pm2:talpha-dashboard"] and out[0]["fix"] == "restart_dashboard"


def test_grace_is_available_again_for_a_later_deploy(monkeypatch):
    setup(monkeypatch, deploying=True)
    state = {}
    assert c.check_pm2({"state": state, "now": T0}) == []
    assert c.check_pm2({"state": state, "now": T0 + 3600}) == []


def test_https_502_during_deploy_is_skipped_once_then_reported(monkeypatch):
    setup(monkeypatch, deploying=True, https_code=502)
    state = {}
    assert c.check_dashboard({"state": state, "now": T0}) == []
    assert keys(c.check_dashboard({"state": state, "now": T0 + 300})) == ["dashboard:https"]


def test_https_502_without_deploy_is_reported_at_once(monkeypatch):
    setup(monkeypatch, deploying=False, https_code=502)
    out = c.check_dashboard({"state": {}, "now": T0})
    assert keys(out) == ["dashboard:https"] and out[0]["fix"] == "restart_unit:nginx"


def test_incident_open_before_deploy_is_not_skipped(monkeypatch):
    """Bỏ qua lúc sự cố đang mở thì sổ đóng nó và báo "đã hết" dù còn hỏng."""
    setup(monkeypatch, deploying=True, https_code=502)
    state = {"incidents": {"dashboard:https": {}, "pm2:talpha-dashboard": {}}}
    assert keys(c.check_dashboard({"state": state, "now": T0})) == ["dashboard:https"]
    assert keys(c.check_pm2({"state": state, "now": T0})) == ["pm2:talpha-dashboard"]
