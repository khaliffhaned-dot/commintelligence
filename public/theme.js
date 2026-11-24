// Theme switch for the landing page. Kept in its own file because the Content-Security-Policy (public/_headers) blocks inline scripts.
    (function () {
      const key = "prvail-theme";
      const root = document.documentElement;
      const body = document.body;

      window.__prvailToggle = function () {
        apply(document.body.classList.contains("dark") ? "light" : "dark");
      };
      function apply(theme) {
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
        try { localStorage.setItem(key, theme); localStorage.setItem("theme", theme); } catch (e) {}
      }

      const saved = (function () { try { return localStorage.getItem(key) || localStorage.getItem("theme"); } catch (e) { return null; } })();
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      apply(saved || (prefersDark ? "dark" : "light"));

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
