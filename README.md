# ResQLink

ResQLink is a road-safety and emergency-preparedness prototype. It brings hospital search, emergency contacts, a medical profile, and an SOS request preview together in a browser-based interface.

> **Prototype notice:** ResQLink is not an emergency service. The SOS feature records a request in the API; it does not send SMS messages or contact emergency responders. Hospital listings may contain demo data. For a real emergency, contact your local emergency services and verify facility details directly.

## Features

- Search hospital listings and rank results by location.
- Browse the dashboard and use voice search where supported by the browser.
- Keep a medical profile, emergency contacts, and hospital details available in the frontend.
- Generate a QR code from the saved medical profile.
- Preview an SOS request with a 15-second cancellation window.
- Use the Flask API and MongoDB to store hospital data, contacts, medical profiles, and SOS requests.

## Project layout

- `ResQLink/` — static HTML, CSS, and JavaScript frontend.
- `Backend/` — Flask API, MongoDB integration, and tests.

## Run the frontend

Python is already required for the backend. In PowerShell, start a static web server:

```powershell
cd ResQLink
py -m http.server 8000
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). You can also open `ResQLink/index.html` directly, but serving the files locally is recommended.

## Run the backend

The backend is Python, not Node.js; start it with `app.py` rather than `node server.js`.

1. Install and start MongoDB locally, or prepare a MongoDB Atlas connection.
2. In a separate PowerShell window, from the project root:

   ```powershell
   cd Backend
   Copy-Item .env.example .env
   py -3.12 -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   ```

3. Edit `Backend/.env` and set `MONGODB_URI` to your MongoDB connection string. Generate a local API token:

   ```powershell
   .\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

   Set the result as `RESQLINK_API_TOKEN` in `.env`. Keep the token and database URI private; never put them in frontend code.

4. Start the API:

   ```powershell
   .\.venv\Scripts\python.exe app.py
   ```

   The API listens at `http://127.0.0.1:5000`. Check `http://127.0.0.1:5000/api/health` to verify its status. To connect protected features such as contacts and SOS, enter the API token in the connection form on the relevant frontend page.

For detailed database setup, data import guidance, and API behavior, see [Backend/README.md](Backend/README.md).

## Run backend tests

From `Backend`:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

The tests use `mongomock` and do not require a live MongoDB instance.
