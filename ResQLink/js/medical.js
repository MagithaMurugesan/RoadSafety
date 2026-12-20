(function () {
  "use strict";
  var storageKey = ResQLink.keys.profile;
  var form = document.getElementById("medicalForm");
  var fields = {
    name: document.getElementById("medicalName"), age: document.getElementById("medicalAge"),
    bloodGroup: document.getElementById("bloodGroup"), allergies: document.getElementById("allergies"),
    conditions: document.getElementById("conditions"), emergencyPhone: document.getElementById("medicalEmergencyPhone")
  };
  var qrRoot = document.getElementById("qrCode");
  var qrCaption = document.getElementById("qrCaption");
  var downloadButton = document.getElementById("downloadQrButton");
  var currentQr = null;
  function getFormData() {
    return {
      name: fields.name.value.trim(), age: fields.age.value.trim(), bloodGroup: fields.bloodGroup.value,
      allergies: fields.allergies.value.trim(), conditions: fields.conditions.value.trim(),
      emergencyPhone: fields.emergencyPhone.value.trim()
    };
  }
  function getQrData(profile) {
    return JSON.stringify({ app: "ResQLink demo", profile: profile });
  }
  function renderQr(profile) {
    qrRoot.innerHTML = "";
    currentQr = null;
    downloadButton.disabled = true;
    if (!profile || !profile.name || typeof window.QRCode === "undefined") {
      qrRoot.innerHTML = '<div class="qr-placeholder"><i class="bi bi-qr-code"></i><span>' + (profile ? "QR code library is unavailable. Check your internet connection and reload." : "Save your profile to generate a QR code.") + '</span></div>';
      qrCaption.textContent = profile ? "QR generation is unavailable. Check your connection and save again." : "Your QR code will appear here after saving.";
      return false;
    }
    try {
      currentQr = new window.QRCode(qrRoot, { text: getQrData(profile), width: 180, height: 180, colorDark: "#10263f", colorLight: "#ffffff", correctLevel: window.QRCode.CorrectLevel.M });
      var canvas = qrRoot.querySelector("canvas");
      var image = qrRoot.querySelector("img");
      if ((!canvas || !canvas.width || !canvas.height) &&
          (!image || !image.src || image.src.indexOf("data:image/png") !== 0)) {
        throw new Error("The QR library did not produce a usable image.");
      }
      downloadButton.disabled = false;
      qrCaption.textContent = "QR code contains the saved medical details.";
      return true;
    } catch (error) {
      console.error("Could not generate the profile QR code.", error);
      qrRoot.innerHTML = '<div class="qr-placeholder"><i class="bi bi-exclamation-circle"></i><span>Could not generate a QR code. Please try again.</span></div>';
      qrCaption.textContent = "QR generation failed. Check your profile and try saving again.";
      return false;
    }
  }
  function populate(profile) {
    fields.name.value = profile.name || "";
    fields.age.value = profile.age || "";
    fields.bloodGroup.value = profile.bloodGroup || "";
    fields.allergies.value = profile.allergies || "";
    fields.conditions.value = profile.conditions || "";
    fields.emergencyPhone.value = profile.emergencyPhone || "";
  }
  function validPhone(phone) {
    if (!phone) return true;
    var count = phone.replace(/\D/g, "").length;
    return count >= 7 && count <= 15;
  }
  function validate() {
    var age = Number(fields.age.value);
    var validName = fields.name.value.trim().length > 0;
    var validAge = fields.age.value !== "" && Number.isInteger(age) && age >= 0 && age <= 120;
    var validEmergencyPhone = validPhone(fields.emergencyPhone.value.trim());
    fields.name.setCustomValidity(validName ? "" : "invalid");
    fields.age.setCustomValidity(validAge ? "" : "invalid");
    fields.emergencyPhone.setCustomValidity(validEmergencyPhone ? "" : "invalid");
    form.classList.add("was-validated");
    return validName && validAge && validEmergencyPhone;
  }
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (!validate()) return;
    var profile = getFormData();
    if (!ResQLink.write(storageKey, profile)) return;
    localStorage.setItem(ResQLink.keys.updated, new Date().toISOString());
    document.getElementById("profileSavedLabel").innerHTML = '<i class="bi bi-check-circle"></i> Saved just now';
    var generated = renderQr(profile);
    ResQLink.logActivity("Saved medical profile", "bi-person-vcard", false);
    ResQLink.notify(generated ? "Medical profile saved and QR code generated." : "Medical profile saved, but QR generation is unavailable.", generated ? "success" : "error");
  });
  document.getElementById("clearMedicalForm").addEventListener("click", function () {
    if (!window.confirm("Clear the saved medical profile and its QR code from this browser?")) return;
    localStorage.removeItem(storageKey);
    localStorage.setItem(ResQLink.keys.updated, new Date().toISOString());
    form.reset();
    form.classList.remove("was-validated");
    renderQr(null);
    document.getElementById("profileSavedLabel").innerHTML = '<i class="bi bi-cloud-check"></i> Stored on this device';
    ResQLink.notify("Saved medical profile cleared.");
  });
  downloadButton.addEventListener("click", function () {
    try {
      var canvas = qrRoot.querySelector("canvas");
      var image = qrRoot.querySelector("img");
      var dataUrl = canvas && canvas.width && canvas.height
        ? canvas.toDataURL("image/png")
        : (image && image.src.indexOf("data:image/png") === 0 ? image.src : "");
      if (!dataUrl || dataUrl.indexOf("data:image/png;base64,") !== 0) {
        throw new Error("A PNG image is not available.");
      }
      var link = document.createElement("a");
      link.href = dataUrl;
      link.download = "ResQLink_Medical_QR.png";
      document.body.appendChild(link);
      link.click();
      link.remove();
      qrCaption.textContent = "QR code downloaded as ResQLink_Medical_QR.png.";
      ResQLink.notify("Medical QR code downloaded as ResQLink_Medical_QR.png.", "success");
    } catch (error) {
      console.error("Could not download the profile QR code.", error);
      qrCaption.textContent = "QR download failed. Try generating the QR code again.";
      ResQLink.notify("Could not download the medical QR code. Please try again.", "error");
    }
  });
  var existing = ResQLink.read(storageKey, null);
  if (existing) {
    populate(existing);
    renderQr(existing);
  } else renderQr(null);
}());
