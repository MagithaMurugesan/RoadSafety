(function () {
  "use strict";

  var modalElement = document.getElementById("contactModal");
  var modal = window.bootstrap && window.bootstrap.Modal
    ? new window.bootstrap.Modal(modalElement)
    : null;
  var form = document.getElementById("contactForm");
  var list = document.getElementById("contactList");
  var empty = document.getElementById("emptyContacts");
  var emptyTitle = empty.querySelector("h3");
  var emptyDescription = empty.querySelector("p");
  var status = document.getElementById("contactStatus");
  var statusText = status.querySelector("span");
  var countText = document.getElementById("contactCountText");
  var addTopButton = document.getElementById("addContactTop");
  var addFirstButton = document.getElementById("addFirstContact");
  var contacts = [];
  var loadState = "disconnected";

  function setStatus(message, isError) {
    statusText.textContent = message;
    status.classList.toggle("notice-red", isError);
    status.classList.toggle("notice-blue", !isError);
  }

  function render() {
    var canManage = loadState === "ready" && ResQLink.hasApiToken();
    countText.textContent = loadState === "ready"
      ? contacts.length + (contacts.length === 1
        ? " contact loaded from the Flask API"
        : " contacts loaded from the Flask API")
      : loadState === "loading"
        ? "Loading contacts from the Flask API…"
        : "Connect to load your account contacts.";
    addTopButton.disabled = !canManage;
    addFirstButton.disabled = !canManage;
    empty.classList.toggle("d-none", contacts.length > 0);
    list.classList.toggle("d-none", contacts.length === 0);

    if (loadState === "disconnected") {
      emptyTitle.textContent = "Connect to load contacts";
      emptyDescription.textContent = "Use the protected API token from your local Backend/.env file.";
    } else if (loadState === "loading") {
      emptyTitle.textContent = "Loading contacts";
      emptyDescription.textContent = "Contact records are being requested from the Flask API.";
    } else if (loadState === "error") {
      emptyTitle.textContent = "Contacts could not be loaded";
      emptyDescription.textContent = "Check the API status above, then reconnect or refresh this page.";
    } else {
      emptyTitle.textContent = "No contacts added yet";
      emptyDescription.textContent = "Add a trusted family member or friend to keep their details handy.";
    }

    list.innerHTML = contacts.map(function (contact) {
      var safeName = ResQLink.escapeHtml(contact.name);
      var safeId = ResQLink.escapeHtml(contact.id);
      var initial = ResQLink.escapeHtml(contact.name.trim().charAt(0).toUpperCase());
      var safePhone = ResQLink.escapeHtml(contact.phone);
      var phoneHref = contact.phone.replace(/[^\d+]/g, "");
      var relationship = contact.relationship
        ? ResQLink.escapeHtml(contact.relationship)
        : "Emergency contact";
      return '<article class="contact-item">' +
        '<span class="contact-avatar">' + initial + '</span>' +
        '<div class="contact-item-info"><strong>' + safeName + '</strong>' +
        '<small>' + relationship + '</small>' +
        '<a href="tel:' + ResQLink.escapeHtml(phoneHref) + '">' + safePhone + '</a></div>' +
        '<div class="contact-item-actions">' +
        '<button type="button" class="edit-contact" data-contact-id="' + safeId +
        '" aria-label="Edit ' + safeName + '"' + (canManage ? "" : " disabled") +
        '><i class="bi bi-pencil"></i></button>' +
        '<button type="button" class="delete-contact" data-contact-id="' + safeId +
        '" aria-label="Delete ' + safeName + '"' + (canManage ? "" : " disabled") +
        '><i class="bi bi-trash3"></i></button></div></article>';
    }).join("");

    Array.prototype.forEach.call(list.querySelectorAll(".edit-contact"), function (button) {
      button.addEventListener("click", function () {
        var contact = contacts.find(function (item) {
          return item.id === button.dataset.contactId;
        });
        if (contact) openForm(contact);
      });
    });
    Array.prototype.forEach.call(list.querySelectorAll(".delete-contact"), function (button) {
      button.addEventListener("click", function () {
        var contact = contacts.find(function (item) {
          return item.id === button.dataset.contactId;
        });
        if (contact) deleteContact(contact);
      });
    });
  }

  function openForm(contact) {
    if (!modal) {
      setStatus("The Bootstrap modal could not be initialized. Reload the page and try again.", true);
      return;
    }
    if (loadState !== "ready" || !ResQLink.hasApiToken()) {
      setStatus("Connect to the protected API before managing contacts.", true);
      return;
    }
    form.reset();
    form.classList.remove("was-validated");
    document.getElementById("contactId").value = contact ? contact.id : "";
    document.getElementById("contactName").value = contact ? contact.name : "";
    document.getElementById("contactPhone").value = contact ? contact.phone : "";
    document.getElementById("contactModalTitle").textContent =
      contact ? "Edit family contact" : "Add family contact";
    modal.show();
  }

  function deleteContact(contact) {
    if (!window.confirm("Delete " + contact.name + " from your saved contacts?")) return;
    setStatus("Deleting contact from the Flask API…", false);
    ResQLink.apiRequest("/api/contacts/" + encodeURIComponent(contact.id), {
      method: "DELETE"
    }).then(function (result) {
      contacts = contacts.filter(function (item) { return item.id !== contact.id; });
      loadState = "ready";
      render();
      setStatus("Contact deleted from MongoDB (HTTP " + result.status + ").", false);
      ResQLink.notify("Contact deleted.");
      ResQLink.logActivity("Removed family contact", "bi-person-dash", false);
    }).catch(function (error) {
      var message = ResQLink.formatApiError(error);
      setStatus("Could not delete contact: " + message, true);
      ResQLink.notify("Could not delete contact: " + message, "error");
    });
  }

  function loadContacts() {
    if (!ResQLink.hasApiToken()) {
      contacts = [];
      loadState = "disconnected";
      setStatus("Connect to the protected Flask API to load contacts.", false);
      render();
      return Promise.resolve(false);
    }

    loadState = "loading";
    setStatus("Loading contacts from the Flask API…", false);
    render();
    return ResQLink.apiRequest("/api/contacts", { method: "GET" }).then(function (result) {
      if (!result.body || !Array.isArray(result.body.contacts)) {
        throw new Error("The Flask API response did not contain a contacts list.");
      }
      contacts = result.body.contacts.map(function (contact) {
        if (!contact || typeof contact.id !== "string" ||
            typeof contact.name !== "string" ||
            typeof contact.phone !== "string") {
          throw new Error("The Flask API returned an invalid contact record.");
        }
        return {
          id: contact.id,
          name: contact.name,
          phone: contact.phone,
          relationship: typeof contact.relationship === "string" ? contact.relationship : ""
        };
      });
      loadState = "ready";
      render();
      setStatus(
        contacts.length + " contact(s) loaded from the Flask API (HTTP " +
        result.status + ").",
        false
      );
      return true;
    }).catch(function (error) {
      contacts = [];
      loadState = "error";
      render();
      setStatus("Could not load contacts: " + ResQLink.formatApiError(error), true);
      return false;
    });
  }

  function saveContact(event) {
    event.preventDefault();
    var nameField = document.getElementById("contactName");
    var phoneField = document.getElementById("contactPhone");
    var id = document.getElementById("contactId").value;
    var name = nameField.value.trim();
    var phone = phoneField.value.trim();
    var validName = name.length >= 2 && name.length <= 70;
    var digits = phone.replace(/\D/g, "");
    var validPhone = digits.length >= 7 && digits.length <= 15;

    nameField.setCustomValidity(validName ? "" : "Enter a name between 2 and 70 characters.");
    phoneField.setCustomValidity(validPhone ? "" : "Enter a phone number containing 7 to 15 digits.");
    form.classList.add("was-validated");
    if (!validName || !validPhone) {
      form.reportValidity();
      return;
    }
    if (!ResQLink.hasApiToken()) {
      setStatus("Connect to the protected API before saving contacts.", true);
      return;
    }

    var saveButton = form.querySelector('button[type="submit"]');
    saveButton.disabled = true;
    setStatus(id ? "Updating contact in the Flask API…" : "Adding contact to the Flask API…", false);
    ResQLink.apiRequest(
      id ? "/api/contacts/" + encodeURIComponent(id) : "/api/contacts",
      { method: id ? "PUT" : "POST", body: { name: name, phone: phone } }
    ).then(function (result) {
      if (!result.body || !result.body.contact) {
        throw new Error("The Flask API did not return the saved contact.");
      }
      var savedContact = result.body.contact;
      if (id) {
        contacts = contacts.map(function (contact) {
          return contact.id === id ? savedContact : contact;
        });
      } else {
        contacts.push(savedContact);
      }
      loadState = "ready";
      render();
      modal.hide();
      setStatus(
        id
          ? "Contact updated in MongoDB (HTTP " + result.status + ")."
          : "Contact added to MongoDB (HTTP " + result.status + ").",
        false
      );
      ResQLink.notify(id ? "Contact details updated." : "Contact added.");
      ResQLink.logActivity(
        id ? "Updated family contact" : "Added family contact",
        "bi-people",
        false
      );
    }).catch(function (error) {
      var message = ResQLink.formatApiError(error);
      setStatus("Could not save contact: " + message, true);
      ResQLink.notify("Could not save contact: " + message, "error");
    }).then(function () {
      saveButton.disabled = false;
    });
  }

  addTopButton.addEventListener("click", function () { openForm(null); });
  addFirstButton.addEventListener("click", function () { openForm(null); });
  form.addEventListener("submit", saveContact);
  modalElement.addEventListener("hidden.bs.modal", function () {
    form.classList.remove("was-validated");
  });
  window.addEventListener("resqlink:api-auth-change", function (event) {
    if (event.detail && event.detail.connected) {
      loadContacts();
    } else {
      contacts = [];
      loadState = "disconnected";
      setStatus("Connect to the protected Flask API to load contacts.", false);
      render();
    }
  });

  if (ResQLink.hasApiToken()) loadContacts();
  else render();
}());
