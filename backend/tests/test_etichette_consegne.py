"""Etichette consegna + pronta con fattorino (iteration 5).

Live tests against VITE_BACKEND_URL / REACT_APP_BACKEND_URL (default local preview).
Creates only TEST_ data and cancels/deletes what it creates.
"""
import os
import uuid

import pytest
import requests

BASE = (os.environ.get("REACT_APP_BACKEND_URL") or os.environ.get("VITE_BACKEND_URL") or "http://localhost:8001").rstrip("/")
API = f"{BASE}/api"
EMAIL = os.environ.get("PHARMA_TEST_EMAIL", "test.impostazioni@farmacia.it")
PWD = "Prova12345!"


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    r = sess.post(f"{API}/auth/login", json={"email": EMAIL, "password": PWD}, timeout=30)
    if r.status_code != 200:
        pytest.skip(f"login failed {r.status_code}")
    # session cookie is Secure: on plain-http preview send it as Bearer
    tok = r.cookies.get("session_token") or next((c.value for c in sess.cookies if c.name == "session_token"), None)
    if tok:
        sess.headers["Authorization"] = f"Bearer {tok}"
    return sess


@pytest.fixture(scope="module")
def customer_id(s):
    r = s.get(f"{API}/customers", timeout=30)
    data = r.json()
    items = data if isinstance(data, list) else data.get("items", [])
    for c in items:
        if c["name"].startswith("TEST_"):
            return c["customer_id"]
    r = s.post(f"{API}/customers", json={"name": "TEST_ETICHETTE", "phone": "3330000000", "address": "Via Test 1, Milano"}, timeout=30)
    assert r.status_code in (200, 201), r.text
    return r.json()["customer_id"]


@pytest.fixture(scope="module")
def driver(s):
    r = s.post(f"{API}/drivers", json={"name": "TEST_Fattorino Pytest", "phone": "3331111111",
                                       "email": f"test_drv_{uuid.uuid4().hex[:6]}@example.com",
                                       "password": "Prova12345!"}, timeout=30)
    assert r.status_code in (200, 201), r.text
    d = r.json()
    yield d
    s.delete(f"{API}/drivers/{d['driver_id']}", timeout=30)


@pytest.fixture(scope="module")
def created(s):
    ids = []
    yield ids
    for i in ids:
        s.put(f"{API}/deliveries/{i}", json={"status": "cancelled"}, timeout=30)


# Create with etichette -> persisted
def test_create_with_etichette(s, customer_id, created):
    r = s.post(f"{API}/deliveries", json={"customer_id": customer_id, "notes": "TEST_pytest etichette",
                                          "etichette": ["frigorifero", "chiamare-arrivo"]}, timeout=30)
    assert r.status_code in (200, 201), r.text
    d = r.json()
    created.append(d["delivery_id"])
    assert d["etichette"] == ["frigorifero", "chiamare-arrivo"]
    g = s.get(f"{API}/deliveries/{d['delivery_id']}", timeout=30)
    assert g.status_code == 200
    assert g.json()["etichette"] == ["frigorifero", "chiamare-arrivo"]


# Create without etichette -> empty list
def test_create_without_etichette(s, customer_id, created):
    r = s.post(f"{API}/deliveries", json={"customer_id": customer_id, "notes": "TEST_pytest no etichette"}, timeout=30)
    assert r.status_code in (200, 201), r.text
    created.append(r.json()["delivery_id"])
    assert r.json().get("etichette") == []


# PUT updates etichette; PUT without etichette keeps them
def test_update_etichette(s, created):
    did = created[0]
    r = s.put(f"{API}/deliveries/{did}", json={"etichette": ["ritirare-ricetta"]}, timeout=30)
    assert r.status_code == 200, r.text
    assert r.json()["etichette"] == ["ritirare-ricetta"]
    r = s.put(f"{API}/deliveries/{did}", json={"notes": "TEST_pytest changed"}, timeout=30)
    assert r.json()["etichette"] == ["ritirare-ricetta"]
    r = s.put(f"{API}/deliveries/{did}", json={"etichette": []}, timeout=30)
    assert r.json()["etichette"] == []


# Too many etichette -> 422
def test_etichette_max_length(s, customer_id):
    r = s.post(f"{API}/deliveries", json={"customer_id": customer_id, "etichette": [f"x{i}" for i in range(31)]}, timeout=30)
    assert r.status_code == 422


# Pronta with driver -> status pronta + driver assigned (not auto 'assigned')
def test_pronta_with_driver(s, created, driver):
    did = created[1]
    r = s.put(f"{API}/deliveries/{did}", json={"status": "pronta", "payment_method": "pos", "amount": 12.5,
                                               "driver_id": driver["driver_id"]}, timeout=30)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["status"] == "pronta"
    assert d["driver_id"] == driver["driver_id"]


# Profile settings persist etichette_consegna
def test_settings_etichette_persist(s):
    me = s.get(f"{API}/auth/me", timeout=30).json()
    settings = dict(me.get("settings") or {})
    original = settings.get("etichette_consegna", "__missing__")
    try:
        settings["etichette_consegna"] = [{"id": "et_pytest", "nome": "TEST_Pytest", "colore": "rosso"}]
        r = s.put(f"{API}/auth/profile", json={"settings": settings}, timeout=30)
        assert r.status_code == 200
        me2 = s.get(f"{API}/auth/me", timeout=30).json()
        assert me2["settings"]["etichette_consegna"][0]["nome"] == "TEST_Pytest"
    finally:
        if original == "__missing__":
            settings.pop("etichette_consegna", None)
        else:
            settings["etichette_consegna"] = original
        s.put(f"{API}/auth/profile", json={"settings": settings}, timeout=30)
