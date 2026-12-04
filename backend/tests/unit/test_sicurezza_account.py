"""Chi puo' diventare cosa: registrazione, profilo, fattorini.

Il controllo di sicurezza del 3/12 su registrazione account, profili e
registrazione fattorini. Non e' un test di comodo: ognuno di questi bloccava un
modo concreto di darsi piu' permessi di quelli che si hanno, o di leggere i dati
di un'altra farmacia.

Regole tenute ferme qui:
1. chi si registra e' sempre una farmacia e parte sempre in prova: il piano non
   arriva dal client;
2. il profilo si puo' aggiornare solo nei campi elencati (nome, dati della
   farmacia, impostazioni): ruolo, piano, scadenza della prova, chiave del PC e
   stato dell'account non si toccano da li';
3. un fattorino nasce dentro la farmacia che lo crea e non si legge da fuori;
4. le password hanno una regola minima, anche per i fattorini;
5. una sessione di un account disattivato non vale piu' niente.
"""
from __future__ import annotations

import os
import re
from pathlib import Path

import pytest

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ.setdefault("DB_NAME", "pharmatrack_test")

from app.models.schemas import DriverCreate, PharmacyRegister  # noqa: E402

RADICE = Path(__file__).resolve().parents[2]


def _sorgente(percorso: str) -> str:
    return (RADICE / percorso).read_text(encoding="utf-8")


# --- 1. registrazione -------------------------------------------------------

def test_la_registrazione_forza_ruolo_farmacia_e_piano_prova():
    codice = _sorgente("app/routers/pharmacy_auth.py")
    assert '"role": "pharmacy"' in codice
    # il piano arriva dalla funzione dei piani, non dal corpo della richiesta
    assert "**nuovo_profilo_piano()" in codice
    assert 'body.get("piano")' not in codice
    assert 'data.piano' not in codice


def test_il_modello_di_registrazione_non_accetta_ruolo_ne_piano():
    campi = set(PharmacyRegister.model_fields)
    assert campi == {
        "email", "password", "name", "pharmacy_name", "pharmacy_address",
        "pharmacy_phone", "pharmacy_lat", "pharmacy_lng",
    }


def test_password_debole_rifiutata_alla_registrazione():
    for debole in ("corta1", "soltantolettere", "12345678"):
        with pytest.raises(Exception):
            PharmacyRegister(email="a@b.it", password=debole, name="Farmacia")


# --- 2. profilo -------------------------------------------------------------

def test_il_profilo_aggiorna_solo_i_campi_elencati():
    codice = _sorgente("app/routers/pharmacy_auth.py")
    blocco = codice[codice.index("async def update_profile"):]
    blocco = blocco[:blocco.index("@router")] if "@router" in blocco else blocco
    elenco = re.search(r"for field in \[(.*?)\]", blocco, re.S)
    assert elenco, "il profilo deve aggiornare un elenco esplicito di campi"
    campi = set(re.findall(r'"([a-z_]+)"', elenco.group(1)))
    assert campi == {
        "pharmacy_name", "pharmacy_address", "pharmacy_phone",
        "pharmacy_lat", "pharmacy_lng", "settings", "name",
    }
    # niente scorciatoie: nessun $set costruito dal corpo intero
    assert "update_data = body" not in blocco
    assert '"$set": body' not in blocco
    for vietato in ("piano", "role", "is_active", "bridge_token", "email", "password_hash"):
        assert vietato not in campi, f"il profilo non deve poter scrivere {vietato}"


def test_nessuna_rotta_scrive_il_piano_dal_corpo_della_richiesta():
    """Il piano si assegna dall'area admin, non da una richiesta della farmacia."""
    for percorso in RADICE.glob("app/routers/*.py"):
        if percorso.name in ("admin.py", "admin_db.py", "admin_assistenza.py", "plan.py"):
            continue
        testo = percorso.read_text(encoding="utf-8")
        assert not re.search(r'"piano"\s*:\s*body', testo), percorso.name
        assert not re.search(r'\["piano"\]\s*=\s*body', testo), percorso.name


# --- 3. fattorini -----------------------------------------------------------

