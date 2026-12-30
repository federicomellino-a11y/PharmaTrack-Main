import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import HTTPException, Request, Response

from app.core.database import db
from app.core.config import ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME

logger = logging.getLogger(__name__)


async def normalize_session_expiry(collection, session: dict) -> Optional[datetime]:
    expires_at = session.get("expires_at")

    if isinstance(expires_at, str):
        try:
            expires_at = datetime.fromisoformat(expires_at)
        except ValueError:
            await collection.delete_one({"session_token": session.get("session_token")})
            return None
        await collection.update_one(
            {"session_token": session.get("session_token")},
            {"$set": {"expires_at": expires_at}}
        )

    if not isinstance(expires_at, datetime):
        await collection.delete_one({"session_token": session.get("session_token")})
        return None

    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
        await collection.update_one(
            {"session_token": session.get("session_token")},
            {"$set": {"expires_at": expires_at}}
        )

    if expires_at < datetime.now(timezone.utc):
        await collection.delete_one({"session_token": session.get("session_token")})
        return None

    return expires_at


def normalizza_email(email) -> str:
    """Le email si salvano e si cercano in minuscolo: Mario@ e mario@ sono la stessa casella."""
    return str(email or "").strip().lower()


async def trova_per_email(collection, email) -> Optional[dict]:
    """Prima l'email in minuscolo; poi, per gli account salvati con le maiuscole
    prima dell'11/11/2026, la stessa email senza badare alle maiuscole."""
    pulita = normalizza_email(email)
    if not pulita:
        return None
    documento = await collection.find_one({"email": pulita}, {"_id": 0})
    if documento:
        return documento
    return await collection.find_one(
        {"email": {"$regex": f"^{re.escape(pulita)}$", "$options": "i"}}, {"_id": 0}
    )


def clear_cookie_variants(response: Response, key: str):
    cookie_variants = [
        {"path": "/", "secure": True, "samesite": "none", "httponly": True},
        {"path": "/", "secure": False, "samesite": "lax", "httponly": True},
        {"path": "/", "secure": False, "samesite": "none", "httponly": True},
        {"path": "/", "secure": True, "samesite": "lax", "httponly": True},
        {"path": "/", "httponly": True},
    ]

    seen = set()
    for variant in cookie_variants:
        signature = tuple(sorted(variant.items()))
        if signature in seen:
            continue
        seen.add(signature)
        response.delete_cookie(key, **variant)


async def _elimina_foto_farmacia(user_id: str):
    """Foto delle consegne: file su Cloudinary o GridFS, poi i loro metadati."""
    from motor.motor_asyncio import AsyncIOMotorGridFSBucket
    from app.core.cloudinary_client import LOCAL_STORAGE_BUCKET, PhotoManager

    async for foto in db.delivery_photos.find({"pharmacy_id": user_id}, {"_id": 0, "cloudinary_public_id": 1}):
        if foto.get("cloudinary_public_id"):
            try:
                await PhotoManager.delete_delivery_photo(public_id=foto["cloudinary_public_id"], pharmacy_id=user_id)
            except Exception as exc:  # noqa: BLE001 — un file remoto non deve bloccare l'eliminazione
                logger.warning("Foto non rimossa per %s: %s", user_id, exc)
    # File GridFS rimasti senza metadato (caricamenti interrotti, righe gia' cancellate).
    bucket = AsyncIOMotorGridFSBucket(db, bucket_name=LOCAL_STORAGE_BUCKET)
    async for file in db[f"{LOCAL_STORAGE_BUCKET}.files"].find({"metadata.pharmacy_id": user_id}, {"_id": 1}):
        try:
            await bucket.delete(file["_id"])
        except Exception as exc:  # noqa: BLE001
            logger.warning("File GridFS non rimosso per %s: %s", user_id, exc)
    await db.delivery_photos.delete_many({"pharmacy_id": user_id})
    await db.photo_files.delete_many({"pharmacy_id": user_id})


# Quanto restano a disposizione del super amministratore i registri che servono
# a ricostruire un caso, dopo che la farmacia ha chiuso l'account (Federico,
# 4/12: "meglio che restano per un po' a disposizione del superadmin"). Passato
# questo tempo se ne vanno da soli con gli indici di scadenza.
GIORNI_CONSERVAZIONE_ASSISTENZA = 90


