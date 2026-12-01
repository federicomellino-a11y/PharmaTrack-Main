"""Registro delle azioni: chi ha fatto cosa, quando e con che esito.

Perche' un middleware e non una chiamata in ogni endpoint: le azioni da
registrare sono decine e ogni router nuovo ne aggiunge altre. Un punto solo
garantisce che nessuna resti fuori, che e' esattamente il requisito
dell'assistenza ("se si perde qualcosa devo poter rintracciare tutto").

Cosa finisce nel registro: metodo, percorso, entita' toccata, identita' di chi
ha agito (farmacia o fattorino), esito HTTP, durata, indirizzo IP e tipo di
dispositivo. NON finisce nulla dei valori inviati: i parametri in query string
possono contenere nomi e telefoni dei pazienti, quindi si registrano solo i
nomi dei parametri. Il contenuto delle azioni resta nelle collezioni di
competenza, che hanno gia' i loro campi di audit.

Il registro non deve mai rompere una richiesta: ogni scrittura e' protetta e un
errore del registro finisce solo nel log dell'applicazione.
"""
import logging
from datetime import datetime, timezone

from starlette.middleware.base import BaseHTTPMiddleware

from app.core.database import db

logger = logging.getLogger(__name__)

# Solo le azioni che cambiano qualcosa: le letture sono gia' tracciate dove
# servono (accessi, export) e registrarle tutte gonfierebbe la collezione
# senza aggiungere informazione utile all'assistenza.
METODI_REGISTRATI = {"POST", "PUT", "PATCH", "DELETE"}

# Rumore: errori del browser, violazioni CSP e battito del programma del banco
# arrivano a raffica e non sono azioni di un utente.
PERCORSI_ESCLUSI = (
    "/api/client-error",
    "/api/csp-report",
    "/api/csp-reports",
    "/api/integrations/winfarm/heartbeat",
    "/api/health",
    "/api/monitoring",
)

# Il primo segmento del percorso dice l'entita': /api/deliveries/<id> -> deliveries.
ENTITA_PERCORSO = {
    "deliveries": "consegna",
    "customers": "cliente",
    "drivers": "fattorino",
    "driver": "fattorino",
    "shifts": "turno",
    "messages": "messaggio",
    "notes": "nota",
    "doctors": "medico",
    "useful-numbers": "numero_utile",
    "photos": "foto",
    "integrations": "integrazione",
    "auth": "accesso",
    "admin": "amministrazione",
    "archive": "archivio",
    "reports": "report",
    "plan": "piano",
}

AZIONI_METODO = {
    "POST": "crea",
    "PUT": "aggiorna",
    "PATCH": "aggiorna",
    "DELETE": "elimina",
}


def _adesso():
    return datetime.now(timezone.utc)


def entita_del_percorso(percorso: str):
    """(entita, entity_id) ricavati dal percorso, senza indovinare troppo."""
    parti = [p for p in percorso.split("?")[0].split("/") if p]
    # parti[0] e' sempre "api"
    if len(parti) < 2:
        return "sistema", None
    segmento = parti[1]
    entita = ENTITA_PERCORSO.get(segmento, segmento)
    identificativo = None
    if len(parti) > 2 and parti[2] not in ("me", "current", "status"):
        candidato = parti[2]
        # Gli identificativi veri hanno almeno 6 caratteri; "new", "settle",
        # "login" sono azioni, non record.
        if len(candidato) >= 6:
            identificativo = candidato
    return entita, identificativo


