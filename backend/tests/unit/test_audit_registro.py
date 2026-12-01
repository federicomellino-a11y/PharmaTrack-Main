"""Registro azioni, storia dei percorsi e gestione errori.

Tre cose che l'assistenza deve poter fare davvero:
  - rileggere chi ha fatto cosa (anche un fattorino, non solo la farmacia);
  - rileggere il percorso di un fattorino in un giorno preciso;
  - prendere in carico un errore e chiuderlo.

Qui si prova il comportamento, non la presenza delle rotte: che il registro
scriva, che non registri le letture, che non si porti dietro i valori dei
parametri (dati personali) e che i percorsi si leggano dal giorno giusto.
"""
from __future__ import annotations

import asyncio
import os
from datetime import datetime, timedelta, timezone

import pytest

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ.setdefault("DB_NAME", "pharmatrack_test")

from _finto_db import FintoDb  # noqa: E402
from app.core import audit  # noqa: E402


class FintaRichiesta:
    def __init__(self, metodo="POST", percorso="/api/deliveries", parametri=None, cookie=None, ip="10.0.0.1"):
        self.method = metodo
        self.url = type("Url", (), {"path": percorso, "query": ""})()
        self.query_params = parametri or {}
        self.cookies = cookie or {}
        self.client = type("Client", (), {"host": ip})()
        self.headers = {"user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/126"}


@pytest.fixture
def db_finto(monkeypatch):
    finto = FintoDb()
    monkeypatch.setattr(audit, "db", finto)
    return finto


def test_l_entita_si_ricava_dal_percorso():
    assert audit.entita_del_percorso("/api/deliveries/del_123456") == ("consegna", "del_123456")
    assert audit.entita_del_percorso("/api/customers") == ("cliente", None)
    # "new" e "settle" sono azioni, non identificativi: non vanno scambiati per record.
    assert audit.entita_del_percorso("/api/deliveries/new") == ("consegna", None)
    assert audit.entita_del_percorso("/api/shifts/sh_1/settle") == ("turno", None)
    assert audit.entita_del_percorso("/api/driver/location")[0] == "fattorino"


def test_la_scrittura_registra_chi_cosa_ed_esito(db_finto):
    richiesta = FintaRichiesta(metodo="PUT", percorso="/api/deliveries/del_abcdef", parametri={"stato": "x"})
    asyncio.run(audit.scrivi_azione(
        request=richiesta,
        esito=200,
        durata_ms=12,
        identita_pronta={"actor": "mario@farmacia.it", "actor_id": "u1", "actor_role": "pharmacy", "pharmacy_id": "u1"},
    ))
    riga = db_finto.audit_log.docs[0]
    assert riga["actor"] == "mario@farmacia.it"
    assert riga["actor_role"] == "pharmacy"
    assert riga["entity"] == "consegna"
    assert riga["entity_id"] == "del_abcdef"
    assert riga["action"] == "aggiorna"
    assert riga["esito"] == "ok"
    assert riga["detail"]["stato"] == 200
    assert riga["detail"]["durata_ms"] == 12
    # La data vera serve all'indice di scadenza (24 mesi).
    assert isinstance(riga["creato_il"], datetime)


def test_i_valori_dei_parametri_non_finiscono_nel_registro(db_finto):
    """La query string può contenere nome e telefono di un paziente: si
    registrano i nomi dei parametri, mai i valori."""
    richiesta = FintaRichiesta(percorso="/api/customers", parametri={"q": "Mario Rossi", "telefono": "3331234567"})
    asyncio.run(audit.scrivi_azione(request=richiesta, esito=200, durata_ms=3,
                                    identita_pronta={"actor": "f", "actor_id": "u1", "actor_role": "pharmacy"}))
    riga = db_finto.audit_log.docs[0]
    assert riga["detail"]["parametri"] == ["q", "telefono"]
    testo = str(riga)
    assert "Mario Rossi" not in testo
    assert "3331234567" not in testo


def test_un_errore_del_server_resta_scritto_come_errore(db_finto):
    richiesta = FintaRichiesta(percorso="/api/drivers/drv_1", metodo="DELETE")
    asyncio.run(audit.scrivi_azione(request=richiesta, esito=500, durata_ms=40,
                                    identita_pronta={"actor": "f", "actor_id": "u1", "actor_role": "pharmacy"}))
    assert db_finto.audit_log.docs[0]["esito"] == "errore"


