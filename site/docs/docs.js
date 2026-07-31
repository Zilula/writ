/* Agent Passport docs — sidebar toggle, copy buttons, scrollspy. */
(function () {
  "use strict";

  /* mobile sidebar */
  var st = document.getElementById("sidetoggle");
  var side = document.getElementById("side");
  if (st && side) {
    st.addEventListener("click", function () {
      var open = side.classList.toggle("open");
      st.classList.toggle("open", open);
    });
  }

  /* copy buttons (same contract as the marketing site) */
  document.querySelectorAll("[data-copy]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var block = btn.closest(".code");
      var pre = block && block.querySelector("pre");
      var text = pre ? pre.innerText : "";
      var done = function () {
        var prev = btn.textContent;
        btn.textContent = "Copied";
        btn.classList.add("copied");
        setTimeout(function () { btn.textContent = prev; btn.classList.remove("copied"); }, 1400);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, done);
      } else {
        var ta = document.createElement("textarea");
        ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand("copy"); } catch (e) {}
        document.body.removeChild(ta); done();
      }
    });
  });

  /* scrollspy: highlight the in-page sidebar link for the visible section */
  var subLinks = Array.prototype.slice.call(document.querySelectorAll('.side a.sub[href^="#"]'));
  if (subLinks.length && "IntersectionObserver" in window) {
    var map = {};
    subLinks.forEach(function (a) { map[a.getAttribute("href").slice(1)] = a; });
    var targets = subLinks
      .map(function (a) { return document.getElementById(a.getAttribute("href").slice(1)); })
      .filter(Boolean);
    var current = null;
    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          if (current) current.classList.remove("active");
          current = map[e.target.id];
          if (current) current.classList.add("active");
        }
      });
    }, { rootMargin: "-70px 0px -70% 0px", threshold: 0 });
    targets.forEach(function (t) { obs.observe(t); });
  }
})();
