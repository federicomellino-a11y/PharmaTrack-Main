"""Cosa resta di una farmacia chiusa, e chi puo' leggerlo.

Chiesto da Federico il 4/12: "forse meglio che restano per un po' a disposizione
del superadmin". Cosi' i registri che servono a ricostruire un caso (azioni,
percorsi, consegne eliminate) non spariscono con l'account: restano 90 giorni,
marcati con la scadenza, e si leggono solo dal super amministratore.
"""
from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

import pytest

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ.setdefault("DB_NAME", "pharmatrack_test")

from fastapi import HTTPException  # noqa: E402

from _finto_db import FintoDb  # noqa: E402
from app.routers import admin_assistenza  # noqa: E402


def _registro(giorni=60):
    adesso = datetime.now(timezone.utc)
    return {
        "pharmacy_id": "user_chiusa",
        "email": "chiusa@farmacia.it",
        "nome": "Farmacia Chiusa",
        "cancellato_il": adesso,
        "cancellato_il_iso": adesso.isoformat(),
        "conservato_fino_a": adesso + timedelta(days=giorni),
        "conservati": {"posizioni": 3, "consegne_eliminate": 1, "azioni": 7},
    }


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.mark.anyio
async def test_l_elenco_dice_cosa_resta_e_per_quanto(monkeypatch):
    db = FintoDb()
    db.account_cancellati.docs.append(_registro())
    monkeypatch.setattr(admin_assistenza, "db", db)

    esito = await admin_assistenza.admin_account_cancellati(admin={"email": "admin@x"})

    assert esito["total"] == 1
    voce = esito["items"][0]
    assert voce["email"] == "chiusa@farmacia.it"
    assert voce["conservati"]["posizioni"] == 3
    assert 55 <= voce["giorni_rimasti"] <= 60


@pytest.mark.anyio
async def test_il_dettaglio_mostra_consegne_e_percorsi_conservati(monkeypatch):
    db = FintoDb()
    db.account_cancellati.docs.append(_registro())
    db.deleted_deliveries.docs.append({
        "pharmacy_id": "user_chiusa", "delivery_id": "del_1",
        "deleted_at": "2026-12-01T09:00:00+00:00", "deleted_by_email": "chiusa@farmacia.it",
        "delivery": {"customer_name": "Rossi", "amount": 18.5, "status": "annullata"},
    })
    for ora in ("2026-12-01T09:00:00+00:00", "2026-12-01T09:10:00+00:00"):
        db.driver_positions.docs.append({
            "pharmacy_id": "user_chiusa", "driver_id": "drv_1",
            "lat": 40.85, "lng": 14.25, "rilevato_il_iso": ora,
        })
    monkeypatch.setattr(admin_assistenza, "db", db)

    esito = await admin_assistenza.admin_account_cancellato("user_chiusa", admin={"email": "admin@x"})

    assert esito["registro"]["email"] == "chiusa@farmacia.it"
    assert esito["consegne_eliminate"][0]["delivery"]["customer_name"] == "Rossi"
    assert len(esito["percorsi"]) == 1
    percorso = esito["percorsi"][0]
    assert percorso["driver_id"] == "drv_1"
    assert percorso["giorno"] == "2026-12-01"
    assert percorso["punti"] == 2
    assert percorso["km"] >= 0


@pytest.mark.anyio
async def test_un_identificativo_sconosciuto_non_inventa_niente(monkeypatch):
    db = FintoDb()
    monkeypatch.setattr(admin_assistenza, "db", db)
    with pytest.raises(HTTPException) as errore:
        await admin_assistenza.admin_account_cancellato("user_mai_esistito", admin={"email": "admin@x"})
    assert errore.value.status_code == 404


def test_le_rotte_sono_solo_del_super_amministratore():
    """Senza sessione admin non si legge niente: la dipendenza c'e' su entrambe."""
    import inspect

    for funzione in (admin_assistenza.admin_account_cancellati,
                     admin_assistenza.admin_account_cancellato):
        firma = inspect.signature(funzione)
        assert "admin" in firma.parameters
        assert firma.parameters["admin"].default.dependency is admin_assistenza.get_current_admin
