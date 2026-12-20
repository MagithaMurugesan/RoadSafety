"""Application entry point for the ResQLink demo API."""

import os

from flask import Flask, jsonify
from flask_cors import CORS
from pymongo.errors import PyMongoError

from config import Config
from database import DatabaseUnavailableError, MongoDatabase
from routes.contact_routes import contact_bp
from routes.hospital_routes import hospital_bp
from routes.medical_routes import medical_bp
from routes.sos_routes import sos_bp


def create_app(test_config=None, mongo_client=None):
    app = Flask(__name__)
    app.config.from_object(Config)
    if test_config:
        app.config.from_mapping(test_config)
    app.extensions["resqlink_database"] = MongoDatabase(
        app.config,
        mongo_client=mongo_client,
    )

    # Keep CORS limited to the local frontend origins and its JSON/auth headers.
    CORS(
        app,
        resources={
            r"/api/*": {
                "origins": app.config["CORS_ORIGINS"],
                "methods": ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
                "allow_headers": ["Content-Type", "Authorization"],
            }
        },
    )

    app.register_blueprint(hospital_bp, url_prefix="/api/hospitals")
    app.register_blueprint(sos_bp, url_prefix="/api/sos")
    app.register_blueprint(contact_bp, url_prefix="/api/contacts")
    app.register_blueprint(medical_bp, url_prefix="/api/medical-profile")

    @app.get("/api/health")
    def health():
        try:
            app.extensions["resqlink_database"].check_connection()
        except DatabaseUnavailableError:
            return (
                jsonify(
                    {
                        "status": "error",
                        "service": "ResQLink demo API",
                        "database": "unavailable",
                    }
                ),
                503,
            )
        return jsonify(
            {
                "status": "ok",
                "service": "ResQLink demo API",
                "database": "connected",
            }
        )

    @app.errorhandler(404)
    def not_found(_error):
        return jsonify({"error": "Resource not found"}), 404

    @app.errorhandler(405)
    def method_not_allowed(_error):
        return jsonify({"error": "Method not allowed"}), 405

    @app.errorhandler(413)
    def request_too_large(_error):
        return jsonify({"error": "Request body is too large"}), 413

    @app.errorhandler(500)
    def internal_error(error):
        app.logger.error("Unhandled API error: %s", error)
        return jsonify({"error": "Internal server error"}), 500

    @app.errorhandler(DatabaseUnavailableError)
    @app.errorhandler(PyMongoError)
    def database_error(error):
        # Never include MongoDB URIs or server details in API responses/logs.
        app.logger.error("Database request failed (%s).", type(error).__name__)
        return jsonify({"error": "Database unavailable"}), 503

    return app


app = create_app()


if __name__ == "__main__":
    app.run(
        host="127.0.0.1",
        port=int(os.getenv("PORT", "5000")),
        debug=app.config["DEBUG"],
    )
