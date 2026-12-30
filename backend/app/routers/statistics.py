import logging
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends

from app.core.clock import ROME_TZ
from app.core.database import db
from app.core.security import (
    get_current_user,
)
from app.core.cache import cache_get, cache_set
from app.core.delivery_lifecycle import BILLED_STATUSES, STATI_CONSEGNATI

from app.core.reporting import minuti_consegna

logger = logging.getLogger(__name__)
router = APIRouter()



async def _serie_consegnate(pharmacy_id: str, inizio_iso: str, per_mese: bool = False):
    """Consegnate per giorno (o per mese) da una data in poi.

    Una sola aggregazione invece di un count_documents per ogni punto: con tre
    periodi (settimana, mese, anno) i conteggi sarebbero stati decine per ogni
    apertura della home.
    """
    chiave = {"$substrBytes": ["$actual_delivery", 0, 7]} if per_mese else {"$substrBytes": ["$actual_delivery", 0, 10]}
    pipeline = [
        {"$match": {
            "pharmacy_id": pharmacy_id,
            "status": {"$in": list(STATI_CONSEGNATI)},
            "actual_delivery": {"$gte": inizio_iso},
        }},
        {"$group": {"_id": chiave, "n": {"$sum": 1}}},
    ]
    return {doc["_id"]: doc["n"] async for doc in db.deliveries.aggregate(pipeline)}


def _punti_giornalieri(conteggi: dict, giorni: int, adesso, etichette=True):
    punti = []
    for i in range(giorni - 1, -1, -1):
        giorno = (adesso - timedelta(days=i))
        chiave = giorno.strftime("%Y-%m-%d")
        punti.append({
            "date": chiave,
            "day": giorno.strftime("%a"),
            "label": giorno.strftime("%d/%m") if etichette else giorno.strftime("%a"),
            "completed": conteggi.get(chiave, 0),
        })
    return punti


def _punti_mensili(conteggi: dict, mesi: int, adesso):
    punti = []
    primo = adesso.replace(day=1)
    for i in range(mesi - 1, -1, -1):
        mese = primo
        for _ in range(i):
            mese = (mese - timedelta(days=1)).replace(day=1)
        chiave = mese.strftime("%Y-%m")
        punti.append({
            "date": chiave,
            "day": mese.strftime("%b"),
            "label": mese.strftime("%m/%y"),
            "completed": conteggi.get(chiave, 0),
        })
    return punti


