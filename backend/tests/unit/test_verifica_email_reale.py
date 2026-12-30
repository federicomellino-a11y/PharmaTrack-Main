"""La verifica dell'indirizzo email e' vera: senza conferma non si entra.

Fino al 3 dicembre la registrazione apriva subito la sessione e `email_verified`
restava un'informazione: chi si registrava con l'indirizzo di un altro entrava lo
stesso. Da qui in avanti:

- la registrazione crea l'account, manda il link e NON apre la sessione;
- il login risponde 403 con codice "email_da_verificare" finche' l'indirizzo non
  e' confermato;
- il link (/auth/verify-email) lo conferma, e da quel momento si entra;
- il link si puo' far rimandare anche senza sessione, indicando l'indirizzo, con
  risposta sempre uguale (non si scopre chi e' registrato);
- gli account creati prima della regola (senza `verifica_obbligatoria`) non
  vengono bloccati: nessuna farmacia che lavora resta fuori;
- se l'email non parte, l'account non resta chiuso per sempre;
- chi entra con Google non fa un secondo giro: Google ha gia' confermato.
"""
from __future__ import annotations

import os

import pytest

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ.setdefault("DB_NAME", "pharmatrack_test")

from fastapi.testclient import TestClient  # noqa: E402

from _finto_db import FintoDb  # noqa: E402

DATI = {"email": "nuovo@farmacia.it", "password": "Password123!", "name": "Nuovo",
        "pharmacy_name": "Farmacia Nuova", "pharmacy_address": "Via Roma 1",
        "pharmacy_phone": "0212345"}


def _client(monkeypatch, email_ok=True):
    import server
    from app.core import security
    from app.core.limiter import limiter
    from app.routers import driver_auth, pharmacy_auth

    finto = FintoDb()
    for modulo in (security, pharmacy_auth, driver_auth):
        monkeypatch.setattr(modulo, "db", finto)

    async def _invio(*_a, **_k):
        return email_ok

    monkeypatch.setattr(pharmacy_auth, "send_transactional_email", _invio)
    monkeypatch.setattr(limiter, "enabled", False)
    return TestClient(server.app), finto


def test_la_registrazione_non_apre_la_sessione_e_chiede_la_conferma(monkeypatch):
    client, db = _client(monkeypatch)
    risposta = client.post("/api/auth/register", json=DATI)
    assert risposta.status_code == 200, risposta.text
    corpo = risposta.json()
    assert corpo["verifica_richiesta"] is True
    assert db.users.docs[0]["verifica_obbligatoria"] is True
    assert db.users.docs[0]["email_verified"] is False
    assert db.user_sessions.docs == []
    assert db.email_verifications.docs, "il link di conferma deve essere stato creato"


def test_senza_conferma_il_login_e_chiuso_con_un_codice_chiaro(monkeypatch):
    client, _ = _client(monkeypatch)
    client.post("/api/auth/register", json=DATI)
    login = client.post("/api/auth/login", json={"email": DATI["email"], "password": DATI["password"]})
    assert login.status_code == 403
    assert login.json()["detail"]["codice"] == "email_da_verificare"


def test_dopo_la_conferma_si_entra(monkeypatch):
    client, db = _client(monkeypatch)
    client.post("/api/auth/register", json=DATI)
    token = db.email_verifications.docs[0]["token"]
    assert client.post("/api/auth/verify-email", json={"token": token}).status_code == 200
    assert db.users.docs[0]["email_verified"] is True
    login = client.post("/api/auth/login", json={"email": DATI["email"], "password": DATI["password"]})
    assert login.status_code == 200, login.text
    assert db.user_sessions.docs


def test_il_link_si_puo_rimandare_senza_sessione(monkeypatch):
    client, db = _client(monkeypatch)
    client.post("/api/auth/register", json=DATI)
    primo = db.email_verifications.docs[0]["token"]
    risposta = client.post("/api/auth/resend-verification", json={"email": DATI["email"]})
    assert risposta.status_code == 200
    assert db.email_verifications.docs[0]["token"] != primo


def test_la_risposta_del_rimando_non_dice_chi_e_registrato(monkeypatch):
    client, _ = _client(monkeypatch)
    ignoto = client.post("/api/auth/resend-verification", json={"email": "nessuno@altrove.it"})
    assert ignoto.status_code == 200
    assert "in attesa di conferma" in ignoto.json()["message"]


def test_gli_account_vecchi_non_vengono_bloccati(monkeypatch):
    """Chi si e' registrato prima della regola non ha `verifica_obbligatoria`."""
    client, db = _client(monkeypatch)
    from app.core.passwords import hash_password

    db.users.docs.append({
        "user_id": "user_vecchio", "email": "vecchio@farmacia.it",
        "password_hash": hash_password("Password123!"), "name": "Vecchio",
        "role": "pharmacy", "is_active": True, "email_verified": False,
    })
    login = client.post("/api/auth/login", json={"email": "vecchio@farmacia.it", "password": "Password123!"})
    assert login.status_code == 200, login.text


def test_se_l_email_non_parte_l_account_non_resta_chiuso(monkeypatch):
    client, db = _client(monkeypatch, email_ok=False)
    risposta = client.post("/api/auth/register", json=DATI)
    assert risposta.status_code == 200
    assert risposta.json()["verifica_richiesta"] is False
    assert db.users.docs[0]["email_verified"] is True
    assert db.user_sessions.docs, "si entra subito, altrimenti la registrazione sarebbe morta"
