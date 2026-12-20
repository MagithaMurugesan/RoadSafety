"""MongoDB-backed CRUD endpoints for emergency contacts."""

import uuid

from flask import Blueprint, current_app
from pymongo.errors import DuplicateKeyError

from routes import (
    authenticated_user_id,
    error_response,
    is_valid_phone,
    read_json_object,
    require_api_token,
)


contact_bp = Blueprint("contacts", __name__)


@contact_bp.before_request
def protect_contact_data():
    return require_api_token()


def _collection():
    database = current_app.extensions["resqlink_database"].get_database()
    return database.emergency_contacts


def _validate_contact(payload):
    name = payload.get("name")
    phone = payload.get("phone")
    relationship = payload.get("relationship", "")
    errors = {}
    if not isinstance(name, str) or not 2 <= len(name.strip()) <= 70:
        errors["name"] = "Name must contain 2 to 70 characters."
    if not is_valid_phone(phone):
        errors["phone"] = "Phone must contain 7 to 15 digits."
    if not isinstance(relationship, str) or len(relationship.strip()) > 50:
        errors["relationship"] = "Relationship must be 50 characters or fewer."
    if errors:
        return None, errors
    digits = "".join(character for character in phone if character.isdigit())
    return {
        "name": name.strip(),
        "phone": phone.strip(),
        "phone_normalized": digits,
        "relationship": relationship.strip(),
    }, None


def _contact_response(document):
    return {
        "id": document["contact_id"],
        "name": document["name"],
        "phone": document["phone"],
        "relationship": document.get("relationship", ""),
    }


@contact_bp.get("")
def list_contacts():
    collection = _collection()
    query = {"user_id": authenticated_user_id()}
    contacts = collection.find(query).sort("contact_id", 1)
    return {
        "count": collection.count_documents(query),
        "contacts": [_contact_response(contact) for contact in contacts],
        "storage": "mongodb",
    }


@contact_bp.post("")
def create_contact():
    payload, error = read_json_object()
    if error:
        return error
    contact, validation_errors = _validate_contact(payload)
    if validation_errors:
        return error_response("Invalid contact", 400, validation_errors)

    user_id = authenticated_user_id()
    document = {
        "contact_id": str(uuid.uuid4()),
        "user_id": user_id,
        **contact,
    }
    try:
        _collection().insert_one(document)
    except DuplicateKeyError:
        return error_response(
            "A contact with this phone number already exists",
            409,
        )
    return {"contact": _contact_response(document)}, 201


@contact_bp.put("/<contact_id>")
def update_contact(contact_id):
    collection = _collection()
    existing = collection.find_one(
        {"contact_id": contact_id, "user_id": authenticated_user_id()}
    )
    if existing is None:
        return error_response("Contact not found", 404)

    payload, error = read_json_object()
    if error:
        return error
    contact, validation_errors = _validate_contact(payload)
    if validation_errors:
        return error_response("Invalid contact", 400, validation_errors)

    try:
        collection.update_one(
            {"contact_id": contact_id, "user_id": authenticated_user_id()},
            {"$set": contact},
        )
    except DuplicateKeyError:
        return error_response(
            "A contact with this phone number already exists",
            409,
        )
    updated = collection.find_one(
        {"contact_id": contact_id, "user_id": authenticated_user_id()}
    )
    return {"contact": _contact_response(updated)}


@contact_bp.delete("/<contact_id>")
def delete_contact(contact_id):
    result = _collection().delete_one(
        {"contact_id": contact_id, "user_id": authenticated_user_id()}
    )
    if result.deleted_count == 0:
        return error_response("Contact not found", 404)
    return {"message": "Contact deleted", "id": contact_id}