async def delete_pharmacy_account_data(user_id: str, email: str | None = None,
                                       nome: str | None = None) -> dict:
    """Chiude la farmacia: via i dati operativi, restano i registri per l'assistenza.

    Va via subito tutto quello che serve al lavoro quotidiano: clienti, consegne,
    fattorini, foto, messaggi, turni, sessioni, notifiche.

    Restano, per 90 giorni e visibili solo al super amministratore, le tre cose
    che servono a rispondere a "cosa e' successo": il registro azioni, i percorsi
    dei fattorini e le copie delle consegne eliminate. Prima di cancellare si
    scrive in account_cancellati cosa e' stato conservato e fino a quando, cosi'
    l'assistenza sa che quella farmacia esisteva e dove guardare.
    """
    adesso = datetime.now(timezone.utc)
    fino_a = adesso + timedelta(days=GIORNI_CONSERVAZIONE_ASSISTENZA)
    driver_ids = await db.drivers.distinct("driver_id", {"pharmacy_id": user_id})
    filtro_posizioni = {"$or": [{"pharmacy_id": user_id}, {"driver_id": {"$in": driver_ids}}]}

    # Quanto c'e' da conservare, contato prima di toccare qualsiasi cosa.
    conservati = {
        "posizioni": await db.driver_positions.count_documents(filtro_posizioni),
        "consegne_eliminate": await db.deleted_deliveries.count_documents({"pharmacy_id": user_id}),
        "azioni": await db.audit_log.count_documents({"pharmacy_id": user_id}),
    }
    for collezione, filtro in ((db.driver_positions, filtro_posizioni),
                               (db.deleted_deliveries, {"pharmacy_id": user_id}),
                               (db.audit_log, {"pharmacy_id": user_id})):
        await collezione.update_many(filtro, {"$set": {
            "account_cancellato": True,
            "conservato_il": adesso,
            "conservato_fino_a": fino_a,
        }})

    await db.account_cancellati.insert_one({
        "pharmacy_id": user_id,
        "email": email,
        "nome": nome,
        "cancellato_il": adesso,
        "cancellato_il_iso": adesso.isoformat(),
        "conservato_fino_a": fino_a,
        # Il registro della cancellazione vive piu' a lungo dei dati che descrive.
        "registro_fino_a": adesso + timedelta(days=730),
        "conservati": conservati,
    })

    await _elimina_foto_farmacia(user_id)
    await db.notifications.delete_many({"$or": [{"user_id": user_id}, {"user_id": {"$in": driver_ids}}]})
    await db.messages.delete_many({"pharmacy_id": user_id})
    await db.chat_threads.delete_many({"pharmacy_id": user_id})
    await db.driver_shifts.delete_many({"pharmacy_id": user_id})
    await db.password_reset_tokens.delete_many({"user_id": user_id})
    await db.email_verifications.delete_many({"user_id": user_id})
    await db.driver_sessions.delete_many({"driver_id": {"$in": driver_ids}})
    await db.push_subscriptions.delete_many({"$or": [{"user_id": user_id, "user_type": "pharmacy"}, {"user_id": {"$in": driver_ids}, "user_type": "driver"}]})
    await db.drivers.delete_many({"pharmacy_id": user_id})
    await db.deliveries.delete_many({"pharmacy_id": user_id})
    await db.customers.delete_many({"pharmacy_id": user_id})
    await db.notes.delete_many({"pharmacy_id": user_id})
    await db.doctors_list.delete_many({"pharmacy_id": user_id})
    await db.useful_numbers.delete_many({"pharmacy_id": user_id})
    await db.user_sessions.delete_many({"user_id": user_id})
    await db.users.delete_one({"user_id": user_id})
    from app.core.websocket import richiudi_canali_revocati
    await richiudi_canali_revocati("pharmacy", user_id)
    return conservati


async def get_current_user(request: Request) -> dict:
    session_token = request.cookies.get("session_token")
    if not session_token:
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            session_token = auth_header.split(" ")[1]
    if not session_token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    session = await db.user_sessions.find_one({"session_token": session_token}, {"_id": 0})
    if not session:
        raise HTTPException(status_code=401, detail="Invalid session")
    expires_at = await normalize_session_expiry(db.user_sessions, session)
    if not expires_at:
        raise HTTPException(status_code=401, detail="Session expired")
    user = await db.users.find_one({"user_id": session["user_id"]}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    if user.get("is_active", True) is False:
        await db.user_sessions.delete_many({"user_id": user["user_id"]})
        raise HTTPException(status_code=403, detail="Account disattivato")
    return user


async def get_current_driver(request: Request) -> dict:
    session_token = request.cookies.get("driver_session_token")
    if not session_token:
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            session_token = auth_header.split(" ")[1]
    if not session_token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    session = await db.driver_sessions.find_one({"session_token": session_token}, {"_id": 0})
    if not session:
        raise HTTPException(status_code=401, detail="Invalid session")
    expires_at = await normalize_session_expiry(db.driver_sessions, session)
    if not expires_at:
        raise HTTPException(status_code=401, detail="Session expired")
    driver = await db.drivers.find_one({"driver_id": session["driver_id"]}, {"_id": 0})
    if not driver:
        raise HTTPException(status_code=401, detail="Driver not found")
    if not driver.get("is_active", True):
        await db.driver_sessions.delete_many({"driver_id": driver["driver_id"]})
        raise HTTPException(status_code=403, detail="Account fattorino disattivato")

    pharmacy = await db.users.find_one({"user_id": driver.get("pharmacy_id")}, {"_id": 0, "user_id": 1, "is_active": 1})
    if not pharmacy or pharmacy.get("is_active", True) is False:
        await db.driver_sessions.delete_many({"driver_id": driver["driver_id"]})
        raise HTTPException(status_code=403, detail="Farmacia associata disattivata")
    return driver

async def get_current_admin(request: Request) -> dict:
    if not ADMIN_EMAIL or not ADMIN_PASSWORD:
        raise HTTPException(status_code=503, detail="Super amministratore non configurato")

    session_token = request.cookies.get("admin_session_token")
    if not session_token:
        raise HTTPException(status_code=401, detail="Not authenticated")

    session = await db.admin_sessions.find_one({"session_token": session_token}, {"_id": 0})
    if not session:
        raise HTTPException(status_code=401, detail="Invalid session")

    expires_at = await normalize_session_expiry(db.admin_sessions, session)
    if not expires_at or session.get("email") != ADMIN_EMAIL:
        raise HTTPException(status_code=401, detail="Session expired")

    return {"email": ADMIN_EMAIL, "name": ADMIN_NAME}
