(function () {
  "use strict";

  var apiUrl = "http://127.0.0.1:5000/api/hospitals";
  var geocodingUrl = "https://nominatim.openstreetmap.org/search";
  var minimumGeocodingInterval = 1100;
  var hospitals = [];
  var visibleHospitals = [];
  var userLocation = null;
  var locationScope = null;
  var lastGeocodingRequest = 0;
  var loaded = false;
  var map = null;
  var mapElement = document.getElementById("hospitalMap");
  var hospitalLayer = null;
  var hospitalMarkers = [];
  var userMarker = null;
  var hospitalIcon = null;
  var userIcon = null;
  var mapResizeObserver = null;
  var mapVisibilityObserver = null;
  var mapRefreshFrame = null;
  var storageKey = "resqlink.savedHospitals";

  var list = document.getElementById("hospitalList");
  var count = document.getElementById("hospitalCount");
  var resultsDescription = document.getElementById("resultsDescription");
  var locationForm = document.getElementById("locationSearchForm");
  var locationInput = document.getElementById("accidentLocation");
  var searchButton = document.getElementById("searchLocationButton");
  var currentLocationButton = document.getElementById("useCurrentLocationButton");
  var locationStatus = document.getElementById("locationStatus");
  var locationStatusText = locationStatus.querySelector("span");
  var mapStatus = document.getElementById("hospitalMapStatus");
  var mapLoading = document.getElementById("hospitalMapLoading");

  var loadingMessage = document.createElement("div");
  loadingMessage.className = "notice notice-blue hospital-api-status";
  loadingMessage.setAttribute("role", "status");
  loadingMessage.setAttribute("aria-live", "polite");
  loadingMessage.innerHTML = '<i class="bi bi-arrow-repeat"></i><span>Loading hospitals from the ResQLink API…</span>';

  var errorMessage = document.createElement("div");
  errorMessage.className = "notice notice-red hospital-api-error d-none";
  errorMessage.setAttribute("role", "alert");
  errorMessage.innerHTML = '<i class="bi bi-exclamation-circle-fill"></i><span>Hospital data could not be loaded.</span>';
  var retryButton = document.createElement("button");
  retryButton.type = "button";
  retryButton.className = "btn btn-outline-danger btn-sm ms-auto";
  retryButton.textContent = "Retry";
  errorMessage.appendChild(retryButton);

  var layout = document.querySelector(".hospital-layout");
  layout.parentNode.insertBefore(loadingMessage, layout);
  layout.parentNode.insertBefore(errorMessage, layout);

  function setLocationStatus(message, isError) {
    locationStatusText.textContent = message;
    locationStatus.classList.toggle("notice-red", isError);
    locationStatus.classList.toggle("notice-blue", !isError);
  }

  function haversineDistanceKm(from, to) {
    var radians = Math.PI / 180;
    var latitudeDifference = (to.latitude - from.latitude) * radians;
    var longitudeDifference = (to.longitude - from.longitude) * radians;
    var fromLatitude = from.latitude * radians;
    var toLatitude = to.latitude * radians;
    var a = Math.sin(latitudeDifference / 2) * Math.sin(latitudeDifference / 2) +
      Math.cos(fromLatitude) * Math.cos(toLatitude) *
      Math.sin(longitudeDifference / 2) * Math.sin(longitudeDifference / 2);
    var boundedA = Math.min(1, Math.max(0, a));
    return 6371 * 2 * Math.atan2(Math.sqrt(boundedA), Math.sqrt(1 - boundedA));
  }

  function normalizeLocationName(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/\bdistrict\b/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function uniqueLocationNames(values) {
    var seen = Object.create(null);
    return values.filter(function (value) {
      var key = normalizeLocationName(value);
      if (!key || seen[key]) return false;
      seen[key] = true;
      return true;
    });
  }

  function districtScope(name) {
    return { type: "district", name: name };
  }

  function cityScope(name) {
    var hospital = hospitals.find(function (record) {
      return normalizeLocationName(record.city) === normalizeLocationName(name);
    });
    return hospital
      ? { type: "city", name: hospital.city, district: hospital.district }
      : null;
  }

  function textContainsLocation(text, name) {
    var normalizedText = " " + normalizeLocationName(text) + " ";
    var normalizedName = " " + normalizeLocationName(name) + " ";
    return normalizedName.trim() !== "" && normalizedText.indexOf(normalizedName) !== -1;
  }

  function scopeFromText(text) {
    var normalizedText = normalizeLocationName(text);
    var districts = uniqueLocationNames(hospitals.map(function (hospital) {
      return hospital.district;
    }));
    var cities = uniqueLocationNames(hospitals.map(function (hospital) {
      return hospital.city;
    }));
    var district = districts.find(function (name) {
      return normalizeLocationName(name) === normalizedText;
    });
    if (district) return districtScope(district);
    var city = cities.find(function (name) {
      return normalizeLocationName(name) === normalizedText;
    });
    if (city) return cityScope(city);

    districts.sort(function (a, b) { return b.length - a.length; });
    district = districts.find(function (name) { return textContainsLocation(text, name); });
    if (district) return districtScope(district);
    cities.sort(function (a, b) { return b.length - a.length; });
    city = cities.find(function (name) { return textContainsLocation(text, name); });
    return city ? cityScope(city) : null;
  }

  function scopeFromAddress(address) {
    if (!address) return null;
    var districtFields = [
      address.state_district,
      address.district,
      address.county
    ];
    for (var i = 0; i < districtFields.length; i += 1) {
      var district = hospitals.find(function (hospital) {
        return normalizeLocationName(hospital.district) ===
          normalizeLocationName(districtFields[i]);
      });
      if (district) return districtScope(district.district);
    }

    var cityFields = [
      address.city,
      address.town,
      address.municipality,
      address.village,
      address.hamlet,
      address.suburb
    ];
    for (var j = 0; j < cityFields.length; j += 1) {
      var city = cityScope(cityFields[j]);
      if (city) return city;
    }
    return null;
  }

  function scopeMatchesResult(expectedScope, result) {
    if (!expectedScope) return true;
    var resultScope = scopeFromAddress(result.address);
    if (!resultScope) {
      return textContainsLocation(result.display_name, expectedScope.name);
    }
    if (expectedScope.type === "district") {
      return (
        normalizeLocationName(resultScope.name) ===
          normalizeLocationName(expectedScope.name) ||
        normalizeLocationName(resultScope.district) ===
          normalizeLocationName(expectedScope.name)
      );
    }
    if (resultScope.type === "city") {
      return normalizeLocationName(resultScope.name) ===
        normalizeLocationName(expectedScope.name);
    }
    return normalizeLocationName(resultScope.name) ===
        normalizeLocationName(expectedScope.district) &&
      textContainsLocation(result.display_name, expectedScope.name);
  }

  function isTamilNaduResult(result) {
    var address = result && result.address;
    var latitude = Number(result && result.lat);
    var longitude = Number(result && result.lon);
    return !!address &&
      String(address.country_code || "").toLowerCase() === "in" &&
      normalizeLocationName(address.country) === "india" &&
      normalizeLocationName(address.state) === "tamil nadu" &&
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      latitude >= 8 && latitude <= 13.7 &&
      longitude >= 76 && longitude <= 80.6;
  }

  function fitMapToMarkers() {
    if (!map) return;
    map.invalidateSize({ pan: false, debounceMoveend: true });
    var mapSize = map.getSize();
    if (mapSize.x < 1 || mapSize.y < 1) return;
    var markers = hospitalMarkers.slice();
    if (userMarker) markers.push(userMarker);
    if (!markers.length) return;
    if (markers.length === 1) {
      map.setView(markers[0].getLatLng(), 13);
    } else {
      map.fitBounds(window.L.featureGroup(markers).getBounds().pad(0.12), {
        maxZoom: 12
      });
    }
  }

  function refreshMapLayout() {
    if (!map || mapRefreshFrame !== null) return;
    mapRefreshFrame = window.requestAnimationFrame(function () {
      mapRefreshFrame = null;
      if (mapElement.getClientRects().length) fitMapToMarkers();
    });
  }

  function observeMapLayout() {
    if (window.ResizeObserver) {
      mapResizeObserver = new window.ResizeObserver(refreshMapLayout);
      mapResizeObserver.observe(mapElement);
    }
    if (window.IntersectionObserver) {
      mapVisibilityObserver = new window.IntersectionObserver(function (entries) {
        if (entries.some(function (entry) { return entry.isIntersecting; })) {
          refreshMapLayout();
        }
      });
      mapVisibilityObserver.observe(mapElement);
    }
    window.addEventListener("resize", refreshMapLayout, { passive: true });
    window.addEventListener("orientationchange", refreshMapLayout, { passive: true });
    window.addEventListener("load", refreshMapLayout, { once: true });
  }

  function updateHospitalMarkers(records) {
    if (!map || !hospitalLayer) return;
    hospitalLayer.clearLayers();
    hospitalMarkers = [];
    records.forEach(function (hospital) {
      var position = hospital.location;
      if (!position ||
          !Number.isFinite(position.latitude) ||
          !Number.isFinite(position.longitude) ||
          position.latitude < -90 || position.latitude > 90 ||
          position.longitude < -180 || position.longitude > 180) {
        return;
      }

      var phoneText = ResQLink.escapeHtml(hospital.phone);
      var phoneContent = hospital.isDemo
        ? "<br>Phone: " + phoneText + " (fictional placeholder)"
        : "<br>Phone: <a href=\"tel:" +
          ResQLink.escapeHtml(hospital.phone.replace(/[^+\d]/g, "")) +
          "\">" + phoneText + "</a>";
      var demoLabel = hospital.isDemo ? "<br><strong>DEMO DATA · FICTIONAL</strong>" : "";
      var popup = "<strong>" + ResQLink.escapeHtml(hospital.name) + "</strong>" +
        "<br>City: " + ResQLink.escapeHtml(hospital.city) +
        "<br>District: " + ResQLink.escapeHtml(hospital.district) +
        "<br>Category: " + ResQLink.escapeHtml(hospital.category) +
        "<br>Address: " + ResQLink.escapeHtml(hospital.address) +
        phoneContent + demoLabel;
      var marker = window.L.marker(
        [position.latitude, position.longitude],
        { title: hospital.name, icon: hospitalIcon }
      ).bindPopup(popup);
      marker.addTo(hospitalLayer);
      hospitalMarkers.push(marker);
    });

    mapStatus.textContent = "Showing " + hospitalMarkers.length +
      " hospital marker(s). Map bounds include the available hospital locations.";
    fitMapToMarkers();
  }

  function updateUserMarker() {
    if (!map || !userLocation) return;
    if (userMarker) map.removeLayer(userMarker);
    var userPopup = "<strong>" + ResQLink.escapeHtml(userLocation.label) + "</strong>" +
      "<br>Latitude: " + userLocation.latitude.toFixed(6) +
      "<br>Longitude: " + userLocation.longitude.toFixed(6);
    userMarker = window.L.marker(
      [userLocation.latitude, userLocation.longitude],
      { title: userLocation.label, icon: userIcon }
    ).addTo(map).bindPopup(userPopup);
    fitMapToMarkers();
  }

  function initializeMap() {
    if (!window.L) {
      mapLoading.classList.add("d-none");
      mapStatus.textContent = "The map library could not be loaded. Hospital cards are still available.";
      return;
    }
    map = window.L.map("hospitalMap").setView([11.2, 78.5], 7);
    observeMapLayout();
    hospitalIcon = window.L.divIcon({
      className: "resqlink-hospital-map-icon",
      html: '<span><i class="bi bi-hospital-fill"></i></span>',
      iconSize: [32, 38],
      iconAnchor: [16, 36],
      popupAnchor: [0, -34]
    });
    userIcon = window.L.divIcon({
      className: "resqlink-user-map-icon",
      html: '<span><i class="bi bi-geo-alt-fill"></i></span>',
      iconSize: [34, 34],
      iconAnchor: [17, 17],
      popupAnchor: [0, -16]
    });
    hospitalLayer = window.L.layerGroup().addTo(map);
    var tiles = window.L.tileLayer(
      "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>'
      }
    );
    tiles.on("load", function () { mapLoading.classList.add("d-none"); });
    tiles.on("tileerror", function () {
      mapLoading.classList.add("d-none");
      mapStatus.textContent = "OpenStreetMap tiles could not be loaded. Hospital cards remain available.";
    });
    tiles.addTo(map);
    updateHospitalMarkers(visibleHospitals);
    updateUserMarker();
  }

  function showMapLibraryError() {
    mapLoading.classList.add("d-none");
    mapStatus.textContent = "The map library could not be loaded. Hospital cards are still available.";
  }

  function loadLeafletScript() {
    if (window.L) {
      initializeMap();
      return;
    }
    var script = document.createElement("script");
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.onload = initializeMap;
    script.onerror = showMapLibraryError;
    document.head.appendChild(script);
  }

  function loadLeaflet() {
    var stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    stylesheet.onload = loadLeafletScript;
    stylesheet.onerror = showMapLibraryError;
    document.head.appendChild(stylesheet);
  }

  function getSaved() {
    return ResQLink.read(storageKey, []);
  }

  function saveOffline(hospital) {
    var saved = getSaved();
    if (saved.some(function (item) { return item.id === hospital.id; })) {
      ResQLink.notify("This hospital is already saved on this device.");
      return;
    }
    saved.push({
      id: hospital.id,
      name: hospital.name,
      address: hospital.address,
      phone: hospital.phone,
      city: hospital.city,
      district: hospital.district,
      category: hospital.category,
      is_demo: hospital.isDemo
    });
    if (ResQLink.write(storageKey, saved)) {
      localStorage.setItem(ResQLink.keys.updated, new Date().toISOString());
      ResQLink.notify("Hospital details saved on this device.");
      render();
    }
  }

  function hospitalFromApi(record) {
    if (!record || typeof record.id !== "string" ||
        typeof record.hospital_name !== "string" ||
        typeof record.city !== "string" ||
        typeof record.category !== "string" ||
        typeof record.address !== "string" ||
        typeof record.phone !== "string") {
      throw new Error("Hospital API returned an invalid record.");
    }
    return {
      id: record.id,
      name: record.hospital_name,
      city: record.city,
      district: typeof record.district === "string" && record.district
        ? record.district
        : record.city,
      category: record.category,
      address: record.address,
      phone: record.phone,
      location: record.location || null,
      isDemo: record.is_demo === true
    };
  }

  function showEmptyMessage(message, description) {
    list.innerHTML = "";
    var empty = document.createElement("div");
    empty.className = "empty-results";
    empty.innerHTML = '<i class="bi bi-hospital"></i><strong></strong><p>Hospital results will appear here when data is available.</p>';
    empty.querySelector("strong").textContent = message;
    empty.querySelector("p").textContent = description ||
      "Hospital results will appear here when data is available.";
    list.appendChild(empty);
  }

  function render() {
    if (!list || !loaded) return;
    var matchingHospitals = locationScope
      ? locationScope.type === "none"
        ? []
        : hospitals.filter(function (hospital) {
          return locationScope.type === "district"
            ? normalizeLocationName(hospital.district) ===
              normalizeLocationName(locationScope.name)
            : normalizeLocationName(hospital.city) ===
              normalizeLocationName(locationScope.name);
        })
      : hospitals;
    var results = matchingHospitals.map(function (hospital) {
      return {
        hospital: hospital,
        distanceKm: userLocation && hospital.location
          ? haversineDistanceKm(userLocation, hospital.location)
          : null
      };
    });
    results.sort(function (a, b) {
      if (a.distanceKm !== null && b.distanceKm !== null) {
        return a.distanceKm - b.distanceKm ||
          a.hospital.name.localeCompare(b.hospital.name);
      }
      if (a.distanceKm !== null) return -1;
      if (b.distanceKm !== null) return 1;
      return a.hospital.name.localeCompare(b.hospital.name);
    });
    count.textContent = results.length;
    visibleHospitals = results.map(function (item) { return item.hospital; });
    updateHospitalMarkers(visibleHospitals);

    if (!results.length) {
      if (locationScope) {
        resultsDescription.textContent =
          "No hospitals match the selected city or district in the available dataset.";
        showEmptyMessage(
          "No hospitals found in this district",
          "Try a nearby Tamil Nadu city or use your current location."
        );
      } else {
        resultsDescription.textContent = "No hospital records are available.";
        showEmptyMessage("No hospital records are available.");
      }
      return;
    }
    resultsDescription.textContent = locationScope
      ? "Showing hospitals in " + locationScope.name +
        (locationScope.type === "district" ? " District" : "") +
        ", sorted by distance from " + userLocation.label + "."
      : userLocation
        ? "Nearest available records first from " + userLocation.label +
        ". Dataset results may not represent actual nearby emergency facilities."
      : "All available records are shown. Choose a location to calculate distances and rank nearest first.";

    var savedIds = getSaved().map(function (item) { return item.id; });
    list.innerHTML = results.map(function (item) {
      var hospital = item.hospital;
      var saved = savedIds.indexOf(hospital.id) !== -1;
      var safeId = ResQLink.escapeHtml(hospital.id);
      var demoLabel = hospital.isDemo
        ? '<span class="badge text-bg-warning">DEMO DATA · FICTIONAL</span>'
        : "";
      var distanceLabel = item.distanceKm === null
        ? (userLocation ? "Distance unavailable" : "Choose a location to calculate")
        : item.distanceKm.toFixed(1) + " km away";
      var phoneDisplay = hospital.isDemo
        ? '<span class="hospital-api-phone"><i class="bi bi-telephone"></i> ' +
          ResQLink.escapeHtml(hospital.phone) + ' · demo only</span>'
        : '<a class="btn btn-outline-primary" href="tel:' +
          ResQLink.escapeHtml(hospital.phone.replace(/[^+\d]/g, "")) +
          '"><i class="bi bi-telephone"></i> ' +
          ResQLink.escapeHtml(hospital.phone) + '</a>';
      return '<div class="col-12"><article class="card hospital-api-card h-100">' +
        '<div class="card-body"><div class="hospital-api-heading"><div>' +
        '<h3 class="hospital-api-name">' + ResQLink.escapeHtml(hospital.name) + '</h3>' +
        '<p class="hospital-api-city"><i class="bi bi-geo-alt"></i> ' +
        ResQLink.escapeHtml(hospital.city) + ' · ' +
        ResQLink.escapeHtml(hospital.district) + ' District</p></div>' +
        '<div class="hospital-api-badges"><span class="badge text-bg-light">' +
        ResQLink.escapeHtml(hospital.category) + '</span>' + demoLabel +
        '</div></div><p class="hospital-api-address"><i class="bi bi-signpost-2"></i> ' +
        ResQLink.escapeHtml(hospital.address) + '</p><div class="hospital-distance-pill">' +
        '<i class="bi bi-signpost-split"></i><strong>' + distanceLabel +
        '</strong></div><div class="hospital-api-actions">' + phoneDisplay +
        '<button type="button" class="btn btn-outline-secondary save-hospital" ' +
        'data-hospital-id="' + safeId + '"' + (saved ? " disabled" : "") +
        '><i class="bi ' + (saved ? "bi-bookmark-check" : "bi-bookmark-plus") +
        '"></i> ' + (saved ? "Saved offline" : "Save offline") +
        '</button></div></div></article></div>';
    }).join("");

    Array.prototype.forEach.call(list.querySelectorAll(".save-hospital"), function (button) {
      button.addEventListener("click", function () {
        var hospital = hospitals.find(function (item) {
          return item.id === button.getAttribute("data-hospital-id");
        });
        if (hospital) saveOffline(hospital);
      });
    });
  }

  function loadHospitals() {
    loadingMessage.classList.remove("d-none");
    errorMessage.classList.add("d-none");
    list.innerHTML = "";
    count.textContent = "…";
    fetch(apiUrl, { headers: { Accept: "application/json" } })
      .then(function (response) {
        if (!response.ok) throw new Error("Hospital API returned HTTP " + response.status);
        return response.json();
      })
      .then(function (payload) {
        if (!payload || !Array.isArray(payload.hospitals)) {
          throw new Error("Hospital API response did not contain a hospitals array.");
        }
        hospitals = payload.hospitals.map(hospitalFromApi);
        var hasDemoData = payload.demo_data === true ||
          hospitals.some(function (hospital) { return hospital.isDemo; });
        document.querySelector(".map-demo-label").classList.toggle("d-none", !hasDemoData);
        loadingMessage.classList.add("d-none");
        loaded = true;
        render();
      })
      .catch(function (error) {
        console.error("Could not load hospitals from the Flask API.", error);
        loadingMessage.classList.add("d-none");
        errorMessage.querySelector("span").textContent =
          "Could not load hospitals from the Flask API. Check that the backend is running at " +
          apiUrl + ". (" + error.message + ")";
        errorMessage.classList.remove("d-none");
        list.innerHTML = "";
        count.textContent = "0";
        visibleHospitals = [];
        updateHospitalMarkers([]);
      });
  }

  function setSelectedLocation(latitude, longitude, label, scope) {
    userLocation = {
      latitude: latitude,
      longitude: longitude,
      label: label
    };
    locationScope = scope || null;
    setLocationStatus(
      "Selected location: " + label + " · " +
      latitude.toFixed(6) + ", " + longitude.toFixed(6) +
      ". Hospitals are ranked by straight-line distance." +
      (locationScope && locationScope.type !== "none"
        ? " Showing " + locationScope.name +
          (locationScope.type === "district" ? " District" : "") + " records."
        : ""),
      false
    );
    render();
    updateUserMarker();
    ResQLink.logActivity("Selected an accident search location", "bi-geo-alt", false);
  }

  function clearSelectedLocation() {
    userLocation = null;
    locationScope = null;
    if (map && userMarker) map.removeLayer(userMarker);
    userMarker = null;
    render();
  }

  function buildGeocodingQuery(place, scope) {
    var query = place.trim();
    var normalizedPlace = normalizeLocationName(query);
    if (scope && normalizedPlace === normalizeLocationName(scope.name)) {
      if (scope.type === "city" &&
          normalizeLocationName(scope.district) !== normalizeLocationName(scope.name)) {
        return scope.name + ", " + scope.district + " District, Tamil Nadu, India";
      }
      return scope.name + ", Tamil Nadu, India";
    }

    query = query.replace(/,?\s*india\s*$/i, "").trim();
    if (!/tamil\s+nadu/i.test(query)) {
      query += ", Tamil Nadu";
    }
    query += ", India";
    return query;
  }

  function geocodePlace(place) {
    var requestedScope = scopeFromText(place);
    var query = buildGeocodingQuery(place, requestedScope);
    var delay = minimumGeocodingInterval - (Date.now() - lastGeocodingRequest);
    var wait = delay > 0
      ? new Promise(function (resolve) { window.setTimeout(resolve, delay); })
      : Promise.resolve();
    return wait.then(function () {
      lastGeocodingRequest = Date.now();
      var params = new URLSearchParams({
        q: query,
        format: "jsonv2",
        addressdetails: "1",
        countrycodes: "in",
        viewbox: "76.0,13.7,80.6,8.0",
        bounded: "1",
        limit: "5",
        "accept-language": "en"
      });
      return fetch(geocodingUrl + "?" + params.toString(), {
        headers: { Accept: "application/json" }
      });
    }).then(function (response) {
      if (response.status === 429) {
        throw new Error("OpenStreetMap search is temporarily limited. Wait a moment or use your current location.");
      }
      if (!response.ok) {
        throw new Error("OpenStreetMap could not search this place (HTTP " +
          response.status + "). Try again or use your current location.");
      }
      return response.json();
    }).then(function (matches) {
      if (!Array.isArray(matches) || !matches.length) {
        throw new Error("No matching place found in Tamil Nadu, India. Add a city or nearby landmark, or use your current location.");
      }
      var verifiedMatches = matches.filter(function (match) {
        return isTamilNaduResult(match) &&
          scopeMatchesResult(requestedScope, match);
      });
      if (!verifiedMatches.length) {
        throw new Error(
          "OpenStreetMap did not return a verified Tamil Nadu location" +
          (requestedScope ? " for " + requestedScope.name : "") +
          ". Try a nearby landmark or use your current location."
        );
      }
      var selected = verifiedMatches[0];
      var latitude = Number(selected.lat);
      var longitude = Number(selected.lon);
      var selectedScope = requestedScope ||
        scopeFromAddress(selected.address) || { type: "none", name: "selected district" };
      return {
        latitude: latitude,
        longitude: longitude,
        label: selected.display_name || query,
        scope: selectedScope
      };
    });
  }

  function searchAccidentLocation(event) {
    event.preventDefault();
    var place = locationInput.value.trim();
    if (!place) {
      setLocationStatus("Enter an accident location, area or landmark to search.", true);
      locationInput.focus();
      return;
    }
    if (!loaded) {
      setLocationStatus("Hospital data is still loading. Wait a moment, then search again.", true);
      return;
    }
    searchButton.disabled = true;
    searchButton.innerHTML = '<span class="spinner-border spinner-border-sm me-1" aria-hidden="true"></span> Searching…';
    clearSelectedLocation();
    setLocationStatus(
      "Searching OpenStreetMap for “" + buildGeocodingQuery(place, scopeFromText(place)) + "”…",
      false
    );
    geocodePlace(place).then(function (location) {
      setSelectedLocation(
        location.latitude,
        location.longitude,
        location.label,
        location.scope
      );
    }).catch(function (error) {
      locationScope = { type: "none", name: "selected district" };
      render();
      var message = error && error.name === "TypeError"
        ? "Could not reach OpenStreetMap. Check your internet connection, try again, or use your current location."
        : error && error.name === "SyntaxError"
          ? "OpenStreetMap returned an unreadable location result. Try again or use your current location."
        : error.message ||
          "Location search failed. Check your connection, or use your current location.";
      setLocationStatus(message, true);
    }).then(function () {
      searchButton.disabled = false;
      searchButton.innerHTML = '<i class="bi bi-search"></i> Search Location';
    });
  }

  function useCurrentLocation() {
    currentLocationButton.disabled = true;
    currentLocationButton.innerHTML = '<span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span> Requesting location…';
    clearSelectedLocation();
    setLocationStatus("Requesting browser location permission. Allow access to continue.", false);
    ResQLink.requestLocation(function (location) {
      setSelectedLocation(
        Number(location.latitude),
        Number(location.longitude),
        "Your current location"
      );
      currentLocationButton.disabled = false;
      currentLocationButton.innerHTML = '<i class="bi bi-geo-alt-fill"></i> Use My Current Location';
    }, function (message) {
      var manualHint = message.toLocaleLowerCase().indexOf("denied") !== -1
        ? " Use Search Accident Location instead."
        : " You can use Search Accident Location instead.";
      setLocationStatus(message + manualHint, true);
      currentLocationButton.disabled = false;
      currentLocationButton.innerHTML = '<i class="bi bi-geo-alt-fill"></i> Use My Current Location';
    });
  }

  locationForm.addEventListener("submit", searchAccidentLocation);
  currentLocationButton.addEventListener("click", useCurrentLocation);
  retryButton.addEventListener("click", loadHospitals);
  loadLeaflet();
  loadHospitals();
}());
