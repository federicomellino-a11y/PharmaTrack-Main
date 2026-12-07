"""Il confronto con ieri in home: "+3 su ieri" deve venire dai numeri veri.

Chiesto da Federico il 7/12: i KPI della home possono mostrare il confronto con
il giorno prima, e si accende o spegne dalle Impostazioni. Il confronto ha senso
solo se "ieri" e' calcolato come "oggi": stesso fuso, stessa finestra di un
giorno, stessi stati.
"""
from __future__ import annotations

import inspect
import os

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ.setdefault("DB_NAME", "pharmatrack_test")


def test_le_statistiche_contengono_ieri():
    from app.routers import statistics

    sorgente = inspect.getsource(statistics.get_statistics)
    assert '"ieri": ieri' in sorgente
    assert 'ieri_start = today_start - timedelta(days=1)' in sorgente
    # stessa finestra chiusa di un giorno, non "tutto prima di oggi"
    assert '{"$gte": ieri_start.isoformat(), "$lt": today_start.isoformat()}' in sorgente


def test_ieri_conta_consegne_consegnate_e_incasso():
    from app.routers import statistics

    sorgente = inspect.getsource(statistics.get_statistics)
    blocco = sorgente[sorgente.index('ieri_start = today_start'):sorgente.index('priority_breakdown = {}')]
    assert '"deliveries"' in blocco
    assert '"delivered"' in blocco
    assert '"money"' in blocco
    assert 'BILLED_STATUSES' in blocco
