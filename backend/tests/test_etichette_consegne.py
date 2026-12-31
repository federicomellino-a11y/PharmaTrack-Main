# Regression: delivery tags (etichette) on POST/PUT /api/deliveries, settings etichette_consegna, default driver on Pronta.
# Run with: PHARMA_TEST_EMAIL=<TEST_ account> PHARMA_TEST_PASSWORD=<pwd> pytest -p no:xdist this_file
import os
import pytest
import requests

BASE_URL = os.environ.get("PHARMA_API_URL", "http://localhost:8001").rstrip("/") + "/api"
EMAIL = os.environ.get("PHARMA_TEST_EMAIL")
PASSWORD = os.environ.get("PHARMA_TEST_PASSWORD", "Prova12345!")


@pytest.fixture(scope="module")
def client():
    if not EMAIL:
        pytest.skip("PHARMA_TEST_EMAIL not set")
    s = requests.Session()
    r = s.post(f"{BASE_URL}/auth/login", json={"email": EMAIL, "password": PASSWORD})
    if r.status_code != 200:
        pytest.skip(f"login failed {r.status_code} {r.text[:200]}")
    tok = s.cookies.get("session_token") or r.json().get("session_token")
    if tok:
        s.headers.update({"Authorization": f"Bearer {tok}"})
    return s


@pytest.fixture(scope="module")
def ids(client):
    custs = client.get(f"{BASE_URL}/customers").json()
    drivers = client.get(f"{BASE_URL}/drivers").json()
    custs = custs if isinstance(custs, list) else custs.get("customers", custs.get("items", []))
    drivers = drivers if isinstance(drivers, list) else drivers.get("drivers", [])
    assert custs and drivers
    return {"customers": custs, "drivers": drivers, "created": []}


# Health
def test_health():
    r = requests.get(f"{BASE_URL}/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"


# Create with etichette -> GET persisted
def test_create_with_etichette(client, ids):
    c = ids["customers"][0]
    r = client.post(f"{BASE_URL}/deliveries", json={"customer_id": c["customer_id"], "notes": "TEST_ pytest",
                                                     "etichette": ["frigorifero", "chiamare-arrivo"]})
    assert r.status_code in (200, 201), r.text
    d = r.json()
    did = d["delivery_id"]
    ids["created"].append(did)
    assert d["etichette"] == ["frigorifero", "chiamare-arrivo"]
    g = client.get(f"{BASE_URL}/deliveries/{did}").json()
    assert g["etichette"] == ["frigorifero", "chiamare-arrivo"]


# Update etichette -> GET persisted; other fields untouched
def test_update_etichette(client, ids):
    did = ids["created"][0]
    r = client.put(f"{BASE_URL}/deliveries/{did}", json={"etichette": ["ritirare-ricetta"]})
    assert r.status_code == 200, r.text
    g = client.get(f"{BASE_URL}/deliveries/{did}").json()
    assert g["etichette"] == ["ritirare-ricetta"]
    assert g["notes"] == "TEST_ pytest"
    r = client.put(f"{BASE_URL}/deliveries/{did}", json={"etichette": []})
    assert client.get(f"{BASE_URL}/deliveries/{did}").json()["etichette"] == []


# Too many etichette rejected
def test_too_many_etichette(client, ids):
    did = ids["created"][0]
    r = client.put(f"{BASE_URL}/deliveries/{did}", json={"etichette": [f"x{i}" for i in range(31)]})
    assert r.status_code == 422


# Create without etichette -> empty list
def test_create_without_etichette(client, ids):
    c = ids["customers"][1]
    r = client.post(f"{BASE_URL}/deliveries", json={"customer_id": c["customer_id"], "notes": "TEST_ no tags"})
    assert r.status_code in (200, 201), r.text
    ids["created"].append(r.json()["delivery_id"])
    assert r.json().get("etichette", []) == []


# Mark pronta with driver
def test_mark_pronta_with_driver(client, ids):
    did = ids["created"][1]
    drv = ids["drivers"][0]["driver_id"]
    r = client.put(f"{BASE_URL}/deliveries/{did}", json={"status": "pronta", "payment_method": "cash", "amount": 12.5,
                                                          "amount_given": 20, "driver_id": drv})
    assert r.status_code == 200, r.text
    g = client.get(f"{BASE_URL}/deliveries/{did}").json()
    assert g["status"] == "pronta" and g["driver_id"] == drv and g["amount"] == 12.5


# Settings etichette_consegna persist via profile
def test_settings_etichette_persist(client):
    me = client.get(f"{BASE_URL}/auth/me").json()
    settings = dict(me.get("settings") or {})
    settings["etichette_consegna"] = [{"id": "et_test", "nome": "TEST_Fragile", "colore": "rosso"}]
    r = client.put(f"{BASE_URL}/auth/profile", json={"settings": settings})
    assert r.status_code == 200
    me2 = client.get(f"{BASE_URL}/auth/me").json()
    assert me2["settings"]["etichette_consegna"][0]["nome"] == "TEST_Fragile"
    settings.pop("etichette_consegna")
    client.put(f"{BASE_URL}/auth/profile", json={"settings": settings})


# Cancel (Elimina from menu) -> cancelled
def test_cancel_delivery(client, ids):
    for did in ids["created"]:
        r = client.post(f"{BASE_URL}/deliveries/{did}/cancel", json={})
        assert r.status_code == 200, r.text
        assert client.get(f"{BASE_URL}/deliveries/{did}").json()["status"] == "cancelled"
