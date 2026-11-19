(function () {
  var banner = document.getElementById('banner');
  var table = document.getElementById('checks');
  var tbody = table.querySelector('tbody');
  var timeEl = document.getElementById('time');
  var labels = { database: 'Database', schema: 'Database is up to date', ai: 'AI models', search: 'Search index', storage: 'Report storage', cache: 'Cache', mfa: 'Two-step sign-in' };
  var words = { ok: ['Operational', 'ok'], configured: ['Operational', 'ok'], fail: ['Down', 'bad'], behind: ['Update in progress', 'warn'], missing: ['Not available', 'warn'] };

  function row(name, state) {
    var w = words[state] || [state, 'warn'];
    var tr = document.createElement('tr');
    var a = document.createElement('td'); a.textContent = labels[name] || name;
    var b = document.createElement('td'); b.textContent = w[0]; b.className = w[1];
    tr.appendChild(a); tr.appendChild(b); tbody.appendChild(tr);
  }

  fetch('/api/health', { cache: 'no-store' })
    .then(function (r) { return r.json().then(function (d) { return { status: r.status, d: d }; }); })
    .then(function (res) {
      var d = res.d;
      // "degraded": the app works, but an optional service is failing (listed below).
      var degraded = d.ok && d.status === 'degraded';
      banner.textContent = degraded ? 'The service is working, but some features are slower or unavailable' : d.ok ? 'All systems operational' : 'Some systems are having problems';
      banner.className = 'banner ' + (degraded ? 'warn' : d.ok ? 'ok' : 'bad');
      Object.keys(d.checks || {}).forEach(function (k) { row(k, d.checks[k]); });
      table.hidden = false;
      timeEl.textContent = 'Checked ' + new Date(d.time).toLocaleString();
    })
    .catch(function () {
      banner.textContent = 'We could not reach the service. It may be down.';
      banner.className = 'banner bad';
    });
})();
