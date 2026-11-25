// Theme switch for the landing page. Kept in its own file because the Content-Security-Policy (public/_headers) blocks inline scripts.
    (function () {
      const key = "prvail-theme";
      const root = document.documentElement;
      const body = document.body;

      window.__prvailToggle = function () {
        apply(document.body.classList.contains("dark") ? "light" : "dark");
      };
      function apply(theme, keep) {
        const isDark = theme === "dark";
        body.classList.toggle("dark", isDark);
        root.classList.toggle("dark", isDark);
        root.style.colorScheme = isDark ? "dark" : "light";
        root.setAttribute("data-theme", theme);
        const btn = document.getElementById("theme-toggle");
        if (btn) {
          const lightIcon = btn.querySelector(".theme-icon-light");
          const darkIcon = btn.querySelector(".theme-icon-dark");
          if (lightIcon) lightIcon.hidden = isDark;
          if (darkIcon) darkIcon.hidden = !isDark;
        }
        if (keep !== false) { try { localStorage.setItem(key, theme); localStorage.setItem("theme", theme); } catch (e) {} }
      }

      const saved = (function () { try { return localStorage.getItem(key) || localStorage.getItem("theme"); } catch (e) { return null; } })();
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      apply(saved || (prefersDark ? "dark" : "light"));

      // The landing page is light only. It is drawn light whatever the saved choice is, and that choice is kept for the app, so signing in
      // brings back the theme the person picked there.
      function syncLanding() {
        const lp = document.getElementById("landing-page");
        if (!lp) return;
        if (!lp.classList.contains("hidden")) { apply("light", false); return; }
        const choice = (function () { try { return localStorage.getItem(key) || localStorage.getItem("theme"); } catch (e) { return null; } })();
        apply(choice || (prefersDark ? "dark" : "light"), false);
      }
      function watchLanding() {
        const lp = document.getElementById("landing-page");
        if (!lp) return;
        syncLanding();
        new MutationObserver(syncLanding).observe(lp, { attributes: true, attributeFilter: ["class"] });
      }
      if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", watchLanding); } else { watchLanding(); }

      function bind() {
        const btn = document.getElementById("theme-toggle");
        if (!btn) return;
        btn.addEventListener("click", function (e) {
          e.preventDefault();
          e.stopPropagation();
          apply(document.body.classList.contains("dark") ? "light" : "dark");
        });
      }
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", bind);
      } else {
        bind();
      }
      // Fallback delegation
      document.addEventListener("click", function (e) {
        if (e.target.closest("#theme-toggle")) {
          apply(document.body.classList.contains("dark") ? "light" : "dark");
        }
      });
    })();
