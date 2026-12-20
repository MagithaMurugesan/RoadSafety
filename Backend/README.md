# ResQLink Flask API — MongoDB setup

This phase adds MongoDB persistence to the existing Flask API. Hospital data remains clearly marked as demo data. Contacts, medical profiles, and SOS requests are stored in MongoDB; there is no SMS or emergency-service integration.

## Configure MongoDB

1. Install MongoDB Community locally, or create an Atlas cluster.
2. Copy `.env.example` to `.env` (a local-MongoDB `.env` is included for convenience).
3. Set `MONGODB_URI` to your local URI or private Atlas SRV URI and keep `MONGODB_DATABASE=resqlink_db`.
4. Generate a local API token:

   ```powershell
   .\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

   Put the generated value in `RESQLINK_API_TOKEN` in `.env`. Private contacts, SOS history, and medical-profile endpoints require `Authorization: Bearer <token>`. Do not put this token or the MongoDB URI in frontend JavaScript.

The configured token identifies one local demo owner (`RESQLINK_DEMO_USER_ID`). This is a prototype access gate, not a user-account or production authentication system.

To connect the static ResQLink website, open the SOS or Family Contacts page and enter the configured `RESQLINK_API_TOKEN` in its protected API connection form. The page keeps the token in the current tab's `sessionStorage` and sends it as a bearer header; it is not embedded in frontend source. Use this only with a trusted local frontend and never publish the token.

## Install and run (PowerShell)

From `Backend`:

```powershell
& 'C:\Users\KARTHI\AppData\Local\Programs\Python\Python312\python.exe' -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```

To run the database-mocked test suite:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

The API listens on `http://127.0.0.1:5000`. `GET /api/health` reports `503` and a database-unavailable status when MongoDB cannot be reached. Collections and indexes are initialized on the first successful database connection. Missing demo hospital IDs are inserted idempotently; existing records, including verified hospital records, are not updated or deleted by demo seeding.

## Verify saved documents

Open MongoDB Compass and connect using the same `MONGODB_URI`. After the first successful API request, inspect database `resqlink_db` and collections `users`, `hospitals`, `emergency_contacts`, `medical_profiles`, and `sos_alerts`. Hospital demo records are seeded on first connection. The other collections receive documents when their corresponding authorized POST requests are made. API responses intentionally omit MongoDB internal `_id` values, `user_id`, and other private storage fields.

The tests use `mongomock`, so they verify CRUD behavior and database-error handling without requiring a live MongoDB server or Atlas credentials. A live connection must be verified on a machine with a running local MongoDB instance or a configured Atlas URI.

## Import verified hospital records

Hospital responses include `demo_data` metadata. For list and search responses, it is `true` when the results contain at least one demo record; each hospital's `is_demo` field identifies that record individually. A detail response's `demo_data` value matches its hospital's `is_demo` value.

To add real hospital records, first verify their details against reliable provider or government sources. Do not use the illustrative demo records as real data. Prepare a JSON file with a top-level `hospitals` array. Each object must use the existing MongoDB hospital fields (`hospital_id`, `name`, `address`, `city`, `category`, `phone`, `latitude`, `longitude`, and `is_demo`), include `is_demo: false`, and include an HTTPS `source_url` for verification. Supported categories are `Trauma`, `Maternity`, `Snake Bite`, and `General`. The source URL is checked but is not stored in the hospital document.

Run a validation-only dry run from `Backend`:

```powershell
.\.venv\Scripts\python.exe .\import_hospitals.py C:\path\to\verified-hospitals.json
```

After reviewing the input file, explicitly apply it:

```powershell
.\.venv\Scripts\python.exe .\import_hospitals.py C:\path\to\verified-hospitals.json --apply
```

The importer uses the existing database initialization, refuses demo records and duplicate IDs, and only inserts—it never updates or deletes existing hospitals. It does not independently verify the source data; verify each record before applying it.