def test_il_registro_non_ferma_la_richiesta_se_il_database_e_giu(monkeypatch):
    class DbRotto:
        class audit_log:
            @staticmethod
            async def insert_one(_doc):
                raise RuntimeError("mongo giu")

    monkeypatch.setattr(audit, "db", DbRotto)
    # Non deve sollevare: la richiesta dell'utente vale più del registro.
    asyncio.run(audit.scrivi_azione(
        request=FintaRichiesta(), esito=200, durata_ms=1,
        identita_pronta={"actor": "f", "actor_id": "u1", "actor_role": "pharmacy"},
    ))


def test_le_letture_e_il_rumore_non_si_registrano():
    assert "GET" not in audit.METODI_REGISTRATI
    for percorso in ("/api/client-error", "/api/integrations/winfarm/heartbeat", "/api/health"):
        assert percorso.startswith(audit.PERCORSI_ESCLUSI)


def test_il_fattorino_ha_la_sua_identita(db_finto):
    db_finto.driver_sessions.docs.append({"session_token": "tok-driver", "driver_id": "drv_1"})
    db_finto.drivers.docs.append({"driver_id": "drv_1", "name": "Luca Bianchi", "pharmacy_id": "u1"})
    chi = asyncio.run(audit.identita(FintaRichiesta(cookie={"driver_session_token": "tok-driver"})))
    assert chi["actor"] == "Luca Bianchi"
    assert chi["actor_role"] == "driver"
    assert chi["pharmacy_id"] == "u1"


def test_la_farmacia_ha_la_sua_identita(db_finto):
    db_finto.user_sessions.docs.append({"session_token": "tok-farmacia", "user_id": "u9"})
    db_finto.users.docs.append({"user_id": "u9", "email": "f@farmacia.it", "pharmacy_name": "Farmacia Prova"})
    chi = asyncio.run(audit.identita(FintaRichiesta(cookie={"session_token": "tok-farmacia"})))
    assert chi["actor"] == "f@farmacia.it"
    assert chi["actor_role"] == "pharmacy"
    assert chi["pharmacy_name"] == "Farmacia Prova"


def test_senza_sessione_l_identita_e_anonima(db_finto):
    chi = asyncio.run(audit.identita(FintaRichiesta()))
    assert chi["actor_role"] == "anonimo"


def test_il_percorso_si_legge_solo_nel_giorno_chiesto(db_finto):
    from app.routers import admin_assistenza as admin

    db_finto.drivers.docs.append({"driver_id": "drv_1", "name": "Luca Bianchi", "pharmacy_id": "u1"})
    oggi = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    ieri = oggi - timedelta(days=1)
    db_finto.driver_positions.docs.extend([
        {"driver_id": "drv_1", "lat": 40.85, "lng": 14.30, "rilevato_il": ieri, "rilevato_il_iso": ieri.isoformat()},
        {"driver_id": "drv_1", "lat": 40.86, "lng": 14.31, "rilevato_il": oggi + timedelta(hours=9), "rilevato_il_iso": (oggi + timedelta(hours=9)).isoformat()},
        {"driver_id": "drv_1", "lat": 40.87, "lng": 14.32, "rilevato_il": oggi + timedelta(hours=10), "rilevato_il_iso": (oggi + timedelta(hours=10)).isoformat()},
    ])
    monkeypatch_admin = pytest.MonkeyPatch()
    monkeypatch_admin.setattr(admin, "db", db_finto)
    try:
        esito = asyncio.run(admin.admin_driver_route(driver_id="drv_1", giorno=None, limite=100, admin={"email": "a"}))
    finally:
        monkeypatch_admin.undo()
    assert esito["totale_punti"] == 2
    assert esito["distanza_km"] > 0
    assert esito["giorno"] == oggi.date().isoformat()


