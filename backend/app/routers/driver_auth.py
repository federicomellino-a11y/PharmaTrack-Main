import uuid
import logging
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, HTTPException, Depends, Request, Response

from app.core.database import db
from app.core.passwords import needs_rehash, verify_password, hash_password
from app.core.websocket import manager, richiudi_canali_revocati
from app.core.config import LOGIN_RATE_LIMIT
from app.core.security import (
    get_current_driver, clear_cookie_variants, trova_per_email,
)
# (nessun uso di app.models.schemas)

from app.core.limiter import limiter

logger = logging.getLogger(__name__)
router = APIRouter()


async def apri_sessione_fattorino(driver_id: str) -> str:
    """Apre la sessione del fattorino e restituisce il token.

    Una sola copia: la usano il login del fattorino e l'accesso demo
    (app/routers/demo.py), che altrimenti duplicherebbe nome del cookie e durata.
    """
    session_token = f"drv_sess_{uuid.uuid4().hex}"
    await db.driver_sessions.delete_many({"driver_id": driver_id})
    await richiudi_canali_revocati("driver", driver_id)
    await db.driver_sessions.insert_one({
        "driver_id": driver_id,
        "session_token": session_token,
        "expires_at": datetime.now(timezone.utc) + timedelta(days=7),
        "created_at": datetime.now(timezone.utc).isoformat()
    })
    return session_token


@router.post("/driver/login")
@limiter.limit(LOGIN_RATE_LIMIT)
async def driver_login(request: Request, response: Response):
    body = await request.json()
    email = body.get("email")
    password = body.get("password")
    if not email or not password:
        raise HTTPException(status_code=400, detail="Email e password richiesti")
    # Recupera solo i campi necessari, password_hash incluso per il check
    driver = await trova_per_email(db.drivers, email)
    if not driver:
        raise HTTPException(status_code=401, detail="Credenziali non valide")
    if not verify_password(password, driver.get("password_hash", "")):
        raise HTTPException(status_code=401, detail="Credenziali non valide")
    if needs_rehash(driver.get("password_hash", "")):
        try:
            await db.drivers.update_one(
                {"driver_id": driver["driver_id"]},
                {"$set": {"password_hash": hash_password(password)}},
            )
        except Exception:
            logger.exception("ri-hash della password fattorino fallito per %s", driver.get("driver_id"))
    if not driver.get("is_active", True):
        raise HTTPException(status_code=403, detail="Account disattivato")

    pharmacy = await db.users.find_one({"user_id": driver.get("pharmacy_id")}, {"_id": 0, "user_id": 1, "is_active": 1})
    if not pharmacy or pharmacy.get("is_active", True) is False:
        raise HTTPException(status_code=403, detail="Farmacia associata disattivata")
    
    session_token = await apri_sessione_fattorino(driver["driver_id"])
    response.set_cookie(key="driver_session_token", value=session_token, httponly=True,
                        secure=True, samesite="none", path="/", max_age=7*24*60*60)
    return {k: v for k, v in driver.items() if k not in ["_id", "password_hash"]}

@router.get("/driver/me")
async def get_driver_me(driver: dict = Depends(get_current_driver)):
    return {k: v for k, v in driver.items() if k != "password_hash"}

@router.post("/driver/logout")
async def driver_logout(request: Request, response: Response):
    session_token = request.cookies.get("driver_session_token")
    if session_token:
        sessione = await db.driver_sessions.find_one({"session_token": session_token}, {"_id": 0, "driver_id": 1})
        await db.driver_sessions.delete_many({"session_token": session_token})
        if sessione:
            await richiudi_canali_revocati("driver", sessione["driver_id"])
    clear_cookie_variants(response, "driver_session_token")
    return {"message": "Logged out"}

@router.put("/driver/location")
async def update_driver_location(request: Request, driver: dict = Depends(get_current_driver)):
    body = await request.json()
    lat = body.get("lat")
    lng = body.get("lng")
    if lat is None or lng is None:
        raise HTTPException(status_code=400, detail="Lat and lng required")
    adesso = datetime.now(timezone.utc)
    await db.drivers.update_one(
        {"driver_id": driver["driver_id"]},
        {"$set": {"current_lat": lat, "current_lng": lng, "last_location_update": adesso.isoformat()}}
    )
    # Storia del giro, non solo l'ultimo punto: se un pacco risulta consegnato e
    # il cliente dice il contrario, l'assistenza deve poter rileggere il percorso.
    # Scadenza automatica a 90 giorni (indice TTL creato all'avvio).
    await db.driver_positions.insert_one({
        "driver_id": driver["driver_id"],
        "pharmacy_id": driver.get("pharmacy_id"),
        "lat": lat,
        "lng": lng,
        "rilevato_il": adesso,
        "rilevato_il_iso": adesso.isoformat(),
    })
    await manager.send_personal_message(
        {"type": "driver_location", "driver_id": driver["driver_id"], "lat": lat, "lng": lng},
        driver["pharmacy_id"], "pharmacy"
    )
    return {"status": "ok"}