@router.get("/statistics")
async def get_statistics(user: dict = Depends(get_current_user)):
    pharmacy_id = user["user_id"]
    cache_key = f"statistics:{pharmacy_id}"
    cached = await cache_get(cache_key)
    if cached is not None:
        return cached
    total_customers = await db.customers.count_documents({"pharmacy_id": pharmacy_id})
    total_drivers = await db.drivers.count_documents({"pharmacy_id": pharmacy_id})
    active_drivers = await db.drivers.count_documents({"pharmacy_id": pharmacy_id, "is_active": True})
    total_deliveries = await db.deliveries.count_documents({"pharmacy_id": pharmacy_id})
    pending_deliveries = await db.deliveries.count_documents({"pharmacy_id": pharmacy_id, "status": {"$in": ["da_preparare", "pronta", "pending"]}})
    active_deliveries = await db.deliveries.count_documents({"pharmacy_id": pharmacy_id, "status": {"$in": ["assigned", "picked_up", "in_transit"]}})
    completed_deliveries = await db.deliveries.count_documents({"pharmacy_id": pharmacy_id, "status": "delivered"})
    cancelled_deliveries = await db.deliveries.count_documents({"pharmacy_id": pharmacy_id, "status": "cancelled"})
    now_local = datetime.now(ROME_TZ)
    today_start = now_local.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    today_deliveries = await db.deliveries.count_documents({"pharmacy_id": pharmacy_id, "created_at": {"$gte": today_start.isoformat()}})
    today_completed = await db.deliveries.count_documents({"pharmacy_id": pharmacy_id, "status": {"$in": list(STATI_CONSEGNATI)}, "actual_delivery": {"$gte": today_start.isoformat()}})
    weekly_data = []
    for i in range(6, -1, -1):
        day = datetime.now(ROME_TZ) - timedelta(days=i)
        day_start = day.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
        day_end = day_start + timedelta(days=1)
        count = await db.deliveries.count_documents({"pharmacy_id": pharmacy_id, "created_at": {"$gte": day_start.isoformat(), "$lt": day_end.isoformat()}})
        completed = await db.deliveries.count_documents({"pharmacy_id": pharmacy_id, "status": {"$in": list(STATI_CONSEGNATI)}, "actual_delivery": {"$gte": day_start.isoformat(), "$lt": day_end.isoformat()}})
        weekly_data.append({"date": day_start.strftime("%Y-%m-%d"), "day": day_start.strftime("%a"), "total": count, "completed": completed})
    # --- Andamento: tre periodi, un solo grafico con il selettore ---
    # Il mensile non e' "il mese corrente": trenta giorni si leggono come una
    # striscia continua, mentre i mesi parziali ingannano (il 3 del mese sembra
    # un crollo). L'annuale e' per mese, dodici punti.
    inizio_30 = (now_local - timedelta(days=29)).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    inizio_anno = (now_local.replace(day=1, hour=0, minute=0, second=0, microsecond=0))
    for _ in range(11):
        inizio_anno = (inizio_anno - timedelta(days=1)).replace(day=1)
    inizio_anno = inizio_anno.astimezone(timezone.utc)
    giorni_consegnati = await _serie_consegnate(pharmacy_id, inizio_30.isoformat())
    mesi_consegnati = await _serie_consegnate(pharmacy_id, inizio_anno.isoformat(), per_mese=True)
    andamento = {
        "settimanale": _punti_giornalieri(giorni_consegnati, 7, now_local),
        "mensile": _punti_giornalieri(giorni_consegnati, 30, now_local),
        "annuale": _punti_mensili(mesi_consegnati, 12, now_local),
    }

    # --- Cassa di oggi: quanto e' entrato, diviso contanti e POS ---
    # Serve al banco alla sera: si guarda un numero, non si ricostruisce.
    incasso_oggi = {"cash": 0.0, "pos": 0.0, "total": 0.0, "count": 0}
    for consegna in await db.deliveries.find(
        {
            "pharmacy_id": pharmacy_id,
            "status": {"$in": list(BILLED_STATUSES)},
            "actual_delivery": {"$gte": today_start.isoformat()},
        },
        {"_id": 0, "amount": 1, "payment_method": 1},
    ).to_list(2000):
        importo = consegna.get("amount") or 0
        metodo = consegna.get("payment_method") if consegna.get("payment_method") in ("cash", "pos") else "pos"
        incasso_oggi[metodo] = round(incasso_oggi[metodo] + importo, 2)
        incasso_oggi["total"] = round(incasso_oggi["total"] + importo, 2)
        incasso_oggi["count"] += 1

    # --- Ieri: serve al confronto in home ("+3 su ieri") ---
    # Senza il numero di ieri un totale non dice se la giornata va bene o male.
    ieri_start = today_start - timedelta(days=1)
    ieri = {
        "deliveries": await db.deliveries.count_documents({
            "pharmacy_id": pharmacy_id,
            "created_at": {"$gte": ieri_start.isoformat(), "$lt": today_start.isoformat()},
        }),
        "delivered": await db.deliveries.count_documents({
            "pharmacy_id": pharmacy_id,
            "status": {"$in": list(STATI_CONSEGNATI)},
            "actual_delivery": {"$gte": ieri_start.isoformat(), "$lt": today_start.isoformat()},
        }),
        "money": 0.0,
    }
    for consegna in await db.deliveries.find(
        {
            "pharmacy_id": pharmacy_id,
            "status": {"$in": list(BILLED_STATUSES)},
            "actual_delivery": {"$gte": ieri_start.isoformat(), "$lt": today_start.isoformat()},
        },
        {"_id": 0, "amount": 1},
    ).to_list(2000):
        ieri["money"] = round(ieri["money"] + (consegna.get("amount") or 0), 2)

    priority_breakdown = {}
    for level in ("low", "normal", "high", "urgent"):
        priority_breakdown[level] = await db.deliveries.count_documents({
            "pharmacy_id": pharmacy_id,
            "priority": level,
            "status": {"$nin": ["delivered", "cancelled", "not_delivered"]},
        })
    # --- Il mese in corso: la frase che il titolare ripete al telefono ---
    # "Questo mese: 312 consegne, 4.210 euro, 14 minuti di media." I dati
    # esistevano sparsi fra report e turni; qui si leggono in un numero solo.
    inizio_mese = now_local.replace(day=1, hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    mese = {"deliveries": 0, "revenue": 0.0, "avg_minutes": None}
    durate = []
    for consegna in await db.deliveries.find(
        {
            "pharmacy_id": pharmacy_id,
            "status": {"$in": list(BILLED_STATUSES)},
            "actual_delivery": {"$gte": inizio_mese.isoformat()},
        },
        {"_id": 0, "amount": 1, "created_at": 1, "actual_delivery": 1},
    ).to_list(5000):
        mese["deliveries"] += 1
        mese["revenue"] = round(mese["revenue"] + (consegna.get("amount") or 0), 2)
        minuti = minuti_consegna(consegna.get("created_at"), consegna.get("actual_delivery"))
        if minuti is not None:
            durate.append(minuti)
    if durate:
        mese["avg_minutes"] = int(round(sum(durate) / len(durate)))

    result = {
        "customers": {"total": total_customers},
        "drivers": {"total": total_drivers, "active": active_drivers},
        "deliveries": {"total": total_deliveries, "pending": pending_deliveries, "active": active_deliveries, "completed": completed_deliveries, "cancelled": cancelled_deliveries, "today": today_deliveries, "today_completed": today_completed},
        "weekly": weekly_data,
        "andamento": andamento,
        "priority": priority_breakdown,
        "today_money": incasso_oggi,
        "ieri": ieri,
        "month": mese,
    }
    await cache_set(cache_key, result)
    return result
