(function () {
  "use strict";

  var startButton = document.getElementById("sosButton");
  var cancelButton = document.getElementById("cancelSosButton");
  var countdownWrap = document.getElementById("countdownWrap");
  var countdownValue = document.getElementById("countdownValue");
  var countdownLabel = countdownWrap.querySelector("small");
  var statusText = document.getElementById("sosStatusText");
  var statusBar = document.getElementById("sosStatusBar");
  var prompt = document.getElementById("sosPrompt");
  var description = document.getElementById("sosDescription");
  var gpsStatus = document.getElementById("gpsStatus");
  var apiStatus = document.getElementById("sosApiStatus");
  var apiStatusText = document.getElementById("sosApiStatusText");
  var apiConnectLink = document.getElementById("sosApiConnectLink");
  var submissionDetails = document.getElementById("sosSubmissionDetails");
  var submissionDetailsText = document.getElementById("sosSubmissionDetailsText");
  var timer = null;
  var deadline = 0;
  var remaining = 15;
  var submitting = false;
  var alertPreview = document.getElementById("alertPreviewText");
  var alertTime = document.getElementById("alertPreviewTime");
  var contactsRoot = document.getElementById("sosContacts");

  function setApiStatus(message, isError, needsConnection) {
    apiStatusText.textContent = message;
    apiStatus.classList.toggle("notice-red", isError);
    apiStatus.classList.toggle("notice-blue", !isError);
    apiConnectLink.classList.toggle("d-none", !needsConnection);
  }

  function setSosStatus(message) {
    statusText.textContent = message;
    statusBar.classList.toggle("d-none", !message);
  }

  function updatePreview(location, timestamp) {
    var timeLabel = timestamp ? new Date(timestamp).toLocaleString() : new Date().toLocaleString();
    alertPreview.textContent =
      "ResQLink API demo request" +
      (location ? " at " + location : "") +
      ". No emergency notification will be sent.";
    alertTime.textContent = "Request preview updated " + timeLabel;
  }

  function captureCurrentLocation() {
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) {
        var unsupported = new Error("GPS location is not supported by this browser.");
        gpsStatus.textContent = unsupported.message;
        reject(unsupported);
        return;
      }
      navigator.geolocation.getCurrentPosition(function (position) {
        var latitude = position.coords.latitude;
        var longitude = position.coords.longitude;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
            latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
          var invalidLocation = new Error("The browser returned invalid GPS coordinates.");
          gpsStatus.textContent = invalidLocation.message;
          reject(invalidLocation);
          return;
        }
        var capturedAt = new Date().toISOString();
        var location = {
          latitude: latitude,
          longitude: longitude,
          savedAt: capturedAt
        };
        ResQLink.write(ResQLink.keys.location, location);
        gpsStatus.textContent =
          "Current GPS coordinates: " + ResQLink.formatLocation(location) +
          " · captured " + new Date(capturedAt).toLocaleString();
        updatePreview(ResQLink.formatLocation(location), capturedAt);
        resolve({ latitude: latitude, longitude: longitude, capturedAt: capturedAt });
      }, function (error) {
        var message = error && error.code === 1
          ? "Location permission was denied. No SOS request was submitted."
          : error && error.code === 2
            ? "Your GPS location is unavailable. No SOS request was submitted."
            : error && error.code === 3
              ? "GPS location timed out. No SOS request was submitted."
              : "Could not capture your GPS location. No SOS request was submitted.";
        gpsStatus.textContent = message;
        reject(new Error(message));
      }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
    });
  }

  function renderContacts(message) {
    if (!ResQLink.hasApiToken()) {
      contactsRoot.innerHTML =
        '<div class="no-contacts">Connect to the protected API to load contacts. <a class="text-link" href="contacts.html">Manage contacts</a></div>';
      return;
    }
    if (message) {
      contactsRoot.innerHTML = '<div class="no-contacts"></div>';
      contactsRoot.querySelector(".no-contacts").textContent = message;
      return;
    }
    contactsRoot.innerHTML =
      '<div class="no-contacts">Loading contacts from the Flask API…</div>';
  }

  function loadContacts() {
    if (!ResQLink.hasApiToken()) {
      renderContacts();
      return;
    }
    renderContacts("Loading contacts from the Flask API…");
    ResQLink.apiRequest("/api/contacts", { method: "GET" }).then(function (result) {
      if (!result.body || !Array.isArray(result.body.contacts)) {
        throw new Error("The Flask API response did not contain a contacts list.");
      }
      var contacts = result.body.contacts;
      if (!contacts.length) {
        contactsRoot.innerHTML =
          '<div class="no-contacts">No registered API contacts yet. <a class="text-link" href="contacts.html">Add a contact</a></div>';
        return;
      }
      contactsRoot.innerHTML = contacts.slice(0, 3).map(function (contact) {
        if (!contact || typeof contact.id !== "string" ||
            typeof contact.name !== "string" || typeof contact.phone !== "string") {
          throw new Error("The Flask API returned an invalid contact record.");
        }
        var safeName = ResQLink.escapeHtml(contact.name);
        var phoneHref = contact.phone.replace(/[^\d+]/g, "");
        var initial = ResQLink.escapeHtml(contact.name.trim().charAt(0).toUpperCase());
        return '<div class="compact-contact"><span class="contact-avatar">' + initial +
          '</span><span class="compact-contact-info"><strong>' + safeName +
          '</strong><small>Emergency contact</small></span><a class="contact-phone-link" href="tel:' +
          ResQLink.escapeHtml(phoneHref) + '" aria-label="Call ' + safeName +
          '"><i class="bi bi-telephone"></i></a></div>';
      }).join("");
    }).catch(function (error) {
      renderContacts("Could not load API contacts: " + error.message);
    });
  }

  function cancelCountdown() {
    if (timer === null || submitting) return;
    window.clearInterval(timer);
    timer = null;
    startButton.disabled = false;
    startButton.querySelector("small").textContent = "START AGAIN";
    cancelButton.classList.add("d-none");
    countdownWrap.classList.add("d-none");
    setSosStatus("SOS cancelled");
    prompt.textContent = "SOS cancelled";
    description.textContent = "No SOS request was submitted and no notification was sent.";
    setApiStatus("Countdown cancelled. No SOS API request was submitted.", false);
    ResQLink.notify("SOS cancelled. No API request was submitted.");
    ResQLink.logActivity("Cancelled SOS countdown", "bi-x-circle", false);
  }

  function finishCountdown() {
    if (submitting) return;
    submitting = true;
    timer = null;
    cancelButton.classList.add("d-none");
    countdownValue.textContent = "0";
    countdownLabel.textContent = "Preparing API request";
    setSosStatus("Cancellation window ended");
    prompt.textContent = "Capturing your location";
    description.textContent = "The API request will be sent only after GPS coordinates are captured.";
    setApiStatus("Countdown ended. Requesting current GPS coordinates…", false);

    var attemptTime = new Date().toISOString();
    captureCurrentLocation().then(function (location) {
      var locationLabel = location.latitude.toFixed(6) + ", " + location.longitude.toFixed(6);
      var payload = {
        name: "ResQLink User",
        latitude: location.latitude,
        longitude: location.longitude,
        emergency_details: "Emergency assistance requested."
      };
      var capturedLabel = new Date(location.capturedAt).toLocaleString();
      submissionDetailsText.textContent =
        "Location: " + locationLabel + ". Captured at " + capturedLabel +
        "; submission attempted at " + new Date(attemptTime).toLocaleString() + ".";
      submissionDetails.classList.remove("d-none");
      prompt.textContent = "Submitting to the Flask API";
      description.textContent = "This creates an API record only; it does not dispatch emergency help.";
      countdownLabel.textContent = "Submitting";
      setApiStatus("Sending the SOS request to the protected Flask API…", false);
      return ResQLink.apiRequest("/api/sos", {
        method: "POST",
        body: payload
      }).then(function (result) {
        if (!result.body || typeof result.body.sos_id !== "string" ||
            typeof result.body.status !== "string") {
          throw new Error("The API did not return an SOS request identifier and status.");
        }
        var message = typeof result.body.message === "string"
          ? result.body.message
          : "No emergency notification was sent.";
        setSosStatus("SOS API request accepted");
        prompt.textContent = "Demo request recorded by the API";
        description.textContent = "No emergency service, SMS, WhatsApp message, or contact was notified.";
        submissionDetailsText.textContent +=
          " API HTTP " + result.status + " · status: " + result.body.status +
          " · request ID: " + result.body.sos_id + ". " + message;
        setApiStatus(
          "SOS request accepted by the Flask API (HTTP " + result.status +
          ", " + result.body.status + "). No emergency notification was sent.",
          false
        );
        ResQLink.notify("SOS request recorded by the API only; no notification was sent.");
        ResQLink.logActivity("SOS API request accepted — no notification sent", "bi-broadcast-pin", true);
      });
    }).catch(function (error) {
      setSosStatus("SOS request not confirmed");
      prompt.textContent = "No emergency notification sent";
      description.textContent = "The API submission failed or GPS could not be captured. Review the status below.";
      var errorTime = new Date().toLocaleString();
      submissionDetailsText.textContent += submissionDetailsText.textContent
        ? " Failure reported at " + errorTime + "."
        : "Attempt time: " + new Date(attemptTime).toLocaleString() +
          ". GPS or API request failed: " + error.message;
      submissionDetails.classList.remove("d-none");
      var apiError = ResQLink.formatApiError(error);
      setApiStatus("SOS API submission failed: " + apiError + " No notification was sent.", true, error.status === 401);
      ResQLink.notify("SOS API submission failed: " + apiError + ". No notification was sent.", "error");
    }).then(function () {
      submitting = false;
      startButton.disabled = false;
      startButton.querySelector("small").textContent = "START AGAIN";
      countdownWrap.classList.add("d-none");
    });
  }

  function tickCountdown() {
    remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    countdownValue.textContent = remaining;
    if (remaining === 0) {
      window.clearInterval(timer);
      finishCountdown();
    }
  }

  function startCountdown() {
    if (timer !== null || submitting) return;
    if (!ResQLink.hasApiToken()) {
      setApiStatus(
        "This tab is not connected to the protected API. Connect on Family Contacts, then return here.",
        true,
        true
      );
      apiConnectLink.focus();
      return;
    }

    remaining = 15;
    deadline = Date.now() + 15000;
    updatePreview("", new Date().toISOString());
    countdownValue.textContent = remaining;
    countdownLabel.textContent = "seconds to cancel";
    startButton.disabled = true;
    startButton.querySelector("small").textContent = "COUNTDOWN ACTIVE";
    cancelButton.classList.remove("d-none");
    countdownWrap.classList.remove("d-none");
    setSosStatus("SOS cancellation countdown active");
    prompt.textContent = "SOS request pending";
    description.textContent = "Cancel within 15 seconds to prevent the API request.";
    setApiStatus("15-second cancellation window active. No request has been submitted yet.", false);
    submissionDetails.classList.add("d-none");
    ResQLink.logActivity("Started 15-second SOS cancellation countdown", "bi-broadcast-pin", true);
    timer = window.setInterval(tickCountdown, 250);
  }

  document.getElementById("getGpsButton").addEventListener("click", function (event) {
    if (timer !== null || submitting) return;
    var button = event.currentTarget;
    button.disabled = true;
    gpsStatus.textContent = "Requesting current GPS location…";
    captureCurrentLocation().then(function () {
      ResQLink.notify("Current GPS coordinates captured on this device.");
    }).catch(function (error) {
      gpsStatus.textContent = error.message;
      ResQLink.notify(error.message, "error");
    }).then(function () {
      button.disabled = false;
    });
  });
  startButton.addEventListener("click", startCountdown);
  cancelButton.addEventListener("click", cancelCountdown);
  var savedLocation = ResQLink.read(ResQLink.keys.location, null);
  if (savedLocation && Number.isFinite(Number(savedLocation.latitude)) &&
      Number.isFinite(Number(savedLocation.longitude))) {
    gpsStatus.textContent =
      "Last saved coordinates: " + ResQLink.formatLocation(savedLocation) +
      (savedLocation.savedAt
        ? " · captured " + new Date(savedLocation.savedAt).toLocaleString()
        : "");
  }
  updatePreview("", "");
  renderContacts();
  if (ResQLink.hasApiToken()) loadContacts();
}());