def test_la_distanza_di_un_giro_si_calcola():
    from app.routers.admin_assistenza import _distanza_km

    # Due punti a un chilometro circa di distanza in latitudine.
    punti = [{"lat": 40.8500, "lng": 14.3000}, {"lat": 40.8590, "lng": 14.3000}]
    assert 0.9 < _distanza_km(punti) < 1.1
    assert _distanza_km([{"lat": 1, "lng": 1}]) == 0


def test_la_consegna_eliminata_si_puo_rimettere(db_finto):
    """Il caso dell'assistenza: "è sparita una consegna"."""
    from app.routers import admin_assistenza as admin

    documento = {
        "delivery_id": "del_9f8e7d6c",
        "pharmacy_id": "u1",
        "customer_name": "Maria Rossi",
        "customer_address": "Via Roma 12",
        "status": "cancelled",
        "amount": 12.5,
    }
    db_finto.deleted_deliveries.docs.append({
        "delivery": documento,
        "delivery_id": "del_9f8e7d6c",
        "pharmacy_id": "u1",
        "deleted_by": "u1",
        "deleted_by_email": "f@farmacia.it",
        "deleted_at": "2026-11-30T10:00:00+00:00",
        "restored_at": None,
    })
    monkeypatch_admin = pytest.MonkeyPatch()
    monkeypatch_admin.setattr(admin, "db", db_finto)
    try:
        elenco = asyncio.run(admin.admin_deleted_deliveries(
            q=None, pharmacy_id=None, solo_da_recuperare=True, page=1, limit=25, admin={"email": "a"},
        ))
        assert elenco["total"] == 1
        assert elenco["items"][0]["customer_name"] == "Maria Rossi"
        assert elenco["items"][0]["deleted_by_email"] == "f@farmacia.it"

        esito = asyncio.run(admin.admin_restore_delivery("del_9f8e7d6c", admin={"email": "a"}))
        assert esito["restored"] is True
    finally:
        monkeypatch_admin.undo()

    # La consegna è tornata in elenco, identica.
    tornata = db_finto.deliveries.docs[0]
    assert tornata["delivery_id"] == "del_9f8e7d6c"
    assert tornata["customer_address"] == "Via Roma 12"
    # E non compare più fra quelle da recuperare.
    assert db_finto.deleted_deliveries.docs[0]["restored_at"] is not None


def test_ripristinare_due_volte_la_stessa_consegna_e_un_errore_chiaro(db_finto):
    from app.routers import admin_assistenza as admin
    from fastapi import HTTPException

    db_finto.deleted_deliveries.docs.append({
        "delivery": {"delivery_id": "del_dup", "pharmacy_id": "u1"},
        "delivery_id": "del_dup",
        "pharmacy_id": "u1",
        "deleted_at": "2026-11-30T10:00:00+00:00",
        "restored_at": None,
    })
    monkeypatch_admin = pytest.MonkeyPatch()
    monkeypatch_admin.setattr(admin, "db", db_finto)
    try:
        asyncio.run(admin.admin_restore_delivery("del_dup", admin={"email": "a"}))
        with pytest.raises(HTTPException) as errore:
            asyncio.run(admin.admin_restore_delivery("del_dup", admin={"email": "a"}))
        assert errore.value.status_code == 404
    finally:
        monkeypatch_admin.undo()


def test_la_ricerca_del_registro_trova_anche_l_identificativo():
    """L'assistenza cerca "del_8f3a...", non il nome dell'azione."""
    from app.routers.admin import _filtro_attivita

    filtro = _filtro_attivita(q="del_8f3a")
    campi = " ".join(str(condizione) for condizione in filtro["$or"])
    assert "entity_id" in campi
    assert "detail.percorso" in campi

    # Quando si cerca insieme per persona e per testo le due condizioni non si
    # mangiano a vicenda: prima ne sopravviveva una sola.
    combinato = _filtro_attivita(actor="mario", q="rossi")
    assert "$and" in combinato
    assert len(combinato["$and"]) == 2
    assert "mario" in str(combinato["$and"][0])
    assert "rossi" in str(combinato["$and"][1])

    # Con il ruolo attivo, invece, il testo convive con il filtro sul ruolo.
    per_ruolo = _filtro_attivita(role="driver", q="mario")
    assert per_ruolo["actor_role"] == "driver"
    assert "$or" in per_ruolo
