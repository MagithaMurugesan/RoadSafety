"""MongoDB-backed demo endpoints for SOS alert records."""

import math
import uuid
from datetime import datetime, timezone

from flask import Blueprint, current_app

from routes import (
    authenticated_user_id,
    error_response,
    read_json_object,
    require_api_token,
)


sos_bp = Blueprint("sos", __name__)


@sos_bp.before_request
def protect_sos_data():
    return require_api_token()


def _collection():
    database = current_app.extensions["resqlink_database"].get_database()
    return database.sos_alerts


def _serialize_date(value):
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat().replace("+00:00", "Z")


def _public_alert(document):
    return {
        "sos_id": document["sos_id"],
        "latitude": document["latitude"],
        "longitude": document["longitude"],
        "emergency_details": document["emergency_details"],
        "status": document["status"],
        "created_at": _serialize_date(document["created_at"]),
        "demo": True,
    }


@sos_bp.get("")
def list_sos_alerts():
    query = {"user_id": authenticated_user_id()}
    collection = _collection()
    alerts = collection.find(query).sort("created_at", -1)
    return {
        "count": collection.count_documents(query),
        "alerts": [_public_alert(alert) for alert in alerts],
        "storage": "mongodb",
    }


@sos_bp.post("")
def create_sos():
    payload, error = read_json_object()
    if error:
        return error

    name = payload.get("name")
    details = payload.get("emergency_details")
    latitude = payload.get("latitude")
    longitude = payload.get("longitude")
    validation_errors = {}

    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 100:
        validation_errors["name"] = "Provide a name up to 100 characters."
    if not isinstance(details, str) or not details.strip() or len(details.strip()) > 1000:
        validation_errors["emergency_details"] = "Provide emergency details up to 1000 characters."
    if (
        isinstance(latitude, bool)
        or not isinstance(latitude, (int, float))
        or not -90 <= latitude <= 90
        or not math.isfinite(latitude)
    ):
        validation_errors["latitude"] = "Latitude must be a number from -90 to 90."
    if (
        isinstance(longitude, bool)
        or not isinstance(longitude, (int, float))
        or not -180 <= longitude <= 180
        or not math.isfinite(longitude)
    ):
        validation_errors["longitude"] = "Longitude must be a number from -180 to 180."

    if validation_errors:
        return error_response("Invalid SOS request", 400, validation_errors)

    sos_id = "SOS-" + uuid.uuid4().hex[:12].upper()
    document = {
        "sos_id": sos_id,
        "user_id": authenticated_user_id(),
        "latitude": latitude,
        "longitude": longitude,
        "emergency_details": details.strip(),
        "status": "Received",
        "created_at": datetime.now(timezone.utc),
    }
    _collection().insert_one(document)
    return (
        {
            "sos_id": sos_id,
            "status": "Received",
            "demo": True,
            "message": "Demo request received by this API only. No SMS or emergency alert was sent.",
        },
        201,
    )