async def identita(request):
    """Chi sta agendo: farmacia, fattorino o super admin. None se anonimo."""
    try:
        token = request.cookies.get("session_token")
        if token:
            sessione = await db.user_sessions.find_one({"session_token": token}, {"_id": 0, "user_id": 1})
            if sessione:
                utente = await db.users.find_one(
                    {"user_id": sessione["user_id"]},
                    {"_id": 0, "user_id": 1, "email": 1, "name": 1, "pharmacy_name": 1},
                )
                if utente:
                    return {
                        "actor": utente.get("email") or utente.get("name"),
                        "actor_id": utente.get("user_id"),
                        "actor_role": "pharmacy",
                        "pharmacy_id": utente.get("user_id"),
                        "pharmacy_name": utente.get("pharmacy_name"),
                    }
        token = request.cookies.get("driver_session_token")
        if token:
            sessione = await db.driver_sessions.find_one({"session_token": token}, {"_id": 0, "driver_id": 1})
            if sessione:
                fattorino = await db.drivers.find_one(
                    {"driver_id": sessione["driver_id"]},
                    {"_id": 0, "driver_id": 1, "name": 1, "phone": 1, "pharmacy_id": 1},
                )
                if fattorino:
                    return {
                        "actor": fattorino.get("name") or fattorino.get("phone"),
                        "actor_id": fattorino.get("driver_id"),
                        "actor_role": "driver",
                        "pharmacy_id": fattorino.get("pharmacy_id"),
                    }
        token = request.cookies.get("admin_session_token")
        if token:
            sessione = await db.admin_sessions.find_one({"session_token": token}, {"_id": 0})
            if sessione:
                return {
                    "actor": "super admin",
                    "actor_id": "admin",
                    "actor_role": "super_admin",
                    "pharmacy_id": None,
                }
    except Exception as errore:  # il registro non deve mai fermare la richiesta
        logger.warning("identita non risolta per il registro: %s", errore)
    return {"actor": "anonimo", "actor_id": None, "actor_role": "anonimo", "pharmacy_id": None}


async def scrivi_azione(
    *,
    request,
    esito: int,
    durata_ms: int,
    azione: str = None,
    entita: str = None,
    entity_id: str = None,
    dettaglio: dict = None,
    identita_pronta: dict = None,
):
    """Una riga di registro. Best effort: se fallisce, si annota e si va avanti."""
    try:
        chi = identita_pronta or await identita(request)
        percorso = request.url.path
        entita_percorso, id_percorso = entita_del_percorso(percorso)
        dettaglio_finale = {
            "metodo": request.method,
            "percorso": percorso,
            "stato": esito,
            "durata_ms": durata_ms,
            # Solo i nomi dei parametri: i valori possono essere dati personali.
            "parametri": sorted(request.query_params.keys()),
        }
        if request.client:
            dettaglio_finale["ip"] = request.client.host
        agente = request.headers.get("user-agent")
        if agente:
            dettaglio_finale["dispositivo"] = agente[:180]
        if dettaglio:
            dettaglio_finale.update(dettaglio)
        adesso = _adesso()
        await db.audit_log.insert_one({
            "audit_id": f"aud_{adesso.timestamp():.6f}".replace(".", ""),
            "entity": entita or entita_percorso,
            "entity_id": entity_id or id_percorso,
            "action": azione or AZIONI_METODO.get(request.method, request.method.lower()),
            "actor": chi.get("actor"),
            "actor_id": chi.get("actor_id"),
            "actor_role": chi.get("actor_role"),
            "pharmacy_id": chi.get("pharmacy_id"),
            "pharmacy_name": chi.get("pharmacy_name"),
            "esito": "ok" if esito < 400 else "errore",
            "detail": dettaglio_finale,
            "created_at": adesso.isoformat(),
            # Campo data vero: serve all'indice di scadenza, che su una stringa
            # ISO non funziona. Conservazione: 24 mesi.
            "creato_il": adesso,
        })
    except Exception as errore:
        logger.warning("registro azioni non scritto: %s", errore)


class RegistroAzioniMiddleware(BaseHTTPMiddleware):
    """Registra ogni richiesta che cambia qualcosa, chiunque la faccia."""

    async def dispatch(self, request, call_next):
        percorso = request.url.path
        da_registrare = (
            request.method in METODI_REGISTRATI
            and percorso.startswith("/api")
            and not percorso.startswith(PERCORSI_ESCLUSI)
        )
        if not da_registrare:
            return await call_next(request)

        iniziato = _adesso()
        esito = 500
        try:
            risposta = await call_next(request)
            esito = risposta.status_code
            return risposta
        finally:
            durata = int((_adesso() - iniziato).total_seconds() * 1000)
            await scrivi_azione(request=request, esito=esito, durata_ms=durata)
