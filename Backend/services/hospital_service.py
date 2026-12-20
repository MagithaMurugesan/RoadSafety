"""Helpers for seeding and formatting the hospital demo dataset."""

import json
import math
import os


HOSPITAL_CATEGORIES = (
    "Trauma",
    "General",
    "General Emergency",
    "Maternity",
    "Snake Bite",
    "Multi-Speciality",
    "Emergency Care",
)
_DATA_FILE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "data",
    "hospitals.json",
)


def load_demo_hospital_documents():
    """Translate the clearly labeled JSON demo data to MongoDB documents."""
    with open(_DATA_FILE, "r", encoding="utf-8") as data_file:
        data = json.load(data_file)
    if data.get("demo_data") is not True or not isinstance(data.get("hospitals"), list):
        raise ValueError("Hospital data must be marked as demo data.")

    documents = []
    hospital_ids = set()
    for hospital in data["hospitals"]:
        if not isinstance(hospital, dict):
            raise ValueError("Every demo hospital must be an object.")
        hospital_id = hospital.get("id")
        if not isinstance(hospital_id, str) or not hospital_id:
            raise ValueError("Every demo hospital must have a unique ID.")
        if hospital_id in hospital_ids:
            raise ValueError("Demo hospital IDs must be unique.")
        hospital_ids.add(hospital_id)
        if hospital.get("is_demo") is not True:
            raise ValueError("Every hospital in the demo dataset must be marked as demo.")
        if hospital.get("category") not in HOSPITAL_CATEGORIES:
            raise ValueError("Demo hospital category is not supported.")
        name = hospital.get("hospital_name")
        if not isinstance(name, str) or not name.startswith("Demo"):
            raise ValueError("Every demo hospital name must start with 'Demo'.")
        for field in ("district", "city", "address", "phone"):
            if not isinstance(hospital.get(field), str) or not hospital[field].strip():
                raise ValueError("Every demo hospital must include " + field + ".")
        if not hospital["phone"].startswith("+91-00000-"):
            raise ValueError("Demo hospital phone numbers must use invalid placeholders.")

        location = hospital["location"]
        latitude = location.get("latitude") if isinstance(location, dict) else None
        longitude = location.get("longitude") if isinstance(location, dict) else None
        if (
            isinstance(latitude, bool)
            or not isinstance(latitude, (int, float))
            or not math.isfinite(latitude)
            or not -90 <= latitude <= 90
            or isinstance(longitude, bool)
            or not isinstance(longitude, (int, float))
            or not math.isfinite(longitude)
            or not -180 <= longitude <= 180
        ):
            raise ValueError("Every demo hospital must have valid coordinates.")
        documents.append(
            {
                "hospital_id": hospital_id,
                "name": name,
                "address": hospital["address"],
                "district": hospital["district"],
                "city": hospital["city"],
                "category": hospital["category"],
                "phone": hospital["phone"],
                "latitude": latitude,
                "longitude": longitude,
                "is_demo": True,
            }
        )
    return documents


def normalize_category(value):
    if not isinstance(value, str):
        return None
    for category in HOSPITAL_CATEGORIES:
        if category.casefold() == value.strip().casefold():
            return category
    return None


def hospital_to_response(document):
    """Keep the original hospital API response field names stable."""
    return {
        "id": document["hospital_id"],
        "hospital_name": document["name"],
        "address": document["address"],
        "district": document.get("district") or document["city"],
        "city": document["city"],
        "category": document["category"],
        "phone": document["phone"],
        "location": {
            "latitude": document["latitude"],
            "longitude": document["longitude"],
        },
        "is_demo": bool(document.get("is_demo", False)),
    }
