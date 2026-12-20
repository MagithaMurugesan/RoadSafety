"""Hospital directory endpoints backed by demo and verified records."""

import re

from flask import Blueprint, current_app, jsonify, request

from routes import error_response
from services.hospital_service import (
    HOSPITAL_CATEGORIES,
    hospital_to_response,
    normalize_category,
)


hospital_bp = Blueprint("hospitals", __name__)


def _validate_category(value):
    if value is None or not value.strip():
        return None, None
    category = normalize_category(value)
    if category is None:
        return None, error_response(
            "Unsupported hospital category",
            400,
            {"allowed_categories": HOSPITAL_CATEGORIES},
        )
    return category, None


def _hospital_list_response(hospitals):
    return jsonify(
        {
            "demo_data": any(hospital["is_demo"] for hospital in hospitals),
            "count": len(hospitals),
            "hospitals": hospitals,
        }
    )


@hospital_bp.get("")
def list_hospitals():
    category, error = _validate_category(request.args.get("category"))
    if error:
        return error

    city = request.args.get("city", "").strip()
    district = request.args.get("district", "").strip()
    if len(city) > 100:
        return error_response("City must be 100 characters or fewer", 400)
    if len(district) > 100:
        return error_response("District must be 100 characters or fewer", 400)
    query = {}
    if category:
        query["category"] = category
    if city:
        query["city"] = {"$regex": re.escape(city), "$options": "i"}
    if district:
        district_filter = {"$regex": re.escape(district), "$options": "i"}
        query["$or"] = [
            {"district": district_filter},
            {"district": {"$exists": False}, "city": district_filter},
        ]

    database = current_app.extensions["resqlink_database"].get_database()
    hospitals = [
        hospital_to_response(document)
        for document in database.hospitals.find(query).sort("hospital_id", 1)
    ]
    return _hospital_list_response(hospitals)


@hospital_bp.get("/search")
def search_hospitals():
    city = request.args.get("city", "").strip()
    if not city:
        return error_response("The city query parameter is required", 400)
    if len(city) > 100:
        return error_response("City must be 100 characters or fewer", 400)

    category, error = _validate_category(request.args.get("category"))
    if error:
        return error

    query = {"city": {"$regex": re.escape(city), "$options": "i"}}
    if category:
        query["category"] = category
    database = current_app.extensions["resqlink_database"].get_database()
    hospitals = [
        hospital_to_response(document)
        for document in database.hospitals.find(query).sort("hospital_id", 1)
    ]
    return _hospital_list_response(hospitals)


@hospital_bp.get("/<hospital_id>")
def get_hospital(hospital_id):
    database = current_app.extensions["resqlink_database"].get_database()
    document = database.hospitals.find_one({"hospital_id": hospital_id})
    if document is None:
        return error_response("Hospital not found", 404)
    hospital = hospital_to_response(document)
    return jsonify({"demo_data": hospital["is_demo"], "hospital": hospital})
