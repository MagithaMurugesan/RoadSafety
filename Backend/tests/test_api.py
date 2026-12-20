"""MongoDB-backed API tests using an isolated in-memory MongoDB mock."""

import unittest
from collections import Counter
from unittest.mock import patch

import mongomock
from pymongo.errors import ServerSelectionTimeoutError

from app import create_app
from services.hospital_service import load_demo_hospital_documents


class ResQLinkApiTests(unittest.TestCase):
    def setUp(self):
        self.mongo_client = mongomock.MongoClient()
        self.app = create_app(
            {
                "TESTING": True,
                "MONGODB_URI": "mongodb://mocked-host:27017",
                "MONGODB_DATABASE": "resqlink_test_db",
                "API_ACCESS_TOKEN": "test-token",
                "DEMO_USER_ID": "test-user",
            },
            mongo_client=self.mongo_client,
        )
        self.client = self.app.test_client()
        self.auth = {"Authorization": "Bearer test-token"}
        self.database = self.app.extensions["resqlink_database"]

    def test_health_connection_and_cors(self):
        response = self.client.get("/api/health", headers={"Origin": "null"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["status"], "ok")
        self.assertEqual(response.get_json()["database"], "connected")
        self.assertEqual(response.headers.get("Access-Control-Allow-Origin"), "null")

        preflight = self.client.options(
            "/api/medical-profile",
            headers={
                "Origin": "http://127.0.0.1:8000",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization",
            },
        )
        self.assertIn(
            "authorization",
            preflight.headers.get("Access-Control-Allow-Headers", "").lower(),
        )

    def test_database_collections_indexes_and_hospital_seeding(self):
        self.client.get("/api/hospitals")
        database = self.database.get_database()
        self.assertEqual(
            set(database.list_collection_names()),
            {
                "users",
                "hospitals",
                "emergency_contacts",
                "medical_profiles",
                "sos_alerts",
            },
        )
        self.assertEqual(database.hospitals.count_documents({}), 55)
        self.assertTrue(
            database.hospitals.index_information()["hospital_id_1"]["unique"]
        )
        self.assertTrue(
            all(
                hospital["is_demo"]
                for hospital in database.hospitals.find({})
            )
        )

    def test_hospital_list_detail_search_and_category_filter(self):
        response = self.client.get("/api/hospitals")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.get_json()["demo_data"])
        self.assertEqual(response.get_json()["count"], 55)
        self.assertTrue(
            all(hospital["is_demo"] for hospital in response.get_json()["hospitals"])
        )

        filtered = self.client.get("/api/hospitals?category=trauma")
        self.assertEqual(filtered.status_code, 200)
        self.assertTrue(
            all(
                item["category"] == "Trauma"
                for item in filtered.get_json()["hospitals"]
            )
        )

        search = self.client.get("/api/hospitals/search?city=Salem")
        self.assertEqual(search.status_code, 200)
        self.assertTrue(search.get_json()["demo_data"])
        self.assertEqual(search.get_json()["count"], 5)
        self.assertTrue(
            all(hospital["is_demo"] for hospital in search.get_json()["hospitals"])
        )

        district_search = self.client.get("/api/hospitals?district=Kanyakumari")
        self.assertEqual(district_search.status_code, 200)
        self.assertEqual(district_search.get_json()["count"], 3)
        self.assertTrue(
            all(
                hospital["district"] == "Kanyakumari"
                for hospital in district_search.get_json()["hospitals"]
            )
        )

        hospital_id = response.get_json()["hospitals"][0]["id"]
        detail = self.client.get("/api/hospitals/" + hospital_id)
        self.assertEqual(detail.status_code, 200)
        self.assertTrue(detail.get_json()["demo_data"])
        self.assertTrue(detail.get_json()["hospital"]["is_demo"])
        self.assertEqual(
            self.client.get("/api/hospitals/not-real").status_code,
            404,
        )

    def test_demo_dataset_has_exact_additions_and_requested_distribution(self):
        records = load_demo_hospital_documents()
        additions = [
            record for record in records
            if record["hospital_id"].startswith("demo-tn-")
        ]
        self.assertEqual(len(records), 55)
        self.assertEqual(len(additions), 50)
        self.assertEqual(
            len({record["hospital_id"] for record in records}),
            55,
        )
        self.assertEqual(
            Counter(record["district"] for record in additions),
            {
                "Salem": 5,
                "Coimbatore": 5,
                "Erode": 4,
                "Madurai": 5,
                "Tiruchirappalli": 5,
                "Chennai": 5,
                "Tiruppur": 3,
                "Namakkal": 3,
                "Dharmapuri": 3,
                "Thanjavur": 3,
                "Dindigul": 3,
                "Vellore": 3,
                "Kanyakumari": 3,
            },
        )
        self.assertTrue(all(record["is_demo"] for record in records))
        self.assertTrue(all(record["name"].startswith("Demo") for record in records))
        self.assertTrue(all(record["phone"].startswith("+91-00000-") for record in records))

    def test_incremental_demo_seed_is_idempotent_and_preserves_verified_records(self):
        collection = self.mongo_client["resqlink_test_db"]["hospitals"]
        verified = {
            "hospital_id": "verified-existing-001",
            "name": "Verified Facility",
            "address": "Verified address",
            "city": "Test City",
            "category": "General",
            "phone": "+91-1234567890",
            "latitude": 10.0,
            "longitude": 77.0,
            "is_demo": False,
            "source_url": "https://example.test/verified",
        }
        collection.insert_one(dict(verified))

        database = self.database.get_database()
        self.assertEqual(collection.count_documents({}), 56)
        self.database._initialize_schema(database)
        self.assertEqual(collection.count_documents({}), 56)
        stored = collection.find_one({"hospital_id": verified["hospital_id"]})
        self.assertEqual(
            {key: stored[key] for key in verified},
            verified,
        )

    def test_hospital_metadata_identifies_real_and_mixed_records(self):
        self.client.get("/api/hospitals")
        real_hospital = {
            "hospital_id": "test-real-coimbatore-001",
            "name": "Unit Test Hospital",
            "address": "Unit Test Address",
            "city": "Verified City",
            "category": "General",
            "phone": "0000000000",
            "latitude": 10.0,
            "longitude": 77.0,
            "is_demo": False,
        }
        self.database.get_database().hospitals.insert_one(real_hospital)

        mixed = self.client.get("/api/hospitals")
        self.assertTrue(mixed.get_json()["demo_data"])
        flags = {
            hospital["id"]: hospital["is_demo"]
            for hospital in mixed.get_json()["hospitals"]
        }
        self.assertTrue(flags["demo-salem-trauma-001"])
        self.assertFalse(flags[real_hospital["hospital_id"]])

        real_search = self.client.get("/api/hospitals/search?city=Verified%20City")
        self.assertEqual(real_search.status_code, 200)
        self.assertFalse(real_search.get_json()["demo_data"])
        self.assertEqual(len(real_search.get_json()["hospitals"]), 1)
        self.assertFalse(real_search.get_json()["hospitals"][0]["is_demo"])

        real_detail = self.client.get(
            "/api/hospitals/" + real_hospital["hospital_id"]
        )
        self.assertEqual(real_detail.status_code, 200)
        self.assertFalse(real_detail.get_json()["demo_data"])
        self.assertFalse(real_detail.get_json()["hospital"]["is_demo"])

        self.database.get_database().hospitals.delete_many({})
        empty_list = self.client.get("/api/hospitals")
        self.assertEqual(empty_list.status_code, 200)
        self.assertFalse(empty_list.get_json()["demo_data"])
        self.assertEqual(empty_list.get_json()["count"], 0)

    def test_hospital_validation(self):
        self.assertEqual(
            self.client.get("/api/hospitals?category=Unknown").status_code,
            400,
        )
        self.assertEqual(
            self.client.get("/api/hospitals/search").status_code,
            400,
        )

    def test_sos_insert_retrieval_and_validation(self):
        body = {
            "name": "Demo User",
            "latitude": 11.6643,
            "longitude": 78.146,
            "emergency_details": "Vehicle collision; conscious",
        }
        response = self.client.post("/api/sos", json=body, headers=self.auth)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.get_json()["status"], "Received")
        self.assertTrue(response.get_json()["demo"])
        self.assertNotEqual(response.get_json()["sos_id"], "")
        self.assertIn("No SMS or emergency alert was sent", response.get_json()["message"])

        alerts = self.client.get("/api/sos", headers=self.auth)
        self.assertEqual(alerts.status_code, 200)
        self.assertEqual(alerts.get_json()["count"], 1)
        self.assertEqual(
            alerts.get_json()["alerts"][0]["emergency_details"],
            body["emergency_details"],
        )
        self.assertNotIn("user_id", alerts.get_json()["alerts"][0])

        invalid = dict(body, latitude=91)
        self.assertEqual(
            self.client.post("/api/sos", json=invalid, headers=self.auth).status_code,
            400,
        )

    def test_contact_create_read_update_delete_and_duplicate_handling(self):
        body = {"name": "Demo Contact", "phone": "+91 98765 43210"}
        created = self.client.post(
            "/api/contacts",
            json=body,
            headers=self.auth,
        )
        self.assertEqual(created.status_code, 201)
        contact = created.get_json()["contact"]
        contact_id = contact["id"]

        self.assertEqual(
            self.client.get("/api/contacts", headers=self.auth).get_json()["count"],
            1,
        )
        duplicate = self.client.post(
            "/api/contacts",
            json={"name": "Duplicate", "phone": "+91 9876543210"},
            headers=self.auth,
        )
        self.assertEqual(duplicate.status_code, 409)

        updated = self.client.put(
            "/api/contacts/" + contact_id,
            json={"name": "Updated Contact", "phone": "9876543211"},
            headers=self.auth,
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.get_json()["contact"]["name"], "Updated Contact")

        deleted = self.client.delete(
            "/api/contacts/" + contact_id,
            headers=self.auth,
        )
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(
            self.client.get("/api/contacts", headers=self.auth).get_json()["count"],
            0,
        )
        self.assertEqual(
            self.client.delete("/api/contacts/not-real", headers=self.auth).status_code,
            404,
        )

    def test_contact_validation_and_authorization(self):
        invalid = self.client.post(
            "/api/contacts",
            json={"name": "", "phone": "123"},
            headers=self.auth,
        )
        self.assertEqual(invalid.status_code, 400)
        self.assertEqual(self.client.get("/api/contacts").status_code, 401)

    def test_private_api_disabled_without_configured_token(self):
        test_app = create_app(
            {
                "TESTING": True,
                "MONGODB_URI": "mongodb://mocked-host:27017",
                "MONGODB_DATABASE": "resqlink_test_db",
                "API_ACCESS_TOKEN": "",
            },
            mongo_client=mongomock.MongoClient(),
        )
        response = test_app.test_client().get("/api/medical-profile")
        self.assertEqual(response.status_code, 503)
        self.assertIn("not configured", response.get_json()["error"])

    def test_medical_profile_insert_retrieval_update_and_validation(self):
        profile = {
            "name": "Demo Patient",
            "blood_group": "O+",
            "allergies": "None known",
            "medical_conditions": "",
            "emergency_contact": "9876543210",
        }
        created = self.client.post(
            "/api/medical-profile",
            json=profile,
            headers=self.auth,
        )
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.get_json()["profile"]["blood_group"], "O+")

        read = self.client.get("/api/medical-profile", headers=self.auth)
        self.assertEqual(read.status_code, 200)
        self.assertEqual(read.get_json()["profile"]["name"], "Demo Patient")
        self.assertNotIn("user_id", read.get_json()["profile"])

        updated_profile = dict(profile, allergies="Penicillin")
        self.client.post(
            "/api/medical-profile",
            json=updated_profile,
            headers=self.auth,
        )
        self.assertEqual(
            self.database.get_database().medical_profiles.count_documents({}),
            1,
        )
        self.assertEqual(
            self.client.get(
                "/api/medical-profile",
                headers=self.auth,
            ).get_json()["profile"]["allergies"],
            "Penicillin",
        )

        invalid = dict(profile, emergency_contact="123")
        self.assertEqual(
            self.client.post(
                "/api/medical-profile",
                json=invalid,
                headers=self.auth,
            ).status_code,
            400,
        )
        self.assertEqual(self.client.get("/api/medical-profile").status_code, 401)

    def test_database_connection_failure_returns_service_unavailable(self):
        test_app = create_app(
            {
                "TESTING": True,
                "MONGODB_URI": "mongodb://unreachable:27017",
                "MONGODB_DATABASE": "resqlink_test_db",
                "MONGODB_SERVER_SELECTION_TIMEOUT_MS": 10,
                "API_ACCESS_TOKEN": "test-token",
            }
        )
        with self.assertLogs("database", level="ERROR") as diagnostic_logs:
            with patch(
                "database.MongoClient",
                side_effect=ServerSelectionTimeoutError(
                    "mongodb://demo-user:do-not-log-this@127.0.0.1:27017 "
                    "[WinError 10061] connection refused"
                ),
            ):
                response = test_app.test_client().get("/api/hospitals")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.get_json()["error"], "Database unavailable")
        diagnostic_text = "\n".join(diagnostic_logs.output)
        self.assertIn("connection_refused", diagnostic_text)
        self.assertNotIn("do-not-log-this", diagnostic_text)
        self.assertNotIn("mongodb://", diagnostic_text)


if __name__ == "__main__":
    unittest.main()
