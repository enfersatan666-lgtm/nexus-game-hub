// Fills the download button from the latest GitHub release. Fails soft: the static link always works.
(function () {
  var API = 'https://api.github.com/repos/enfersatan666-lgtm/nexus-game-hub/releases/latest';
  var KEY = 'nexus-latest-release-v1';
  // only ever link to a release asset of this repository (the API response and sessionStorage are not trusted)
  var SAFE_URL = /^https:\/\/github\.com\/enfersatan666-lgtm\/nexus-game-hub\/releases\/download\//;
  var btn = document.getElementById('download-btn');
  var meta = document.getElementById('download-meta');
  if (!btn || !meta) return;

  function pick(rel) {
    var assets = (rel && rel.assets) || [];
    for (var i = 0; i < assets.length; i++) {
      if (/x64-setup\.exe$/i.test(assets[i].name) && SAFE_URL.test(assets[i].browser_download_url || '')) {
        return { tag: rel.tag_name, date: rel.published_at, url: assets[i].browser_download_url, size: assets[i].size };
      }
    }
    return null;
  }
  function show(info) {
    btn.href = info.url;
    var mb = info.size ? (info.size / 1048576).toFixed(1) + ' MB' : '';
    var d = info.date ? new Date(info.date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
    meta.textContent = [info.tag, mb, d].filter(Boolean).join(' · ');
  }
  function fallback() {
    meta.textContent = '';
    var a = document.createElement('a');
    a.href = 'https://github.com/enfersatan666-lgtm/nexus-game-hub/releases/latest';
    a.textContent = 'Could not load the latest version info. Open the Releases page.';
    meta.appendChild(a);
  }

  var cached = null;
  try { cached = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) {}
  if (cached && typeof cached.url === 'string' && SAFE_URL.test(cached.url)) { show(cached); return; }

  if (!window.fetch) { fallback(); return; }
  fetch(API, { headers: { Accept: 'application/vnd.github+json' } })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (rel) {
      var info = pick(rel);
      if (!info) throw new Error('no installer asset');
      try { sessionStorage.setItem(KEY, JSON.stringify(info)); } catch (e) {}
      show(info);
    })
    .catch(fallback);
})();
