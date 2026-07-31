/* Agent Passport — minimal progressive enhancement.
   No dependencies. Everything degrades gracefully without JS. */
(function () {
  "use strict";

  /* ---- mobile nav toggle ---- */
  var toggle = document.getElementById("navtoggle");
  var links = document.getElementById("navlinks");
  if (toggle && links) {
    toggle.addEventListener("click", function () {
      var open = links.classList.toggle("open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
    links.addEventListener("click", function (e) {
      if (e.target.tagName === "A") {
        links.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
      }
    });
  }

  /* ---- copy-to-clipboard for code blocks & commands ---- */
  function textFor(btn) {
    var id = btn.getAttribute("data-copytarget");
    if (id) {
      var el = document.getElementById(id);
      return el ? el.textContent : "";
    }
    var block = btn.closest(".code");
    var pre = block && block.querySelector("pre");
    return pre ? pre.innerText : "";
  }

  document.querySelectorAll("[data-copy]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var text = textFor(btn).replace(/ /g, " ").trim();
      var done = function () {
        var prev = btn.textContent;
        btn.textContent = "Copied";
        btn.classList.add("copied");
        setTimeout(function () {
          btn.textContent = prev;
          btn.classList.remove("copied");
        }, 1400);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, done);
      } else {
        var ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); } catch (e) {}
        document.body.removeChild(ta);
        done();
      }
    });
  });
})();
