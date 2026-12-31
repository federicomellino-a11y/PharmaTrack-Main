import requests, json, sys
B = "http://localhost:8001/api"
email = "test_etichette_iter6@example.com"
s = requests.Session()
r = s.post(f"{B}/auth/register", json={"email": email, "password": "Prova12345!", "name": "TEST_ Farmacia",
                                        "pharmacy_name": "TEST_ Farmacia Iter6", "pharmacy_address": "Via Roma 1, Milano"})
print("register", r.status_code, r.text[:300])
r = s.post(f"{B}/auth/login", json={"email": email, "password": "Prova12345!"})
print("login", r.status_code, r.text[:200])
tok = s.cookies.get("session_token") or r.json().get("session_token")
s.headers["Authorization"] = f"Bearer {tok}"
for i in range(2):
    r = s.post(f"{B}/customers", json={"name": f"TEST_Cliente{i}", "phone": f"+3900000000{i}", "address": f"Via Test {i}, Milano"})
    print("cust", r.status_code, r.text[:150])
drv = []
for i in range(2):
    r = s.post(f"{B}/drivers", json={"name": f"TEST_Fattorino{i}", "phone": f"+3911111111{i}", "email": f"test_drv{i}_iter6@example.com", "password": "Prova12345!"})
    print("drv", r.status_code, r.text[:150])
    drv.append(r.json().get("driver_id"))
me = s.get(f"{B}/auth/me").json()
st = me.get("settings") or {}
st["default_driver_id"] = drv[1]
print("set default", s.put(f"{B}/auth/profile", json={"settings": st}).status_code, drv)
print("user_id", me.get("user_id"))
