"""Il periodo "Oggi" dei Report.

Il banco che chiude la giornata vuole i numeri di adesso: prima il periodo piu'
corto era la settimana, quindi la giornata in corso restava mescolata ai giorni
prima e non c'era modo di leggere il fatturato di oggi.
"""
from datetime import datetime, timedelta, timezone

from app.core.analytics import PERIODI_GIORNI, inizio_periodo

ADESSO = datetime(2026, 12, 2, 15, 30, tzinfo=timezone.utc)


def test_oggi_esiste_e_vale_un_giorno():
    assert PERIODI_GIORNI["day"] == 1


def test_gli_altri_periodi_non_cambiano():
    # Il nuovo periodo non deve spostare i numeri di quelli che esistevano.
    assert PERIODI_GIORNI["week"] == 7
    assert PERIODI_GIORNI["month"] == 30
    assert PERIODI_GIORNI["quarter"] == 90
    assert PERIODI_GIORNI["year"] == 365


def test_oggi_parte_da_mezzanotte():
    inizio, giorni = inizio_periodo("day", ADESSO)
    assert giorni == 1
    assert inizio == datetime(2026, 12, 2, 0, 0, tzinfo=timezone.utc)


def test_la_settimana_resta_com_era():
    inizio, giorni = inizio_periodo("week", ADESSO)
    assert giorni == 7
    assert inizio == datetime(2026, 11, 25, 0, 0, tzinfo=timezone.utc)


def test_periodo_sconosciuto_ricade_sul_mese():
    inizio, giorni = inizio_periodo("boh", ADESSO)
    assert giorni == 30
    assert inizio == (ADESSO - timedelta(days=30)).replace(hour=0, minute=0, second=0, microsecond=0)
