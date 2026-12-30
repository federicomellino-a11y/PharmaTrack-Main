"""Assistenza del super amministratore: errori, percorsi dei fattorini, presa in carico.

Separato da admin.py per una ragione pratica: quel file e' gia' lungo e questo
e' il posto dove crescera' il lavoro di assistenza (errori, percorsi, note).
Tutte le rotte qui sotto richiedono la sessione del super amministratore.
"""
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.core.database import db
from app.core.security import get_current_admin

logger = logging.getLogger(__name__)
router = APIRouter()


# ============ ASSISTENZA: ERRORI, PERCORSI, RICERCA AZIONI ============
# Il super admin deve poter rileggere cosa e' successo e chiuderlo. Le azioni
# sono in /admin/activity (registro centrale), qui ci sono gli errori del
# browser e i percorsi dei fattorini.

STATI_ERRORE = ("aperto", "in_lavorazione", "risolto", "ignorato")


def _distanza_km(punti: list) -> float:
    """Lunghezza approssimata del giro: somma delle distanze fra punti vicini."""
    from math import asin, cos, radians, sin, sqrt

    def fra(a, b):
        lat1, lon1, lat2, lon2 = map(radians, (a["lat"], a["lng"], b["lat"], b["lng"]))
        return 2 * 6371 * asin(sqrt(sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2))

    totale = 0.0
    for precedente, attuale in zip(punti, punti[1:]):
        totale += fra(precedente, attuale)
    return round(totale, 2)


@router.get("/admin/drivers")
async def admin_drivers(admin: dict = Depends(get_current_admin)):
    """Elenco dei fattorini di tutte le farmacie: serve a scegliere di chi
    rileggere il percorso."""
    fattorini = await db.drivers.find(
        {}, {"_id": 0, "driver_id": 1, "name": 1, "phone": 1, "pharmacy_id": 1,
             "is_active": 1, "last_location_update": 1}
    ).sort("name", 1).to_list(500)
    farmacie = {
        u["user_id"]: (u.get("pharmacy_name") or u.get("name"))
        for u in await db.users.find({}, {"_id": 0, "user_id": 1, "pharmacy_name": 1, "name": 1}).to_list(500)
    }
    for fattorino in fattorini:
        fattorino["pharmacy_name"] = farmacie.get(fattorino.get("pharmacy_id"))
    return {"items": fattorini, "total": len(fattorini)}


@router.get("/admin/drivers/{driver_id}/route")
async def admin_driver_route(
    driver_id: str,
    giorno: str | None = None,
    limite: int = 2000,
    admin: dict = Depends(get_current_admin),
):
    """Percorso di un fattorino in un giorno (oggi se non indicato).

    La storia dei punti e' conservata 90 giorni: oltre, l'indice di scadenza
    la cancella. Senza giorno si guarda oggi, che e' il caso dell'assistenza
    ("il pacco di stamattina").
    """
    fattorino = await db.drivers.find_one({"driver_id": driver_id}, {"_id": 0})
    if not fattorino:
        raise HTTPException(status_code=404, detail="Fattorino non trovato")

    if giorno:
        try:
            inizio = datetime.fromisoformat(giorno).replace(tzinfo=timezone.utc)
        except ValueError:
            raise HTTPException(status_code=400, detail="Data non valida, usa AAAA-MM-GG")
    else:
        inizio = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    fine = inizio + timedelta(days=1)

    punti = await db.driver_positions.find(
        {"driver_id": driver_id, "rilevato_il": {"$gte": inizio, "$lt": fine}},
        {"_id": 0, "lat": 1, "lng": 1, "rilevato_il_iso": 1},
    ).sort("rilevato_il", 1).to_list(max(1, min(limite, 5000)))

    return {
        "driver": {
            "driver_id": fattorino.get("driver_id"),
            "name": fattorino.get("name"),
            "phone": fattorino.get("phone"),
            "pharmacy_id": fattorino.get("pharmacy_id"),
        },
        "giorno": inizio.date().isoformat(),
        "punti": punti,
        "totale_punti": len(punti),
        "distanza_km": _distanza_km(punti),
        "primo": punti[0]["rilevato_il_iso"] if punti else None,
        "ultimo": punti[-1]["rilevato_il_iso"] if punti else None,
    }


