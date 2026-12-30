"""Il grafico della home ha tre periodi: settimana, mese, anno.

Chiesto da Federico il 7/12: c'erano "andamento settimanale" e "mese in corso"
in due punti diversi, ora un solo pannello con il selettore. Il mensile sono gli
ultimi 30 giorni (non il mese corrente: un mese parziale sembra un crollo) e
l'annuale sono 12 mesi.
"""
from __future__ import annotations

import os
from datetime import datetime

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ.setdefault("DB_NAME", "pharmatrack_test")


def test_le_tre_serie_hanno_la_lunghezza_giusta():
    from app.core.clock import ROME_TZ
    from app.routers.statistics import _punti_giornalieri, _punti_mensili

    adesso = datetime(2026, 12, 7, 12, 0, tzinfo=ROME_TZ)
    conteggi = {"2026-12-07": 3, "2026-12-06": 2, "2026-11-10": 1}
    settimana = _punti_giornalieri(conteggi, 7, adesso)
    mese = _punti_giornalieri(conteggi, 30, adesso)
    anno = _punti_mensili({"2026-12": 5, "2026-11": 9}, 12, adesso)

    assert len(settimana) == 7
    assert len(mese) == 30
    assert len(anno) == 12
    # l'ultimo punto e' oggi / il mese corrente
    assert settimana[-1]["date"] == "2026-12-07"
    assert settimana[-1]["completed"] == 3
    assert anno[-1]["date"] == "2026-12"
    assert anno[-1]["completed"] == 5
    assert anno[0]["date"] == "2026-01"


def test_i_giorni_senza_consegne_sono_zero_non_buchi():
    from app.core.clock import ROME_TZ
    from app.routers.statistics import _punti_giornalieri

    adesso = datetime(2026, 12, 7, 12, 0, tzinfo=ROME_TZ)
    settimana = _punti_giornalieri({"2026-12-01": 4}, 7, adesso)
    assert [p["completed"] for p in settimana] == [4, 0, 0, 0, 0, 0, 0]
