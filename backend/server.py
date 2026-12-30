import asyncio
import os
import logging
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

from fastapi import FastAPI, APIRouter, WebSocket, WebSocketDisconnect
from starlette.middleware.cors import CORSMiddleware
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from app.core.database import db, client
from app.core.legacy_deliveries import allinea_testi_consegne
from app.core.websocket import identita_websocket, manager, sorveglia_canali
from app.core.security import normalize_session_expiry
from app.core.notifications import verifica_mittente
from app.core.config import ADMIN_EMAIL, ADMIN_PASSWORD, IS_PRODUCTION
from app.core.logging_config import setup_logging
from app.core.errors import register_exception_handlers
from app.core.limiter import limiter
from app.core.errors import rate_limit_handler
from app.core.sentry import init_sentry

from app.routers import (
    health, pharmacy_auth, admin, driver_auth, customers, drivers,
    deliveries, driver_deliveries, messages, notifications, statistics,
    archive, doctors, useful_numbers, notes, reports, integrations, shifts,
    analytics, photos, client_errors, csp_reports, admin_db, plan, ricorrenze,
    admin_assistenza,
)
from app.core.security_middleware import SecurityHeadersMiddleware

setup_logging()
init_sentry()
logger = logging.getLogger(__name__)

@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Avvio e spegnimento dell'applicazione.

    Sostituisce i due @app.on_event, deprecati da FastAPI 0.93 e ancora
    supportati solo per compatibilita': ogni avvio stampava una
    DeprecationWarning. Il corpo resta identico, indici e pulizie all'avvio e
    chiusura del client Mongo allo spegnimento.
    """
    await setup_indexes()
    # All'avvio si controlla che il mittente email sia tra quelli validati: e' il
    # guasto silenzioso per eccellenza (Brevo accetta l'invio e poi lo scarta).
    asyncio.create_task(verifica_mittente(forza=True))
    sorveglianza = asyncio.create_task(sorveglia_canali())
    try:
        yield
    finally:
        sorveglianza.cancel()
        client.close()


app = FastAPI(
    title="PharmaTrack API",
    version="1.0.0",
    # In produzione la documentazione non e' esposta: l'elenco delle 102 rotte
    # con schemi e parametri e' informazione utile a chi cerca un appiglio.
    docs_url=None if IS_PRODUCTION else "/api/docs",
    redoc_url=None if IS_PRODUCTION else "/api/redoc",
    openapi_url=None if IS_PRODUCTION else "/api/openapi.json",
    description=(
        "API per la gestione delle consegne a domicilio della farmacia: "
        "consegne, fattorini, clienti, turni & cassa, chat real-time, "
        "notifiche push e integrazione con il gestionale Winfarm."
    ),
    contact={"name": "PharmaTrack", "email": "support@pharmatrack.app"},
    openapi_tags=[
        {"name": "health", "description": "Stato del servizio e configurazione push."},
        {"name": "auth", "description": "Autenticazione farmacia (login, registrazione, password)."},
        {"name": "admin", "description": "Console super amministratore."},
        {"name": "driver-auth", "description": "Autenticazione fattorino e posizione."},
        {"name": "customers", "description": "Anagrafica clienti."},
        {"name": "drivers", "description": "Gestione fattorini e statistiche."},
        {"name": "deliveries", "description": "Consegne lato farmacia (CRUD)."},
        {"name": "driver-deliveries", "description": "Consegne lato fattorino e conferma incassi."},
        {"name": "messages", "description": "Chat farmacia ↔ fattorino."},
        {"name": "notifications", "description": "Notifiche in-app e push."},
        {"name": "statistics", "description": "KPI dashboard."},
        {"name": "archive", "description": "Storico consegne."},
        {"name": "doctors", "description": "Rubrica medici."},
        {"name": "useful-numbers", "description": "Numeri utili."},
        {"name": "notes", "description": "Block notes."},
        {"name": "reports", "description": "Report periodici."},
        {"name": "integrations", "description": "Bridge Winfarm e integrazioni esterne."},
        {"name": "shifts", "description": "Turni fattorino e riconciliazione cassa."},
        {"name": "analytics", "description": "KPI aggregati e trend (cache opzionale Redis)."},
    ],
    lifespan=lifespan,
)

# Rate limiting (anti brute-force su login)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, rate_limit_handler)
app.add_middleware(SlowAPIMiddleware)
# Security headers from PR blocco-1: wired so they actually apply (were dead code)
app.add_middleware(SecurityHeadersMiddleware)
# Difesa CSRF: l'origine delle richieste che scrivono deve essere una delle nostre.
from app.core.security_middleware import OriginCheckMiddleware, origini_per_ambiente  # noqa: E402
_ORIGINI_CONSENTITE = origini_per_ambiente(os.environ.get("CORS_ORIGINS"), IS_PRODUCTION)
app.add_middleware(OriginCheckMiddleware, consentite=_ORIGINI_CONSENTITE)
# Registro delle azioni: chi ha fatto cosa. Un punto solo perche' nessuna rotta
# resti fuori. Non registra i valori inviati, solo nomi e identita'.
from app.core.audit import RegistroAzioniMiddleware  # noqa: E402
app.add_middleware(RegistroAzioniMiddleware)

# Gestione errori standardizzata
register_exception_handlers(app)

# ============ ROUTERS ============
_ROUTER_TAGS = {
    "health": "health", "pharmacy_auth": "auth", "admin": "admin",
    "driver_auth": "driver-auth", "customers": "customers", "drivers": "drivers",
    "deliveries": "deliveries", "driver_deliveries": "driver-deliveries",
    "messages": "messages", "notifications": "notifications", "statistics": "statistics",
    "archive": "archive", "doctors": "doctors", "useful_numbers": "useful-numbers",
    "notes": "notes", "reports": "reports", "integrations": "integrations", "shifts": "shifts",
    "analytics": "analytics", "csp_reports": "csp", "admin_db": "admin-db", "plan": "plan",
    "ricorrenze": "ricorrenze", "admin_assistenza": "admin-assistenza",
}
api_router = APIRouter(prefix="/api")
from app.routers import geocode as geocode_router  # noqa: E402
for module in [
    health, pharmacy_auth, admin, driver_auth, customers, drivers,
    deliveries, driver_deliveries, messages, notifications, statistics,
    archive, doctors, useful_numbers, notes, reports, integrations, shifts,
    analytics, photos, client_errors, csp_reports, admin_db, geocode_router, plan,
    ricorrenze, admin_assistenza,
]:
    tag = _ROUTER_TAGS.get(module.__name__.split(".")[-1])
    api_router.include_router(module.router, tags=[tag] if tag else None)


# ============ WEBSOCKETS ============
# Senza sessione valida, o con l'id di un altro, il canale si chiude prima di
# aprirsi (1008 = violazione di policy; il browser vede un 403).
@app.websocket("/ws/pharmacy/{user_id}")
async def websocket_pharmacy(websocket: WebSocket, user_id: str):
    if not await identita_websocket(websocket, "pharmacy", user_id, _ORIGINI_CONSENTITE):
        await websocket.close(code=1008)
        return
    await manager.connect(websocket, user_id, "pharmacy")
    try:
        while True:
            data = await websocket.receive_json()
            if data.get("type") == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(websocket, user_id, "pharmacy")


@app.websocket("/ws/driver/{driver_id}")
async def websocket_driver(websocket: WebSocket, driver_id: str):
    driver = await identita_websocket(websocket, "driver", driver_id, _ORIGINI_CONSENTITE)
    if not driver:
        await websocket.close(code=1008)
        return
    await manager.connect(websocket, driver_id, "driver")
    try:
        while True:
            data = await websocket.receive_json()
            if data.get("type") == "ping":
                await websocket.send_json({"type": "pong"})
            elif data.get("type") == "location":
                await manager.send_personal_message(
                    {"type": "driver_location", "driver_id": driver_id, "lat": data.get("lat"), "lng": data.get("lng")},
                    driver["pharmacy_id"], "pharmacy"
                )
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(websocket, driver_id, "driver")


# ============ CORS ============
# allow_credentials=True è incompatibile con allow_origins=["*"]: senza elenco
# (solo sviluppo locale, in produzione l'avvio si ferma prima) niente cookie.
if _ORIGINI_CONSENTITE is None:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )
else:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_ORIGINI_CONSENTITE,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

app.include_router(api_router)


# ============ DB INDEXES / LIFECYCLE ============
async def safe_create_index(collection, keys, **kwargs):
    """Create an index, dropping any conflicting same-name index first."""
    import pymongo.errors as _pe
    name = kwargs.get("name")
    try:
        await collection.create_index(keys, **kwargs)
    except (_pe.OperationFailure, _pe.DuplicateKeyError) as exc:
        if name and "IndexKeySpecsConflict" in str(exc):
            try:
                await collection.drop_index(name)
                logger.info("Dropped conflicting index '%s' on %s — recreating.", name, collection.name)
                await collection.create_index(keys, **kwargs)
            except Exception as drop_exc:
                logger.warning("Could not recreate index '%s': %s", name, drop_exc)
        else:
            logger.warning("Index creation skipped (%s.%s): %s", collection.name, name or "?", exc)


async def setup_indexes():
    import pymongo

    logger.info("Setting up MongoDB indexes...")

    for collection in [db.user_sessions, db.driver_sessions, db.admin_sessions]:
        now = datetime.now(timezone.utc)
        async for session in collection.find({}, {"_id": 1, "session_token": 1, "expires_at": 1}):
            expires_at = await normalize_session_expiry(collection, session)
            if expires_at:
                await collection.update_one({"_id": session["_id"]}, {"$set": {"expires_at": expires_at}})

        await collection.delete_many({"expires_at": {"$lt": now}})
        await safe_create_index(collection, [("expires_at", pymongo.ASCENDING)], expireAfterSeconds=0, name=f"{collection.name}_expires_ttl", background=True)

    # ── Collezioni alimentate da endpoint pubblici: non devono crescere per sempre ──
    # I report CSP hanno un campo data vero, quindi si possono far scadere da soli.
    await safe_create_index(db.csp_reports, [("ultima_volta", pymongo.ASCENDING)],
                            expireAfterSeconds=60 * 60 * 24 * 30,
                            name="csp_reports_ttl", background=True)
    try:
        # Gli errori del browser hanno la data come testo (ISO), quindi il TTL di
        # Mongo non li tocca: si ripuliscono all'avvio, insieme ai report orfani.
        limite = datetime.now(timezone.utc)
        vecchi = (limite - timedelta(days=30)).isoformat()
        rimossi_errori = await db.client_errors.delete_many({"created_at": {"$lt": vecchi}})
        rimossi_report = await db.csp_reports.delete_many({"ultima_volta": {"$lt": limite - timedelta(days=30)}})
        if rimossi_errori.deleted_count or rimossi_report.deleted_count:
            logger.info("Pulizia residui pubblici: %d errori client, %d report CSP",
                        rimossi_errori.deleted_count, rimossi_report.deleted_count)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Pulizia residui pubblici non completata: %s", exc)

    # ── Registro azioni: 24 mesi, percorsi fattorini 90 giorni ──
    # Il percorso di un fattorino e' un dato personale: si conserva il tempo
    # necessario all'assistenza, non per sempre.
    await safe_create_index(db.audit_log, [("creato_il", pymongo.ASCENDING)],
                            expireAfterSeconds=60 * 60 * 24 * 730,
                            name="audit_log_ttl", background=True)
    await safe_create_index(db.audit_log, [("created_at", pymongo.DESCENDING)],
                            name="audit_log_recent_idx", background=True)
    await safe_create_index(db.audit_log, [("actor_id", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)],
                            name="audit_log_actor_idx", background=True)
    await safe_create_index(db.driver_positions, [("driver_id", pymongo.ASCENDING), ("rilevato_il", pymongo.DESCENDING)],
                            name="driver_positions_route_idx", background=True)
    await safe_create_index(db.driver_positions, [("rilevato_il", pymongo.ASCENDING)],
                            expireAfterSeconds=60 * 60 * 24 * 90,
                            name="driver_positions_ttl", background=True)
    # Copie delle consegne eliminate: si cercano per identificativo e per
    # farmacia quando l'assistenza ricostruisce un caso.
    await safe_create_index(db.deleted_deliveries, [("delivery_id", pymongo.ASCENDING), ("deleted_at", pymongo.DESCENDING)],
                            name="deleted_deliveries_idx", background=True)
    await safe_create_index(db.deleted_deliveries, [("pharmacy_id", pymongo.ASCENDING), ("deleted_at", pymongo.DESCENDING)],
                            name="deleted_deliveries_pharmacy_idx", background=True)
    # Dopo la chiusura di un account le copie restano a disposizione del super
    # amministratore per 90 giorni, poi scadono da sole (il campo lo scrive solo
    # delete_pharmacy_account_data: le altre righe non hanno scadenza).
    await safe_create_index(db.deleted_deliveries, [("conservato_fino_a", pymongo.ASCENDING)],
                            expireAfterSeconds=0,
                            name="deleted_deliveries_conservazione_ttl", background=True)
    # Il registro delle farmacie chiuse vive due anni: e' la traccia che permette
    # all'assistenza di sapere che quell'account e' esistito e cosa e' rimasto.
    await safe_create_index(db.account_cancellati, [("registro_fino_a", pymongo.ASCENDING)],
                            expireAfterSeconds=0,
                            name="account_cancellati_ttl", background=True)
    await safe_create_index(db.account_cancellati, [("cancellato_il", pymongo.DESCENDING)],
                            name="account_cancellati_recent_idx", background=True)

    # ── Notifiche: indici e pulizia (le notifiche non devono crescere senza limite) ──
    await safe_create_index(db.notifications, [("created_at", pymongo.ASCENDING)], name="notifications_created_idx", background=True)
    try:
        now = datetime.now(timezone.utc)
        old_cutoff = (now - timedelta(days=60)).isoformat()
        read_cutoff = (now - timedelta(days=30)).isoformat()
        dropped_old = await db.notifications.delete_many({"created_at": {"$lt": old_cutoff}})
        dropped_read = await db.notifications.delete_many({"is_read": True, "created_at": {"$lt": read_cutoff}})
        logger.info("Pulizia notifiche: %d vecchie, %d lette", dropped_old.deleted_count, dropped_read.deleted_count)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Pulizia notifiche non completata: %s", exc)

    # ── Consegne: stesse chiavi su tutti i documenti ──
    # Le consegne nate dalla farmacia non avevano la chiave imported_from (quelle
    # importate da Winfarm l'avevano). Ora il costruttore la scrive sempre, ma i
    # documenti vecchi resterebbero diversi: qui si allineano una volta sola, e
    # ai riavvii successivi non c'e' piu' niente da fare.
    try:
        allineate = await db.deliveries.update_many(
            {"imported_from": {"$exists": False}},
            {"$set": {"imported_from": None}},
        )
        if allineate.modified_count:
            logger.info("Consegne allineate su imported_from: %d", allineate.modified_count)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Allineamento consegne non completato: %s", exc)

    # ── Consegne: telefono e indirizzo sempre stringa ──
    # I documenti vecchi hanno None dove il costruttore oggi scrive "": la
    # differenza si vede nei link tel:, nella mappa e nell'export (vedi
    # app/core/legacy_deliveries.py).
    try:
        testi_allineati = await allinea_testi_consegne(db)
        if testi_allineati:
            logger.info("Consegne allineate su telefono/indirizzo: %d", testi_allineati)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Allineamento testi consegne non completato: %s", exc)

    # ── Chat: thread multipli per farmacia/fattorino ──
    await safe_create_index(db.chat_threads, [("pharmacy_id", pymongo.ASCENDING), ("driver_id", pymongo.ASCENDING), ("status", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)], name="chat_threads_pair_idx", background=True)
    await safe_create_index(db.chat_threads, [("conversation_id", pymongo.ASCENDING)], unique=True, name="chat_threads_id_idx", background=True)
    await safe_create_index(db.messages, [("pharmacy_id", pymongo.ASCENDING), ("driver_id", pymongo.ASCENDING), ("conversation_id", pymongo.ASCENDING), ("created_at", pymongo.ASCENDING)], name="messages_thread_idx", background=True)
    await safe_create_index(db.messages, [("conversation_id", pymongo.ASCENDING)], name="messages_conv_idx", background=True)
    await safe_create_index(db.photo_files, [("photo_id", pymongo.ASCENDING)], unique=True, name="photo_files_id_idx", background=True)

    # Migrazione: i messaggi vecchi senza thread vengono agganciati a una chat
    # aperta per la loro coppia farmacia/fattorino (idempotente).
    try:
        pairs = await db.messages.distinct("pharmacy_id", {"conversation_id": {"$exists": False}})
        fixed = 0
        for pharmacy_id in pairs:
            driver_ids = await db.messages.distinct("driver_id", {"pharmacy_id": pharmacy_id, "conversation_id": {"$exists": False}})
            for driver_id in driver_ids:
                if not driver_id:
                    continue
                thread = await db.chat_threads.find_one(
                    {"pharmacy_id": pharmacy_id, "driver_id": driver_id, "status": "open"},
                    {"_id": 0}, sort=[("created_at", -1)],
                )
                if not thread:
                    now = datetime.now(timezone.utc).isoformat()
                    thread = {
                        "conversation_id": f"chat_{uuid.uuid4().hex[:12]}",
                        "pharmacy_id": pharmacy_id, "driver_id": driver_id,
                        "number": 1, "title": None, "status": "open",
                        "created_at": now, "last_message_at": None, "last_message": None,
                    }
                    await db.chat_threads.insert_one(dict(thread))
                result = await db.messages.update_many(
                    {"pharmacy_id": pharmacy_id, "driver_id": driver_id, "conversation_id": {"$exists": False}},
                    {"$set": {"conversation_id": thread["conversation_id"]}},
                )
                fixed += result.modified_count
        if fixed:
            logger.info("Migrazione chat: %d messaggi agganciati a un thread", fixed)
        # pulizia: thread vuoti e chiusi
        async for thread in db.chat_threads.find({"status": "closed"}, {"_id": 1, "conversation_id": 1}):
            has_message = await db.messages.count_documents({"conversation_id": thread["conversation_id"]}, limit=1)
            if not has_message:
                await db.chat_threads.delete_one({"_id": thread["_id"]})
    except Exception as exc:  # noqa: BLE001 — la migrazione non deve impedire l'avvio
        logger.warning("Migrazione chat non completata: %s", exc)

    # ── Sessions ──
    await safe_create_index(db.user_sessions, [("session_token", pymongo.ASCENDING)], unique=True, name="session_token_idx", background=True)
    await safe_create_index(db.driver_sessions, [("session_token", pymongo.ASCENDING)], unique=True, name="drv_session_token_idx", background=True)
    await safe_create_index(db.admin_sessions, [("session_token", pymongo.ASCENDING)], unique=True, name="admin_session_token_idx", background=True)

    # ── Users (pharmacies) ──
    await safe_create_index(db.users, [("email", pymongo.ASCENDING)], unique=True, name="users_email_idx", background=True)
    await safe_create_index(db.users, [("user_id", pymongo.ASCENDING)], unique=True, name="users_user_id_idx", background=True)
    await safe_create_index(db.users, [("is_active", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)], name="users_active_created_idx", background=True)

    # ── Drivers ──
    await safe_create_index(db.drivers, [("driver_id", pymongo.ASCENDING)], unique=True, name="drivers_driver_id_idx", background=True)
    await safe_create_index(db.drivers, [("email", pymongo.ASCENDING)], unique=True, sparse=True, name="drivers_email_uniq_idx", background=True)
    await safe_create_index(db.drivers, [("pharmacy_id", pymongo.ASCENDING), ("is_active", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)], name="drivers_pharm_active_created_idx", background=True)

    # ── Customers ──
    await safe_create_index(db.customers, [("customer_id", pymongo.ASCENDING)], unique=True, name="customers_id_idx", background=True)
    await safe_create_index(db.customers, [("pharmacy_id", pymongo.ASCENDING), ("name", pymongo.ASCENDING)], name="customers_pharm_name_idx", background=True)
    await safe_create_index(db.customers, [("pharmacy_id", pymongo.ASCENDING), ("phone", pymongo.ASCENDING)], name="customers_pharm_phone_idx", background=True)
    await safe_create_index(db.customers,
        [("name", pymongo.TEXT), ("phone", pymongo.TEXT), ("email", pymongo.TEXT), ("address", pymongo.TEXT)],
        name="customers_text_search_idx", background=True, default_language="italian"
    )

    # ── Deliveries ──
    await safe_create_index(db.deliveries, [("delivery_id", pymongo.ASCENDING)], unique=True, name="deliveries_id_idx", background=True)
    await safe_create_index(db.deliveries, [("pharmacy_id", pymongo.ASCENDING), ("status", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)], name="deliveries_pharm_status_idx", background=True)
    await safe_create_index(db.deliveries, [("driver_id", pymongo.ASCENDING), ("status", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)], name="deliveries_driver_status_idx", background=True)
    await safe_create_index(db.deliveries, [("pharmacy_id", pymongo.ASCENDING), ("customer_id", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)], name="deliveries_pharm_customer_idx", background=True)
    await safe_create_index(db.deliveries, [("pharmacy_id", pymongo.ASCENDING), ("scheduled_date", pymongo.ASCENDING)], name="deliveries_scheduled_idx", sparse=True, background=True)
    await safe_create_index(db.deliveries, [("pharmacy_id", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)], name="deliveries_pharm_date_idx", background=True)
    await safe_create_index(db.deliveries,
        [("customer_name", pymongo.TEXT), ("customer_address", pymongo.TEXT), ("notes", pymongo.TEXT)],
        name="deliveries_text_search_idx", background=True, default_language="italian"
    )

    # ── Messages ──
    await safe_create_index(db.messages, [("pharmacy_id", pymongo.ASCENDING), ("driver_id", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)], name="messages_pharm_driver_created_idx", background=True)
    await safe_create_index(db.messages, [("pharmacy_id", pymongo.ASCENDING), ("is_read", pymongo.ASCENDING)], name="messages_unread_idx", background=True)

    # ── Notifications ──
    await safe_create_index(db.notifications, [("user_id", pymongo.ASCENDING), ("user_type", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)], name="notifications_user_type_created_idx", background=True)
    await safe_create_index(db.notifications, [("user_id", pymongo.ASCENDING), ("is_read", pymongo.ASCENDING)], name="notifications_unread_idx", background=True)

    # ── Notes ──
    await safe_create_index(db.notes, [("pharmacy_id", pymongo.ASCENDING), ("pinned", pymongo.DESCENDING), ("created_at", pymongo.DESCENDING)], name="notes_pharm_pinned_created_idx", background=True)

    # ── Doctors list ──
    await safe_create_index(db.doctors_list, [("pharmacy_id", pymongo.ASCENDING), ("name", pymongo.ASCENDING)], name="doctors_pharm_name_idx", background=True)
    await safe_create_index(db.doctors_list, [("pharmacy_id", pymongo.ASCENDING), ("specialty", pymongo.ASCENDING)], name="doctors_pharm_specialty_idx", background=True)

    # ── Useful numbers ──
    await safe_create_index(db.useful_numbers, [("pharmacy_id", pymongo.ASCENDING), ("category", pymongo.ASCENDING), ("name", pymongo.ASCENDING)], name="useful_numbers_pharm_category_name_idx", background=True)

    # ── Push subscriptions ──
    await safe_create_index(db.push_subscriptions, [("user_id", pymongo.ASCENDING), ("user_type", pymongo.ASCENDING), ("endpoint", pymongo.ASCENDING)], unique=True, name="push_subscriptions_user_type_endpoint_idx", background=True)
    await safe_create_index(db.push_subscriptions, [("updated_at", pymongo.DESCENDING)], name="push_subscriptions_updated_idx", background=True)

    if ADMIN_EMAIL and ADMIN_PASSWORD:
        logger.info("Super admin configured for %s", ADMIN_EMAIL)
    else:
        logger.warning("Super admin credentials not configured. Set ADMIN_EMAIL and ADMIN_PASSWORD (or SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD).")

    logger.info("MongoDB indexes setup complete.")



