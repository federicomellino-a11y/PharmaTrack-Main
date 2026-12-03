"""Il lettore dello schermo: una sola logica per lo script .ps1 e per l'eseguibile.

Il 3/12 Federico ha detto che in Winfarm le righe non si possono selezionare,
quindi l'eseguibile non puo' piu' basarsi su Ctrl+C: deve leggere lo schermo
come fa lo script PowerShell. Per non avere due letture diverse (una che
funziona e una che si aggiorna per conto suo), le funzioni di lettura vivono in
un modulo solo e finiscono dentro tutti e due i programmi.

Questi test tengono ferme tre cose:
- il lettore autonomo esiste, contiene le funzioni condivise e sa scrivere il
  JSON che l'eseguibile si aspetta;
- lo script .ps1 completo contiene ancora quelle funzioni (se qualcuno cambia
  la sostituzione, il pulsante magico resterebbe senza lettura);
- la rotta che serve il lettore risponde e non e' pubblica.
"""
from __future__ import annotations

import os

import pytest

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ.setdefault("DB_NAME", "pharmatrack_test")

from _finto_db import FintoDb  # noqa: E402
from app.core import winfarm_lettore, winfarm_tray  # noqa: E402
from app.routers import integrations  # noqa: E402

FUNZIONI = ("function Leggi-Finestre", "function Leggi-Vendita",
            "function Attendi-WinRT", "function Leggi-Parole")


def test_il_lettore_autonomo_contiene_le_funzioni_condivise():
    script = winfarm_lettore.script_lettore()
    for funzione in FUNZIONI:
        assert funzione in script, funzione
    # niente segnaposto rimasti: lo script deve essere eseguibile cosi' com'e'
    assert "@@" not in script


def test_il_lettore_scrive_un_json_con_controlli_e_parole():
    script = winfarm_lettore.script_lettore()
    # il contratto con l'eseguibile: file di uscita, UTF-8, stesse chiavi
    assert "[Parameter(Mandatory = $true)][string]$OutFile" in script
    assert "WriteAllText($OutFile" in script
    for chiave in ("ok =", "motivo =", "controlli =", "parole =", "candidati =", "scelta ="):
        assert chiave in script, chiave
    # l'eseguibile sceglie la finestra: deve poterla indicare e saltare l'OCR
    assert "[int]$Indice" in script
    assert "[switch]$SoloControlli" in script
    assert "UTF8Encoding($false)" in script


def test_lo_script_completo_usa_le_stesse_funzioni():
    script = winfarm_tray.render_tray_script(
        "https://esempio.test", "wf_token", "Farmacia Prova", api_url="https://api.esempio.test")
    for funzione in FUNZIONI:
        assert funzione in script, funzione
    assert "@@FUNZIONI_LETTURA@@" not in script
    # le altre sostituzioni continuano a funzionare
    assert "@@VERSION@@" not in script
    assert str(winfarm_tray.VERSIONE_PULSANTE) in script


@pytest.mark.anyio
async def test_la_rotta_del_lettore_non_e_pubblica(monkeypatch):
    from test_consegna_veloce import FintaRichiesta

    db = FintoDb()
    monkeypatch.setattr(integrations, "db", db)
    with pytest.raises(Exception) as errore:
        await integrations.winfarm_lettore(FintaRichiesta())
    assert getattr(errore.value, "status_code", None) == 401


@pytest.mark.anyio
async def test_la_rotta_del_lettore_serve_lo_script_col_token_del_pc(monkeypatch):
    from test_consegna_veloce import FintaRichiesta, _farmacia

    db = _farmacia(token="wf_buona")
    monkeypatch.setattr(integrations, "db", db)
    risposta = await integrations.winfarm_lettore(
        FintaRichiesta(headers={"X-Bridge-Token": "wf_buona"}))
    testo = risposta.body.decode("utf-8-sig")
    assert 'filename="pharmatrack-lettore.ps1"' in risposta.headers["Content-Disposition"]
    assert "function Leggi-Finestre" in testo
    assert len(testo) > 3000
