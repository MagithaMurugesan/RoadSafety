"""Safely import verified, non-demo hospital records into MongoDB."""

import argparse
import json
import math
import sys
from urllib.parse import urlparse

from config import Config
from database import DatabaseUnavailableError, MongoDatabase
from pymongo.errors import PyMongoError
from services.hospital_service import normalize_category


_HOSPITAL_FIELDS = (
    "hospital_id",
    "name",
    "address",
    "city",
    "category",
    "phone",
    "latitude",
    "longitude",
    "is_demo",
)
_INPUT_FIELDS = set(_HOSPITAL_FIELDS) | {"source_url"}


def prepare_hospital_documents(payload):
    """Validate an import file and return documents matching the DB schema."""
    if not isinstance(payload, dict) or not isinstance(payload.get("hospitals"), list):
        raise ValueError("The JSON root must contain a hospitals array.")
    if not payload["hospitals"]:
        raise ValueError("The hospitals array must not be empty.")

    documents = []
    hospital_ids = set()
    for index, record in enumerate(payload["hospitals"], start=1):
        label = "Hospital record {}".format(index)
        if not isinstance(record, dict):
            raise ValueError("{} must be a JSON object.".format(label))

        missing_fields = _INPUT_FIELDS - set(record)
        extra_fields = set(record) - _INPUT_FIELDS
        if missing_fields:
            raise ValueError(
                "{} is missing required fields: {}.".format(
                    label, ", ".join(sorted(missing_fields))
                )
            )
        if extra_fields:
            raise ValueError(
                "{} contains unsupported fields: {}.".format(
                    label, ", ".join(sorted(extra_fields))
                )
            )

        for field in ("hospital_id", "name", "address", "city", "phone"):
            if not isinstance(record[field], str) or not record[field].strip():
                raise ValueError(
                    "{} must include a non-empty {}.".format(label, field)
                )
        if record["hospital_id"] in hospital_ids:
            raise ValueError(
                "Duplicate hospital_id in import file: {}.".format(
                    record["hospital_id"]
                )
            )
        hospital_ids.add(record["hospital_id"])

        if normalize_category(record["category"]) is None:
            raise ValueError(
                "{} has an unsupported category.".format(label)
            )
        if record["is_demo"] is not False:
            raise ValueError(
                "{} must explicitly set is_demo to false.".format(label)
            )

        source_url = record["source_url"]
        parsed_source = urlparse(source_url) if isinstance(source_url, str) else None
        if (
            parsed_source is None
            or parsed_source.scheme != "https"
            or not parsed_source.netloc
            or parsed_source.username is not None
            or parsed_source.password is not None
        ):
            raise ValueError(
                "{} must include an HTTPS source_url without embedded credentials."
                .format(label)
            )

        latitude = record["latitude"]
        longitude = record["longitude"]
        if (
            isinstance(latitude, bool)
            or not isinstance(latitude, (int, float))
            or not math.isfinite(latitude)
            or not -90 <= latitude <= 90
        ):
            raise ValueError("{} has an invalid latitude.".format(label))
        if (
            isinstance(longitude, bool)
            or not isinstance(longitude, (int, float))
            or not math.isfinite(longitude)
            or not -180 <= longitude <= 180
        ):
            raise ValueError("{} has an invalid longitude.".format(label))

        category = normalize_category(record["category"])
        document = {field: record[field] for field in _HOSPITAL_FIELDS}
        document["category"] = category
        documents.append(document)

    return documents


def _database_config():
    return {
        "MONGODB_URI": Config.MONGODB_URI,
        "MONGODB_URI_SOURCE": Config.MONGODB_URI_SOURCE,
        "MONGODB_DATABASE": Config.MONGODB_DATABASE,
        "MONGODB_SERVER_SELECTION_TIMEOUT_MS": (
            Config.MONGODB_SERVER_SELECTION_TIMEOUT_MS
        ),
    }


def main(argv=None):
    parser = argparse.ArgumentParser(
        description=(
            "Validate verified hospital JSON; use --apply to insert records "
            "without replacing or deleting existing records."
        )
    )
    parser.add_argument("json_file", help="Path to the verified hospital JSON file")
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Connect to MongoDB and insert records after validation",
    )
    args = parser.parse_args(argv)

    try:
        with open(args.json_file, "r", encoding="utf-8") as data_file:
            documents = prepare_hospital_documents(json.load(data_file))
    except (OSError, ValueError) as error:
        parser.error(str(error))

    if not args.apply:
        print(
            "Validated {} hospital record(s). No database changes made. "
            "Review the source data, then rerun with --apply.".format(
                len(documents)
            )
        )
        return 0
    if not Config.MONGODB_URI:
        parser.error("MONGODB_URI is not configured in Backend/.env.")

    try:
        database_connection = MongoDatabase(_database_config())
        database = database_connection.get_database()
        collection = database.hospitals
        hospital_ids = [document["hospital_id"] for document in documents]
        existing_ids = {
            document["hospital_id"]
            for document in collection.find(
                {"hospital_id": {"$in": hospital_ids}},
                {"hospital_id": 1},
            )
        }
        if existing_ids:
            print(
                "Import aborted: {} hospital_id(s) already exist; no records "
                "were inserted.".format(len(existing_ids)),
                file=sys.stderr,
            )
            return 1

        result = collection.insert_many(documents, ordered=True)
    except DatabaseUnavailableError:
        print("Import aborted: MongoDB is unavailable.", file=sys.stderr)
        return 1
    except PyMongoError as error:
        print(
            "MongoDB import failed ({}). Check the server logs.".format(
                type(error).__name__
            ),
            file=sys.stderr,
        )
        return 1

    print("Inserted {} verified hospital record(s).".format(len(result.inserted_ids)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