def test_il_fattorino_nasce_dentro_la_farmacia_che_lo_crea():
    codice = _sorgente("app/routers/drivers.py")
    assert '"pharmacy_id": user["user_id"]' in codice


def test_le_letture_di_un_fattorino_filtrano_per_farmacia():
    codice = _sorgente("app/routers/drivers.py")
    # ogni ricerca di un fattorino deve portare con se' la farmacia
    letture = re.findall(r'db\.drivers\.find_one\(\s*\{([^}]*)\}', codice, re.S)
    assert letture, "nessuna lettura trovata: il test va aggiornato"
    for condizioni in letture:
        assert "pharmacy_id" in condizioni, f"lettura senza farmacia: {condizioni.strip()[:80]}"


def test_password_del_fattorino_segue_la_stessa_regola():
    with pytest.raises(Exception):
        DriverCreate(name="Mario", phone="333", email="m@b.it", password="corta1")
    assert DriverCreate(name="Mario", phone="333", email="m@b.it", password="buona123").password == "buona123"


# --- 4. sessioni ------------------------------------------------------------

def test_account_disattivato_perde_la_sessione():
    codice = _sorgente("app/core/security.py")
    assert 'if user.get("is_active", True) is False' in codice
    assert 'delete_many({"user_id": user["user_id"]})' in codice
    # e vale anche per il fattorino, con la farmacia controllata a parte
    assert 'if not driver.get("is_active", True)' in codice
    assert 'Farmacia associata disattivata' in _sorgente("app/routers/driver_auth.py")


# --- 5. segreti fuori dai posti sbagliati ----------------------------------

def test_il_link_di_reset_non_finisce_nel_registro():
    """Il token di reset e' una credenziale: nei log non ci va."""
    codice = _sorgente("app/routers/pharmacy_auth.py")
    assert "reset URL: %s" not in codice
    assert "reset_url)" not in codice.replace('f"{APP_BASE_URL}/reset-password?token={reset_token}"', "")
    assert "Email di recupero password non inviata" in codice


def test_la_chiave_del_pc_non_esce_dalla_rotta_che_la_mostra():
    """/auth/me si chiama a ogni apertura di pagina: niente bridge_token."""
    codice = _sorgente("app/routers/pharmacy_auth.py")
    blocco = codice[codice.index("async def get_me"):]
    blocco = blocco[:blocco.index("@router")]
    assert "bridge_token" in blocco
    assert "password_hash" in blocco


# --- 6. cancellazione dell'account ------------------------------------------

def test_cancellare_l_account_porta_via_i_dati_operativi():
    """I dati di lavoro se ne vanno subito con la farmacia."""
    codice = _sorgente("app/core/security.py")
    blocco = codice[codice.index("async def delete_pharmacy_account_data"):]
    blocco = blocco[:blocco.index("async def ", 10)] if "async def " in blocco[10:] else blocco
    for collezione in ("drivers", "deliveries", "customers", "driver_sessions",
                       "messages", "driver_shifts", "notifications", "user_sessions",
                       "email_verifications", "password_reset_tokens"):
        assert f"db.{collezione}.delete_many" in blocco, collezione
    assert 'db.users.delete_one({"user_id": user_id})' in blocco


def test_i_registri_di_assistenza_restano_marcati_e_con_scadenza():
    """Chiesto da Federico il 4/12: i registri restano un po' per il super admin."""
    codice = _sorgente("app/core/security.py")
    blocco = codice[codice.index("async def delete_pharmacy_account_data"):]
    blocco = blocco[:blocco.index("async def ", 10)] if "async def " in blocco[10:] else blocco
    # non si cancellano: si marcano, con la data oltre la quale spariscono
    for collezione in ("driver_positions", "deleted_deliveries", "audit_log"):
        assert f"db.{collezione}.delete_many" not in blocco, collezione
        assert f"db.{collezione}" in blocco, collezione
    assert "conservato_fino_a" in blocco
    assert "GIORNI_CONSERVAZIONE_ASSISTENZA" in codice
    # e resta la traccia della chiusura, con cosa e' stato conservato
    assert "db.account_cancellati.insert_one" in blocco
