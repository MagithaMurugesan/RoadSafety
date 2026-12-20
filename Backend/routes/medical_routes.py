"""MongoDB-backed endpoints for one private demo medical profile."""

import uuid

from flask import Blueprint, current_app

from routes import (
    authenticated_user_id,
    error_response,
    is_valid_phone,
    read_json_object,
    require_api_token,
)


medical_bp = Blueprint("medical_profile", __name__)
_required_fields = (
    "name",
    "blood_group",
    "allergies",
    "medical_conditions",
    "emergency_contact",
)


@medical_bp.before_request
def protect_medical_data():
    return require_api_token()


def _collection():
    database = current_app.extensions["resqlink_database"].get_database()
    return database.medical_profiles


def _public_profile(document):
    if document is None:
        return None
    return {
        "name": document["name"],
        "blood_group": document["blood_group"],
        "allergies": document["allergies"],
        "medical_conditions": document["medical_conditions"],
        "emergency_contact": document["emergency_contact"],
    }


@medical_bp.get("")
def get_medical_profile():
    document = _collection().find_one({"user_id": authenticated_user_id()})
    return {"profile": _public_profile(document), "storage": "mongodb"}


@medical_bp.post("")
def save_medical_profile():
    payload, error = read_json_object()
    if error:
        return error

    validation_errors = {}
    for field in _required_fields:
        if field not in payload:
            validation_errors[field] = "This field is required."

    for field in _required_fields:
        if field in payload and not isinstance(payload[field], str):
            validation_errors[field] = "This field must be a string."

    if "name" in payload and isinstance(payload["name"], str):
        if not payload["name"].strip() or len(payload["name"].strip()) > 100:
            validation_errors["name"] = "Name must contain 1 to 100 characters."
    if "blood_group" in payload and isinstance(payload["blood_group"], str):
        if not payload["blood_group"].strip() or len(payload["blood_group"].strip()) > 20:
            validation_errors["blood_group"] = "Provide a blood group or Unknown."
    for field in ("allergies", "medical_conditions"):
        if field in payload and isinstance(payload[field], str) and len(payload[field]) > 1000:
            validation_errors[field] = "This field must be 1000 characters or fewer."
    if "emergency_contact" in payload and not is_valid_phone(payload["emergency_contact"]):
        validation_errors["emergency_contact"] = "Emergency contact must contain 7 to 15 digits."

    if validation_errors:
        return error_response("Invalid medical profile", 400, validation_errors)

    user_id = authenticated_user_id()
    collection = _collection()
    profile = {
        "name": payload["name"].strip(),
        "blood_group": payload["blood_group"].strip(),
        "allergies": payload["allergies"].strip(),
        "medical_conditions": payload["medical_conditions"].strip(),
        "emergency_contact": payload["emergency_contact"].strip(),
    }
    existing = collection.find_one({"user_id": user_id})
    if existing is None:
        collection.insert_one(
            {
                "profile_id": str(uuid.uuid4()),
                "user_id": user_id,
                **profile,
            }
        )
    else:
        collection.update_one(
            {"user_id": user_id},
            {"$set": profile},
        )

    return {"profile": profile}, 201
