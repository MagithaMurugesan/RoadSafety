"""Tests for validation of verified hospital import files."""

import unittest

from import_hospitals import prepare_hospital_documents


class PrepareHospitalDocumentsTests(unittest.TestCase):
    def setUp(self):
        self.payload = {
            "hospitals": [
                {
                    "hospital_id": "verified-unit-test-001",
                    "name": "Unit Test Hospital",
                    "address": "Unit Test Address",
                    "city": "Unit Test City",
                    "category": "general",
                    "phone": "0000000000",
                    "latitude": 10.0,
                    "longitude": 77.0,
                    "is_demo": False,
                    "source_url": "https://example.invalid/verified-source",
                }
            ]
        }

    def test_valid_record_maps_to_existing_database_schema(self):
        documents = prepare_hospital_documents(self.payload)
        self.assertEqual(
            documents,
            [
                {
                    "hospital_id": "verified-unit-test-001",
                    "name": "Unit Test Hospital",
                    "address": "Unit Test Address",
                    "city": "Unit Test City",
                    "category": "General",
                    "phone": "0000000000",
                    "latitude": 10.0,
                    "longitude": 77.0,
                    "is_demo": False,
                }
            ],
        )

    def test_demo_records_are_rejected(self):
        self.payload["hospitals"][0]["is_demo"] = True
        with self.assertRaisesRegex(ValueError, "is_demo to false"):
            prepare_hospital_documents(self.payload)

    def test_non_https_source_is_rejected(self):
        self.payload["hospitals"][0]["source_url"] = (
            "http://example.invalid/verified-source"
        )
        with self.assertRaisesRegex(ValueError, "HTTPS source_url"):
            prepare_hospital_documents(self.payload)

    def test_duplicate_ids_are_rejected(self):
        self.payload["hospitals"].append(dict(self.payload["hospitals"][0]))
        with self.assertRaisesRegex(ValueError, "Duplicate hospital_id"):
            prepare_hospital_documents(self.payload)


if __name__ == "__main__":
    unittest.main()