@router.get("/admin/errors")
async def admin_errors(
    stato: str | None = None,
    livello: str | None = None,
    q: str | None = None,
    from_date: str | None = None,
    to_date: str | None = None,
    page: int = 1,
    limit: int = 25,
    admin: dict = Depends(get_current_admin),
):
    """Errori arrivati dal browser: si guardano, si lavorano, si chiudono."""
    page = max(1, page)
    limit = max(1, min(200, limit))
    filtro: dict = {}
    if stato in STATI_ERRORE:
        # Gli errori vecchi non hanno il campo: valgono come aperti.
        filtro["stato"] = stato if stato != "aperto" else {"$in": ["aperto", None]}
    if livello:
        filtro["level"] = livello
    if q:
        filtro["message"] = {"$regex": re.escape(q), "$options": "i"}
    intervallo = {}
    if from_date:
        intervallo["$gte"] = from_date
    if to_date:
        intervallo["$lte"] = to_date
    if intervallo:
        filtro["created_at"] = intervallo

    totale = await db.client_errors.count_documents(filtro)
    elementi = await db.client_errors.find(filtro, {"_id": 0}).sort("created_at", -1) \
        .skip((page - 1) * limit).limit(limit).to_list(limit)

    per_stato = {}
    for nome in STATI_ERRORE:
        condizione = nome if nome != "aperto" else {"$in": ["aperto", None]}
        per_stato[nome] = await db.client_errors.count_documents({"stato": condizione})

    return {
        "items": elementi,
        "page": page,
        "limit": limit,
        "total": totale,
        "pages": max(1, (totale + limit - 1) // limit),
        "conteggi": per_stato,
    }


class ErroreAggiornamento(BaseModel):
    stato: Literal["aperto", "in_lavorazione", "risolto", "ignorato"]
    nota: Optional[str] = Field(default=None, max_length=1000)


@router.put("/admin/errors/{error_id}")
async def admin_error_update(
    error_id: str,
    body: ErroreAggiornamento,
    admin: dict = Depends(get_current_admin),
):
    """Chiude o riapre un errore, con la nota di chi ci ha messo mano."""
    errore = await db.client_errors.find_one({"error_id": error_id}, {"_id": 0})
    if not errore:
        raise HTTPException(status_code=404, detail="Errore non trovato")
    await db.client_errors.update_one(
        {"error_id": error_id},
        {"$set": {
            "stato": body.stato,
            "nota_assistenza": (body.nota or "").strip() or None,
            "aggiornato_il": datetime.now(timezone.utc).isoformat(),
            "aggiornato_da": "super_admin",
        }},
    )
    return {"error_id": error_id, "stato": body.stato}


# ============ CONSEGNE ELIMINATE: recupero ============
# Quando una farmacia chiama l'assistenza perche' "e' sparita una consegna",
# il registro dice chi l'ha cancellata e quando; la copia salvata prima della
# cancellazione permette di rimetterla a posto.

@router.get("/admin/deleted-deliveries")
async def admin_deleted_deliveries(
    q: str | None = None,
    pharmacy_id: str | None = None,
    solo_da_recuperare: bool = True,
    page: int = 1,
    limit: int = 25,
    admin: dict = Depends(get_current_admin),
):
    """Elenco delle consegne eliminate, con chi le ha eliminate."""
    page = max(1, page)
    limit = max(1, min(100, limit))
    filtro: dict = {}
    if solo_da_recuperare:
        filtro["restored_at"] = None
    if pharmacy_id:
        filtro["pharmacy_id"] = pharmacy_id
    if q and q.strip():
        testo = q.strip()
        filtro["$or"] = [
            {"delivery_id": {"$regex": re.escape(testo), "$options": "i"}},
            {"delivery.customer_name": {"$regex": re.escape(testo), "$options": "i"}},
            {"deleted_by_email": {"$regex": re.escape(testo), "$options": "i"}},
        ]

    totale = await db.deleted_deliveries.count_documents(filtro)
    righe = await db.deleted_deliveries.find(filtro, {"_id": 0}).sort("deleted_at", -1) \
        .skip((page - 1) * limit).limit(limit).to_list(limit)

    farmacie = {
        u["user_id"]: (u.get("pharmacy_name") or u.get("name"))
        for u in await db.users.find({}, {"_id": 0, "user_id": 1, "pharmacy_name": 1, "name": 1}).to_list(500)
    }
    elementi = []
    for riga in righe:
        consegna = riga.get("delivery") or {}
        elementi.append({
            "delivery_id": riga.get("delivery_id"),
            "customer_name": consegna.get("customer_name"),
            "customer_address": consegna.get("customer_address"),
            "amount": consegna.get("amount"),
            "status": consegna.get("status"),
            "driver_id": consegna.get("driver_id"),
            "scheduled_date": consegna.get("scheduled_date"),
            "pharmacy_id": riga.get("pharmacy_id"),
            "pharmacy_name": farmacie.get(riga.get("pharmacy_id")),
            "deleted_at": riga.get("deleted_at"),
            "deleted_by_email": riga.get("deleted_by_email"),
            "deleted_by_name": riga.get("deleted_by_name"),
            "restored_at": riga.get("restored_at"),
        })

    return {
        "items": elementi,
        "page": page,
        "limit": limit,
        "total": totale,
        "pages": max(1, (totale + limit - 1) // limit),
    }


@router.post("/admin/deleted-deliveries/{delivery_id}/restore")
async def admin_restore_delivery(delivery_id: str, admin: dict = Depends(get_current_admin)):
    """Rimette in elenco una consegna cancellata, com'era."""
    copia = await db.deleted_deliveries.find_one(
        {"delivery_id": delivery_id, "restored_at": None}, {"_id": 0}, sort=[("deleted_at", -1)],
    )
    if not copia:
        raise HTTPException(status_code=404, detail="Nessuna consegna eliminata con questo identificativo")
    documento = copia.get("delivery") or {}
    if not documento:
        raise HTTPException(status_code=422, detail="La copia salvata è incompleta")

    esistente = await db.deliveries.find_one({"delivery_id": delivery_id}, {"_id": 0, "delivery_id": 1})
    if esistente:
        raise HTTPException(status_code=409, detail="Una consegna con questo identificativo esiste già")

    documento.pop("_id", None)
    await db.deliveries.insert_one(dict(documento))
    adesso = datetime.now(timezone.utc).isoformat()
    await db.deleted_deliveries.update_one(
        {"delivery_id": delivery_id, "restored_at": None},
        {"$set": {"restored_at": adesso, "restored_by": "super_admin"}},
    )
    logger.info("consegna %s ripristinata dall'assistenza", delivery_id)
    return {"delivery_id": delivery_id, "restored": True, "restored_at": adesso}


# ============ ASSISTENZA: ACCOUNT CHIUSI ============
# Quando una farmacia chiude l'account i dati operativi se ne vanno subito, ma
# i registri che servono a ricostruire un caso restano 90 giorni a disposizione
# del super amministratore (Federico, 4/12). Qui si vede cosa e' rimasto di
# ciascuna farmacia chiusa: le consegne eliminate e i percorsi dei fattorini.

@router.get("/admin/account-cancellati")
async def admin_account_cancellati(admin: dict = Depends(get_current_admin)):
    """Le farmacie che hanno chiuso l'account, con cosa e' rimasto da leggere."""
    righe = await db.account_cancellati.find({}, {"_id": 0}).sort("cancellato_il", -1).to_list(200)
    adesso = datetime.now(timezone.utc)
    elementi = []
    for riga in righe:
        fino_a = riga.get("conservato_fino_a")
        if isinstance(fino_a, str):
            try:
                fino_a = datetime.fromisoformat(fino_a)
            except ValueError:
                fino_a = None
        giorni = max(0, (fino_a - adesso).days) if fino_a else 0
        elementi.append({
            "pharmacy_id": riga.get("pharmacy_id"),
            "email": riga.get("email"),
            "nome": riga.get("nome"),
            "cancellato_il": riga.get("cancellato_il_iso") or str(riga.get("cancellato_il") or ""),
            "conservati": riga.get("conservati") or {},
            "giorni_rimasti": giorni,
        })
    return {"items": elementi, "total": len(elementi)}


@router.get("/admin/account-cancellati/{pharmacy_id}")
async def admin_account_cancellato(pharmacy_id: str, admin: dict = Depends(get_current_admin)):
    """Cosa resta di una farmacia chiusa: consegne eliminate e percorsi."""
    registro = await db.account_cancellati.find_one({"pharmacy_id": pharmacy_id}, {"_id": 0})
    if not registro:
        raise HTTPException(status_code=404, detail="Nessun account chiuso con questo identificativo")

    consegne = await db.deleted_deliveries.find(
        {"pharmacy_id": pharmacy_id},
        {"_id": 0, "delivery_id": 1, "deleted_at": 1, "deleted_by_email": 1,
         "restored_at": 1, "conservato_fino_a": 1,
         "delivery.customer_name": 1, "delivery.amount": 1, "delivery.status": 1,
         "delivery.address": 1},
    ).sort("deleted_at", -1).to_list(200)

    # I percorsi si raggruppano per fattorino: i fattorini non esistono piu',
    # quindi si mostra l'identificativo e il periodo, non il nome.
    punti = await db.driver_positions.find(
        {"$or": [{"pharmacy_id": pharmacy_id}]},
        {"_id": 0, "driver_id": 1, "lat": 1, "lng": 1, "rilevato_il_iso": 1, "conservato_fino_a": 1},
    ).sort("rilevato_il_iso", 1).to_list(5000)
    per_fattorino: dict = {}
    for punto in punti:
        per_fattorino.setdefault(punto.get("driver_id") or "sconosciuto", []).append(punto)
    percorsi = []
    for driver_id, elenco in per_fattorino.items():
        giorni = {}
        for punto in elenco:
            giorno = (punto.get("rilevato_il_iso") or "")[:10]
            giorni.setdefault(giorno, []).append(punto)
        for giorno, punti_giorno in giorni.items():
            percorsi.append({
                "driver_id": driver_id,
                "giorno": giorno,
                "punti": len(punti_giorno),
                "km": _distanza_km(punti_giorno),
                "primo": punti_giorno[0].get("rilevato_il_iso"),
                "ultimo": punti_giorno[-1].get("rilevato_il_iso"),
            })
    percorsi.sort(key=lambda p: (p["giorno"], p["driver_id"]), reverse=True)

    return {
        "registro": registro,
        "consegne_eliminate": [{**c, "delivery": c.get("delivery") or {}} for c in consegne],
        "percorsi": percorsi[:200],
    }
