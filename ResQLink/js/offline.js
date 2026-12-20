(function () {
  "use strict";
  var hospitalKey = "resqlink.savedHospitals";
  var networkStatus = document.getElementById("networkStatus");
  var networkIndicator = document.getElementById("networkIndicator");
  function updateNetworkStatus() {
    var isOnline = navigator.onLine;
    networkStatus.textContent = isOnline ? "Network: Online" : "Network: Offline";
    networkIndicator.innerHTML = '<i class="bi ' + (isOnline ? "bi-wifi" : "bi-wifi-off") + '"></i>';
    networkIndicator.classList.toggle("text-success", isOnline);
    networkIndicator.classList.toggle("text-danger", !isOnline);
  }
  function safeText(value, fallback) { return value ? ResQLink.escapeHtml(value) : fallback; }
  function render() {
    var profile = ResQLink.read(ResQLink.keys.profile, null);
    var profileRoot = document.getElementById("offlineMedical");
    if (!profile || !profile.name) {
      profileRoot.innerHTML = '<div class="offline-empty">No medical profile saved yet. <a class="text-link" href="medical-profile.html">Add profile details</a></div>';
    } else {
      profileRoot.innerHTML = '<div class="offline-profile-grid"><div class="offline-data-item"><small>NAME</small><strong>' + safeText(profile.name, "—") + '</strong></div><div class="offline-data-item"><small>AGE · BLOOD GROUP</small><strong>' + safeText(profile.age, "—") + ' · ' + safeText(profile.bloodGroup, "Not specified") + '</strong></div><div class="offline-data-item"><small>ALLERGIES</small><strong>' + safeText(profile.allergies, "Not specified") + '</strong></div><div class="offline-data-item"><small>MEDICAL CONDITIONS</small><strong>' + safeText(profile.conditions, "Not specified") + '</strong></div><div class="offline-data-item"><small>EMERGENCY CONTACT</small><strong>' + safeText(profile.emergencyPhone, "Not specified") + '</strong></div></div>';
    }
    var hospitals = ResQLink.read(hospitalKey, []);
    var hospitalRoot = document.getElementById("offlineHospitals");
    if (!hospitals.length) {
      hospitalRoot.innerHTML = '<div class="offline-empty">No hospital details have been saved from the finder yet. <a class="text-link" href="hospitals.html">Browse sample hospitals</a></div>';
    } else {
      hospitalRoot.innerHTML = hospitals.map(function (hospital) {
        return '<div class="offline-hospital-item"><i class="bi bi-hospital"></i><span><strong>' + safeText(hospital.name, "Sample hospital") + '</strong><small>' + safeText(hospital.address, "Address not available") + ' · ' + safeText(hospital.phone, "Phone unavailable") + '</small></span></div>';
      }).join("");
    }
    var contacts = ResQLink.read(ResQLink.keys.contacts, []);
    var contactRoot = document.getElementById("offlineContacts");
    contactRoot.innerHTML = contacts.length ? contacts.map(function (contact) {
      return '<div class="offline-hospital-item"><i class="bi bi-person"></i><span><strong>' + safeText(contact.name, "Contact") + '</strong><small>' + safeText(contact.phone, "Phone unavailable") + '</small></span></div>';
    }).join("") : '<div class="offline-empty">No family contacts saved. <a class="text-link" href="contacts.html">Add contacts</a></div>';
    var updated = localStorage.getItem(ResQLink.keys.updated);
    var updatedLabel = document.getElementById("offlineUpdated");
    if (updated) {
      var date = new Date(updated);
      updatedLabel.textContent = isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
    } else updatedLabel.textContent = "Not yet saved";
  }
  document.getElementById("refreshOffline").addEventListener("click", function () {
    render();
    ResQLink.notify("Saved local information refreshed.");
  });
  window.addEventListener("online", updateNetworkStatus);
  window.addEventListener("offline", updateNetworkStatus);
  updateNetworkStatus();
  render();
}());
