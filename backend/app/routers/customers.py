import uuid
import logging
from datetime import datetime, timezone
from fastapi import APIRouter, HTTPException, Depends, Request

from app.core.analisi_cliente import analisi_cliente
from app.core.cache import invalida_riepiloghi
from app.core.funzioni_pro import funzioni_sbloccate
from app.core.piani import CAMPI_PIANO, piano_corrente
from app.core.delivery_lifecycle import FOLLOW_UP_STATUSES
from app.core.database import db
# (nessun uso di app.core.config)
from app.core.security import (
    get_current_user,
)
from app.models.schemas import CustomerCreate

logger = logging.getLogger(__name__)
router = APIRouter()


@router.get("/customers")
async def get_customers(user: dict = Depends(get_current_user)):
    customers = await db.customers.find({"pharmacy_id": user["user_id"]}, {"_id": 0}).sort("name", 1).to_list(1000)
    return customers

@router.post("/customers")
async def create_customer(customer: CustomerCreate, user: dict = Depends(get_current_user)):
    customer_data = {
        "customer_id": f"cust_{uuid.uuid4().hex[:12]}",
        "pharmacy_id": user["user_id"],
        "name": customer.name, "phone": customer.phone, "address": customer.address,
        "email": customer.email, "fiscal_code": customer.fiscal_code,
        "birth_date": customer.birth_date, "notes": customer.notes,
        "customer_lat": customer.customer_lat, "customer_lng": customer.customer_lng,
        "place_id": customer.place_id,
        "extra_phones": [p for p in (customer.extra_phones or []) if p and p.strip()],
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    # Fallback geocodifica: se il client non ha trovato le coordinate (civici
    # ostici come a Volla) le ricaviamo lato server, senza bloccare il salvataggio.
    if customer_data.get("address") and not (customer_data.get("customer_lat") and customer_data.get("customer_lng")):
        try:
            from app.core.geocode import ensure_coords_with_source
            lat, lng, source = await ensure_coords_with_source(customer_data["address"])
            if lat is not None and lng is not None:
                customer_data["customer_lat"], customer_data["customer_lng"] = lat, lng
                customer_data["geocode_source"] = source
        except Exception as exc:  # noqa: BLE001
            logger.warning("Geocodifica di riserva non disponibile: %s", exc)

    await db.customers.insert_one(customer_data)
    # Il contatore clienti della home sta in cache: senza questo svuotamento
    # restava a zero per tutta la durata della cache dopo un inserimento.
    await invalida_riepiloghi(user["user_id"])
    return {k: v for k, v in customer_data.items() if k != "_id"}

@router.get("/customers/{customer_id}")
async def get_customer(customer_id: str, user: dict = Depends(get_current_user)):
    customer = await db.customers.find_one({"customer_id": customer_id, "pharmacy_id": user["user_id"]}, {"_id": 0})
    if not customer:
        raise HTTPException(status_code=404, detail="Cliente non trovato")
    return customer

@router.put("/customers/{customer_id}")
async def update_customer(customer_id: str, request: Request, user: dict = Depends(get_current_user)):
    body = await request.json()
    update_data = {f: body[f] for f in ["name", "phone", "address", "email", "fiscal_code", "birth_date", "notes", "customer_lat", "customer_lng", "place_id", "extra_phones"] if f in body}
    if "extra_phones" in update_data:
        update_data["extra_phones"] = [p for p in (update_data["extra_phones"] or []) if p and str(p).strip()]
    if update_data:
        result = await db.customers.update_one({"customer_id": customer_id, "pharmacy_id": user["user_id"]}, {"$set": update_data})
        if result.matched_count == 0:
            raise HTTPException(status_code=404, detail="Cliente non trovato")
    await invalida_riepiloghi(user["user_id"])
    return await db.customers.find_one({"customer_id": customer_id, "pharmacy_id": user["user_id"]}, {"_id": 0})

@router.get("/customers/{customer_id}/stats")
async def get_customer_stats(customer_id: str, user: dict = Depends(get_current_user)):
    customer = await db.customers.find_one({"customer_id": customer_id, "pharmacy_id": user["user_id"]}, {"_id": 0})
    if not customer:
        raise HTTPException(status_code=404, detail="Cliente non trovato")

    deliveries = await db.deliveries.find({"customer_id": customer_id, "pharmacy_id": user["user_id"]}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    total_deliveries = len(deliveries)
    completed_deliveries = sum(1 for delivery in deliveries if delivery.get("status") == "delivered")
    cancelled_deliveries = sum(1 for delivery in deliveries if delivery.get("status") == "cancelled")
    active_deliveries = sum(1 for delivery in deliveries if delivery.get("status") in list(FOLLOW_UP_STATUSES))
    pending_deliveries = sum(1 for delivery in deliveries if delivery.get("status") in ["da_preparare", "pronta", "pending"])

    delivered_deliveries = [delivery for delivery in deliveries if delivery.get("status") == "delivered"]
    total_spent = sum((delivery.get("amount") or 0) for delivery in delivered_deliveries)
    average_order_value = round(total_spent / completed_deliveries, 2) if completed_deliveries else 0
    completion_rate = round((completed_deliveries / total_deliveries) * 100, 1) if total_deliveries else 0
    cancellation_rate = round((cancelled_deliveries / total_deliveries) * 100, 1) if total_deliveries else 0

    payment_breakdown = {
        "cash": {"count": 0, "total": 0},
        "pos": {"count": 0, "total": 0},
        "other": {"count": 0, "total": 0},
    }
    successful_delivery_dates = []

    for delivery in delivered_deliveries:
        payment_method = delivery.get("payment_method") if delivery.get("payment_method") in ["cash", "pos"] else "other"
        payment_breakdown[payment_method]["count"] += 1
        payment_breakdown[payment_method]["total"] += delivery.get("amount") or 0

        reference_date = delivery.get("actual_delivery") or delivery.get("updated_at") or delivery.get("created_at")
        if reference_date:
            try:
                successful_delivery_dates.append(datetime.fromisoformat(reference_date.replace("Z", "+00:00")))
            except ValueError:
                continue

    preferred_payment_method = None
    if any(data["count"] for data in payment_breakdown.values()):
        preferred_payment_method = max(payment_breakdown.items(), key=lambda item: item[1]["count"])[0]

    average_days_between_orders = None
    if len(successful_delivery_dates) >= 2:
        successful_delivery_dates.sort()
        intervals = [
            (successful_delivery_dates[index] - successful_delivery_dates[index - 1]).total_seconds() / 86400
            for index in range(1, len(successful_delivery_dates))
        ]
        average_days_between_orders = round(sum(intervals) / len(intervals), 1)

    now_utc = datetime.now(timezone.utc)
    delivered_this_month = sum(
        1
        for date_value in successful_delivery_dates
        if date_value.year == now_utc.year and date_value.month == now_utc.month
    )

    last_successful_delivery = max(successful_delivery_dates).isoformat() if successful_delivery_dates else None
    last_order_at = deliveries[0].get("created_at") if deliveries else None
    verified_address = customer.get("customer_lat") is not None and customer.get("customer_lng") is not None

    # Media della farmacia: serve al confronto ("questo paziente spende il doppio"),
    # ed e' un dato aggregato, non la somma di tutte le consegne.
    aggregato = await db.deliveries.aggregate([
        {"$match": {"pharmacy_id": user["user_id"], "status": "delivered"}},
        {"$group": {"_id": None, "totale": {"$sum": "$amount"}, "quante": {"$sum": 1}}},
    ]).to_list(1)
    if aggregato and aggregato[0].get("quante"):
        media_farmacia = round((aggregato[0].get("totale") or 0) / aggregato[0]["quante"], 2)
    else:
        media_farmacia = None

    # L'analisi del singolo cliente è Pro: a prova finita il blocco non arriva
    # (il resto della scheda deve continuare a funzionare), semplicemente non
    # viene calcolato e il frontend mostra il lucchetto.
    farmacia = await db.users.find_one(
        {"user_id": user["user_id"]}, CAMPI_PIANO
    ) or {}
    pro = funzioni_sbloccate(piano_corrente(farmacia))

    return {
        "customer": customer,
        "analisi": analisi_cliente(deliveries, media_farmacia=media_farmacia) if pro else None,
        "pro": pro,
        "stats": {
            "total_deliveries": total_deliveries,
            "completed_deliveries": completed_deliveries,
            "cancelled_deliveries": cancelled_deliveries,
            "active_deliveries": active_deliveries,
            "pending_deliveries": pending_deliveries,
            "total_spent": total_spent,
            "average_order_value": average_order_value,
            "completion_rate": completion_rate,
            "cancellation_rate": cancellation_rate,
            "last_delivery": last_successful_delivery,
            "last_order_at": last_order_at,
            "delivered_this_month": delivered_this_month,
            "preferred_payment_method": preferred_payment_method,
            "average_days_between_orders": average_days_between_orders,
            "payment_breakdown": payment_breakdown,
            "verified_address": verified_address,
        },
        "recent_deliveries": deliveries[:10]
    }

@router.delete("/customers/{customer_id}")
async def delete_customer(customer_id: str, user: dict = Depends(get_current_user)):
    result = await db.customers.delete_one({"customer_id": customer_id, "pharmacy_id": user["user_id"]})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Cliente non trovato")
    await db.deliveries.delete_many({"customer_id": customer_id, "pharmacy_id": user["user_id"], "status": {"$in": ["delivered", "cancelled"]}})
    await db.deliveries.update_many({"customer_id": customer_id, "pharmacy_id": user["user_id"]}, {"$set": {"customer_name": "[Cliente eliminato]", "customer_id": None}})
    await invalida_riepiloghi(user["user_id"])
    return {"message": "Cliente eliminato"}
