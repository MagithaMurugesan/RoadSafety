"""Shared request and response helpers for API blueprints."""

import hmac

from flask import current_app, g, jsonify, request


def error_response(message, status_code=400, details=None):
    body = {"error": message}
    if details is not None:
        body["details"] = details
    return jsonify(body), status_code


def read_json_object():
    """Return a JSON object or a ready-to-return JSON error response."""
    if not request.is_json:
        return None, error_response("Content-Type must be application/json", 415)

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return None, error_response("Request body must be a JSON object", 400)
    return payload, None


def is_valid_phone(phone):
    if not isinstance(phone, str):
        return False
    digits = "".join(character for character in phone if character.isdigit())
    return 7 <= len(digits) <= 15


def require_api_token():
    """Protect endpoints containing private user data with a server-side token."""
    expected_token = current_app.config.get("API_ACCESS_TOKEN", "")
    if not expected_token:
        return error_response("Private API access is not configured", 503)

    authorization = request.headers.get("Authorization", "")
    scheme, separator, supplied_token = authorization.partition(" ")
    if (
        not separator
        or scheme.lower() != "bearer"
        or not hmac.compare_digest(supplied_token, expected_token)
    ):
        return error_response("A valid bearer token is required", 401)

    # This project has no account/login API yet; the configured token identifies
    # one local demo owner rather than an arbitrary user-supplied ID.
    g.resqlink_user_id = current_app.config.get("DEMO_USER_ID", "demo-user")
    return None


def authenticated_user_id():
    return g.resqlink_user_id
