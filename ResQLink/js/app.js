(function () {
  "use strict";
  var KEYS = { contacts: "resqlink.contacts", profile: "resqlink.medicalProfile", activity: "resqlink.activity", location: "resqlink.location", updated: "resqlink.updated" };
  var API_BASE_URL = "http://127.0.0.1:5000";
  var API_TOKEN_KEY = "resqlink.apiToken";
  function read(key, fallback) {
    try { var value = localStorage.getItem(key); return value ? JSON.parse(value) : fallback; }
    catch (error) { console.error("Could not read ResQLink browser data.", error); return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (error) { console.error("Could not save ResQLink browser data.", error); notify("Could not save data. Check browser storage settings.", "error"); return false; }
  }
  function notify(message, type) {
    var container = document.getElementById("toastContainer");
    if (!container) { window.alert(message); return; }
    var toast = document.createElement("div");
    toast.className = "toast align-items-center border-0 " + (type === "error" ? "text-bg-danger" : (type === "success" ? "text-bg-success" : "text-bg-dark"));
    toast.setAttribute("role", "status");
    toast.innerHTML = '<div class="d-flex"><div class="toast-body"></div><button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button></div>';
    toast.querySelector(".toast-body").textContent = message;
    container.appendChild(toast);
    if (window.bootstrap && window.bootstrap.Toast) {
      var instance = new window.bootstrap.Toast(toast, { delay: 3600 });
      toast.addEventListener("hidden.bs.toast", function () { toast.remove(); });
      instance.show();
    } else {
      toast.classList.add("show");
      window.setTimeout(function () { toast.remove(); }, 3600);
    }
  }
  function escapeHtml(text) {
    return String(text == null ? "" : text).replace(/[&<>"']/g, function (char) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
    });
  }
  function logActivity(label, icon, isAlert) {
    var rows = read(KEYS.activity, []);
    rows.unshift({ label: label, icon: icon, alert: !!isAlert, time: new Date().toISOString() });
    write(KEYS.activity, rows.slice(0, 5));
    renderActivity();
  }
  function renderActivity() {
    var root = document.getElementById("recentActivity");
    if (!root) return;
    var rows = read(KEYS.activity, []);
    if (!rows.length) {
      root.innerHTML = '<div class="activity-empty"><i class="bi bi-clock-history"></i><br>No activity yet. Try a demo feature to see it here.</div>';
      return;
    }
    root.innerHTML = rows.slice(0, 3).map(function (item) {
      var date = new Date(item.time);
      return '<div class="activity-row"><span class="activity-icon ' + (item.alert ? "activity-alert" : "") + '"><i class="bi ' + escapeHtml(item.icon || "bi-check2") + '"></i></span><div class="activity-copy"><strong>' + escapeHtml(item.label) + '</strong><small>' + (isNaN(date.getTime()) ? "Recently" : date.toLocaleString()) + '</small></div></div>';
    }).join("");
  }
  function requestLocation(success, failure) {
    if (!navigator.geolocation) { failure("Location is not supported by this browser."); return; }
    navigator.geolocation.getCurrentPosition(function (position) {
      var location = { latitude: position.coords.latitude, longitude: position.coords.longitude, savedAt: new Date().toISOString() };
      write(KEYS.location, location);
      success(location);
    }, function (error) {
      var message = error.code === 1 ? "Location permission was denied. You can still enter a location manually." : error.code === 2 ? "Your location is unavailable right now." : "Location request timed out. Please try again.";
      failure(message);
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  }
  function formatLocation(location) {
    return Number(location.latitude).toFixed(5) + ", " + Number(location.longitude).toFixed(5);
  }
  function getApiToken() {
    return window.sessionStorage.getItem(API_TOKEN_KEY) || "";
  }
  function storeApiToken(token) {
    window.sessionStorage.setItem(API_TOKEN_KEY, token);
  }
  function removeApiToken() {
    window.sessionStorage.removeItem(API_TOKEN_KEY);
  }
  function formatApiError(error) {
    var message = error && error.message ? error.message : "The API request failed.";
    return error && error.status ? message + " (HTTP " + error.status + ")" : message;
  }
  function apiRequest(path, options) {
    var requestOptions = Object.assign({}, options || {});
    var headers = Object.assign({}, requestOptions.headers || {});
    var token = getApiToken();
    if (!token) {
      var missingToken = new Error("Connect to the protected Flask API before continuing.");
      missingToken.status = 0;
      return Promise.reject(missingToken);
    }

    headers.Accept = "application/json";
    headers.Authorization = "Bearer " + token;
    if (requestOptions.body !== undefined && typeof requestOptions.body !== "string") {
      headers["Content-Type"] = "application/json";
      requestOptions.body = JSON.stringify(requestOptions.body);
    }
    requestOptions.headers = headers;

    return fetch(API_BASE_URL + path, requestOptions).then(function (response) {
      return response.text().then(function (text) {
        var body = {};
        if (text) {
          try {
            body = JSON.parse(text);
          } catch (parseError) {
            var unreadableResponse = new Error(
              "The Flask API returned an unreadable response (HTTP " + response.status + ")."
            );
            unreadableResponse.status = response.status;
            throw unreadableResponse;
          }
        }
        if (!response.ok) {
          var apiError = new Error(
            body && typeof body.error === "string"
              ? body.error
              : "The Flask API request failed (HTTP " + response.status + ")."
          );
          apiError.status = response.status;
          apiError.details = body && body.details ? body.details : null;
          throw apiError;
        }
        return { status: response.status, body: body };
      });
    });
  }
  function notifyApiAuthChange(connected) {
    window.dispatchEvent(new CustomEvent("resqlink:api-auth-change", {
      detail: { connected: connected }
    }));
  }
  function initApiAccess() {
    var form = document.getElementById("apiAccessForm");
    if (!form) return;
    var input = document.getElementById("apiAccessToken");
    var message = document.getElementById("apiAccessMessage");
    var panel = document.getElementById("apiAccessPanel");
    var disconnectButton = document.getElementById("apiDisconnectButton");
    var connectButton = form.querySelector("button[type=submit]");

    function setMessage(text, isError) {
      message.textContent = text;
      panel.classList.toggle("notice-red", isError);
      panel.classList.toggle("notice-blue", !isError);
    }
    function verifyToken() {
      connectButton.disabled = true;
      disconnectButton.disabled = true;
      setMessage("Verifying access with the Flask API…", false);
      return apiRequest(form.dataset.apiProbe, { method: "GET" }).then(function (result) {
        form.classList.add("d-none");
        disconnectButton.classList.remove("d-none");
        setMessage(
          "Connected to the protected API (HTTP " + result.status +
          "). The token stays in this tab. API acceptance does not send an emergency notification.",
          false
        );
        notifyApiAuthChange(true);
      }).catch(function (error) {
        if (error.status === 401) removeApiToken();
        form.classList.remove("d-none");
        disconnectButton.classList.add("d-none");
        setMessage(
          error.status === 401
            ? "The API rejected that token (HTTP 401). Check RESQLINK_API_TOKEN in Backend/.env and try again."
            : error.status === 503 && error.message === "Private API access is not configured"
              ? "Flask has no RESQLINK_API_TOKEN configured (HTTP 503). Configure it in Backend/.env and restart Flask."
              : formatApiError(error) + " Check that Flask and MongoDB are running.",
          true
        );
        notifyApiAuthChange(false);
      }).then(function () {
        connectButton.disabled = false;
        disconnectButton.disabled = false;
      });
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var token = input.value.trim();
      if (!token) {
        setMessage("Enter the backend API token to connect.", true);
        input.focus();
        return;
      }
      try {
        storeApiToken(token);
      } catch (error) {
        setMessage("The browser could not store the token for this tab: " + error.message, true);
        return;
      }
      input.value = "";
      verifyToken();
    });
    disconnectButton.addEventListener("click", function () {
      removeApiToken();
      form.classList.remove("d-none");
      disconnectButton.classList.add("d-none");
      setMessage(
        "Disconnected. Connect using RESQLINK_API_TOKEN from the local Backend/.env file.",
        false
      );
      notifyApiAuthChange(false);
    });

    if (getApiToken()) {
      verifyToken();
    } else {
      setMessage(
        "Connect using RESQLINK_API_TOKEN from the local Backend/.env file. The token is held in this tab only.",
        false
      );
    }
  }
  function initShell() {
    var menu = document.getElementById("menuToggle");
    var sidebar = document.getElementById("sidebar");
    if (menu && sidebar) menu.addEventListener("click", function () { sidebar.classList.toggle("open"); });
    document.addEventListener("click", function (event) {
      if (sidebar && sidebar.classList.contains("open") && !sidebar.contains(event.target) && menu && !menu.contains(event.target)) sidebar.classList.remove("open");
    });
    var locationButton = document.getElementById("locationButton");
    var locationLabel = document.getElementById("dashboardLocation");
    var savedLocation = read(KEYS.location, null);
    if (savedLocation && locationLabel) locationLabel.textContent = formatLocation(savedLocation);
    if (locationButton) locationButton.addEventListener("click", function () {
      locationButton.disabled = true;
      requestLocation(function (location) {
        if (locationLabel) locationLabel.textContent = formatLocation(location);
        locationButton.disabled = false;
        notify("Current location saved on this device.");
      }, function (message) { locationButton.disabled = false; notify(message, "error"); });
    });
    renderActivity();
    initApiAccess();
  }
  window.ResQLink = {
    keys: KEYS, read: read, write: write, notify: notify, escapeHtml: escapeHtml,
    logActivity: logActivity, requestLocation: requestLocation,
    formatLocation: formatLocation, renderActivity: renderActivity,
    apiRequest: apiRequest, formatApiError: formatApiError,
    hasApiToken: function () { return !!getApiToken(); }
  };
  document.addEventListener("DOMContentLoaded", initShell);
}());
