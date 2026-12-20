"""MongoDB connection and schema initialization for the ResQLink API."""

import logging
import threading

from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.errors import (
    ConfigurationError,
    DuplicateKeyError,
    OperationFailure,
    PyMongoError,
    ServerSelectionTimeoutError,
)

from services.hospital_service import load_demo_hospital_documents


logger = logging.getLogger(__name__)

COLLECTION_NAMES = (
    "users",
    "hospitals",
    "emergency_contacts",
    "medical_profiles",
    "sos_alerts",
)


def _deployment_kind(uri):
    if uri.startswith("mongodb+srv://"):
        return "atlas_srv_or_remote_srv"
    if uri.startswith("mongodb://127.0.0.1") or uri.startswith(
        "mongodb://localhost"
    ):
        return "local"
    if uri.startswith("mongodb://"):
        return "remote_or_local_custom_host"
    return "missing_or_invalid"


def _diagnose_connection_error(error):
    """Return a safe diagnosis label; never return exception text or a URI."""
    message = str(error).casefold()

    if isinstance(error, OperationFailure) and error.code == 18:
        return "authentication_failed_check_database_username_and_password"
    if isinstance(error, ConfigurationError):
        if any(term in message for term in ("dns", "srv", "resolve", "name or service")):
            return "srv_dns_lookup_failed_check_dns_and_dnspython"
        return "invalid_mongodb_uri_or_connection_options"
    if any(term in message for term in ("winerror 10061", "connection refused")):
        return "connection_refused_check_that_mongodb_is_running_and_host_port_are_correct"
    if any(
        term in message
        for term in (
            "authentication failed",
            "auth failed",
            "bad auth",
            "code 18",
        )
    ):
        return "authentication_failed_check_database_username_and_password"
    if any(
        term in message
        for term in (
            "name resolution",
            "getaddrinfo",
            "nodename nor servname",
            "no such host",
            "dns",
        )
    ):
        return "dns_resolution_failed_check_hostname_and_dns"
    if "ssl" in message or "tls" in message:
        return "tls_handshake_failed_check_atlas_uri_and_system_clock"
    if isinstance(error, ServerSelectionTimeoutError):
        return "server_selection_timed_out_check_cluster_network_allowlist_and_availability"
    return "mongodb_operation_failed_check_server_logs_and_configuration"


class DatabaseUnavailableError(Exception):
    """Raised when MongoDB cannot be configured or reached."""


class MongoDatabase:
    """Lazily connect to MongoDB, create collections/indexes, and seed demos."""

    def __init__(self, config, mongo_client=None):
        self._uri = config.get("MONGODB_URI")
        self._uri_source = config.get("MONGODB_URI_SOURCE", "unknown")
        self._deployment = _deployment_kind(self._uri or "")
        self._database_name = config.get("MONGODB_DATABASE", "resqlink_db")
        self._timeout_ms = config.get("MONGODB_SERVER_SELECTION_TIMEOUT_MS", 15000)
        self._client = mongo_client
        self._database = None
        self._lock = threading.Lock()
        logger.info(
            "MongoDB configuration: uri_source=%s deployment=%s database=%s "
            "server_selection_timeout_ms=%s",
            self._uri_source,
            self._deployment,
            self._database_name,
            self._timeout_ms,
        )

    def get_database(self):
        if self._database is not None:
            return self._database

        with self._lock:
            if self._database is not None:
                return self._database
            if self._client is None and not self._uri:
                logger.error(
                    "MongoDB connection not configured: MONGODB_URI is empty "
                    "(source=%s). Add it to Backend/.env or the process environment.",
                    self._uri_source,
                )
                raise DatabaseUnavailableError("MongoDB connection is not configured.")

            client = self._client
            created_client = client is None
            try:
                if created_client:
                    client = MongoClient(
                        self._uri,
                        serverSelectionTimeoutMS=self._timeout_ms,
                        connectTimeoutMS=15000,
                        appname="ResQLink",
                    )
                client.admin.command("ping")
                database = client[self._database_name]
                self._initialize_schema(database)
            except PyMongoError as error:
                if created_client and client is not None:
                    client.close()
                logger.error(
                    "MongoDB connection or initialization failed: deployment=%s "
                    "database=%s timeout_ms=%s error_type=%s diagnosis=%s",
                    self._deployment,
                    self._database_name,
                    self._timeout_ms,
                    type(error).__name__,
                    _diagnose_connection_error(error),
                )
                raise DatabaseUnavailableError("MongoDB is unavailable.") from error

            self._client = client
            self._database = database
            return database

    def check_connection(self):
        database = self.get_database()
        try:
            self._client.admin.command("ping")
        except PyMongoError as error:
            self._database = None
            logger.error(
                "MongoDB health ping failed: deployment=%s database=%s "
                "error_type=%s diagnosis=%s",
                self._deployment,
                self._database_name,
                type(error).__name__,
                _diagnose_connection_error(error),
            )
            raise DatabaseUnavailableError("MongoDB is unavailable.") from error
        return database

    def _initialize_schema(self, database):
        existing_collections = set(database.list_collection_names())
        for collection_name in COLLECTION_NAMES:
            if collection_name not in existing_collections:
                database.create_collection(collection_name)

        database.users.create_index([("user_id", ASCENDING)], unique=True)
        database.users.create_index([("email", ASCENDING)], unique=True)

        database.hospitals.create_index([("hospital_id", ASCENDING)], unique=True)
        database.hospitals.create_index(
            [("city", ASCENDING), ("category", ASCENDING)]
        )
        database.hospitals.create_index(
            [("district", ASCENDING), ("city", ASCENDING)]
        )

        database.emergency_contacts.create_index(
            [("contact_id", ASCENDING)], unique=True
        )
        database.emergency_contacts.create_index(
            [("user_id", ASCENDING), ("phone_normalized", ASCENDING)],
            unique=True,
        )

        database.medical_profiles.create_index(
            [("profile_id", ASCENDING)], unique=True
        )
        database.medical_profiles.create_index(
            [("user_id", ASCENDING)], unique=True
        )

        database.sos_alerts.create_index([("sos_id", ASCENDING)], unique=True)
        database.sos_alerts.create_index(
            [("user_id", ASCENDING), ("created_at", DESCENDING)]
        )

        hospitals = database.hospitals
        inserted_count = 0
        for document in load_demo_hospital_documents():
            try:
                result = hospitals.update_one(
                    {"hospital_id": document["hospital_id"]},
                    {"$setOnInsert": document},
                    upsert=True,
                )
            except DuplicateKeyError:
                if hospitals.find_one({"hospital_id": document["hospital_id"]}) is None:
                    raise
            else:
                if result.upserted_id is not None:
                    inserted_count += 1
        if inserted_count:
            logger.info("Inserted %s missing demo hospital records.", inserted_count)
