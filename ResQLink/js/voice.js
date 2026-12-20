(function () {
  "use strict";
  function initVoice() {
    var buttons = document.querySelectorAll("[data-mic-button]");
    Array.prototype.forEach.call(buttons, function (button) {
      button.addEventListener("click", function () {
        var form = button.closest("form") || document.querySelector("[data-voice-form]");
        var voiceGroup = button.closest(".voice-inline");
        var message = voiceGroup ? voiceGroup.querySelector("[data-voice-message]") : (form ? form.querySelector("[data-voice-message]") : document.querySelector("[data-voice-message]"));
        var languageSelect = voiceGroup ? voiceGroup.querySelector(".voice-language") : (form ? form.querySelector(".voice-language") : null);
        var field = form ? (form.querySelector('input[name="q"]') || form.querySelector(".form-control")) : document.getElementById("hospitalQuery");
        var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!Recognition) {
          if (message) message.textContent = "Voice search is not supported in this browser. Please type your location instead.";
          return;
        }
        var recognition = new Recognition();
        recognition.lang = languageSelect ? languageSelect.value : "en-IN";
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;
        button.disabled = true;
        if (message) message.textContent = "Listening… say a town or village name.";
        recognition.onresult = function (event) {
          var result = event.results && event.results[0] && event.results[0][0];
          if (result && field) {
            field.value = result.transcript.trim();
            if (message) message.textContent = 'Heard: "' + result.transcript.trim() + '". Submit to search.';
          }
        };
        recognition.onerror = function (event) {
          if (message) message.textContent = event.error === "not-allowed" ? "Microphone permission was denied. Please type your location instead." : "Voice search could not start. Please type your location instead.";
        };
        recognition.onend = function () { button.disabled = false; };
        try { recognition.start(); }
        catch (error) {
          button.disabled = false;
          if (message) message.textContent = "Voice search could not start. Please type your location instead.";
          console.error("Speech recognition could not start.", error);
        }
      });
    });
    var voiceForm = document.querySelector("[data-voice-form]");
    if (voiceForm) voiceForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var value = voiceForm.querySelector('input[name="q"]').value.trim();
      if (!value) {
        var msg = voiceForm.querySelector("[data-voice-message]");
        if (msg) msg.textContent = "Enter or speak a town or village name to search.";
        voiceForm.querySelector('input[name="q"]').focus();
        return;
      }
      window.location.href = "hospitals.html?q=" + encodeURIComponent(value);
    });
  }
  document.addEventListener("DOMContentLoaded", initVoice);
}());
