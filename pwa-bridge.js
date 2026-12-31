/* Ponte PWA: mesma interface das pontes nativas (AndroidDrive/AndroidShare),
   usando fetch. A lista da biblioteca vem de catalog.json (mesma origem,
   atualizado automaticamente); os arquivos baixam direto e ficam guardados
   no aparelho pelo próprio app. Nenhum endereço da biblioteca aparece na tela. */
(function () {
  var cancelled = {};
  var catalogP = null;
  function dec(s) {
    var a = atob(s), o = "";
    for (var i = 0; i < a.length; i++) o += String.fromCharCode(a.charCodeAt(i) ^ 0x5a);
    return o;
  }
  function catalog() {
    if (!catalogP) catalogP = fetch(new URL("catalog.json?v=22", document.baseURI), { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("catálogo HTTP " + r.status);
      return r.json();
    }).then(function (cat) {
      var folders = {};
      Object.keys(cat.folders || {}).forEach(function (k) {
        var realKey = k === "root" ? null : dec(k);
        var entries = (cat.folders[k] || []).map(function (e) {
          return { id: dec(e.id), name: e.name };
        });
        if (realKey) folders[realKey] = entries; else folders.__root = entries;
      });
      return { folders: folders };
    }).catch(function (e) { catalogP = null; throw e; });
    return catalogP;
  }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }
  function listingHtml(entries) {
    return entries.map(function (e) {
      return '<div class="flip-entry" id="entry-' + e.id + '"><a href="#"><div class="flip-entry-title">' + esc(e.name) + '</div></a><div class="flip-entry-last-modified"><div></div></div></div>';
    }).join("");
  }
  function cb(id, ok, payload) { if (window.__driveCb) window.__driveCb(id, ok, payload); }
  function progress(id, done, total) { if (window.__driveProgress) window.__driveProgress(id, done, total); }
  function friendly(e) {
    var m = String((e && e.message) || e || "");
    var name = (e && e.name) || "Error";
    if (/Failed to fetch|NetworkError|Load failed/i.test(m))
      return name + ": " + m + " (sem internet, CORS ou conexão caiu)";
    return name + ": " + m;
  }
  function downloadUrls(url) {
    var m = String(url).match(/[?&]id=([\w-]+)/);
    if (!m) return [url];
    var id = encodeURIComponent(m[1]);
    return [
      "https://drive.usercontent.google.com/download?id=" + id + "&export=download&confirm=t",
      "https://drive.google.com/uc?export=download&id=" + id + "&confirm=t",
      "https://www.googleapis.com/drive/v3/files/" + id + "?alt=media",
      "https://docs.google.com/uc?export=download&id=" + id + "&confirm=t"
    ];
  }
  async function fetchRetry(url) {
    var urls = downloadUrls(url), log = [];
    for (var u = 0; u < urls.length; u++) {
      var host = urls[u].split("/")[2];
      for (var a = 0; a < 2; a++) {
        try {
          var r = await fetch(urls[u], { credentials: "omit" });
          log.push(host + " tentativa " + (a+1) + ": HTTP " + r.status + " tipo=" + (r.headers.get("content-type")||"?") + " tamanho=" + (r.headers.get("content-length")||"?"));
          if (r.ok) { r.__diag = log.join(" | "); return r; }
          try { await r.body.cancel(); } catch (e) {}
        } catch (e) {
          log.push(host + " tentativa " + (a+1) + ": " + ((e && e.name) || "Error") + ": " + ((e && e.message) || e));
        }
        await new Promise(function (res) { setTimeout(res, 600 * (a + 1)); });
      }
    }
    throw new Error("download falhou em todos os caminhos — " + log.join(" | "));
  }

  var STARTER = /^(worship-pad.*|bigmono\.kit\.json|adoraciondulce\.pacote\.json|baladacristiana\.pacote\.json|alabanzamoderna\.pacote\.json|adoracionepica\.pacote\.json)$/i;
  async function starterFetch(fileName) {
    if (!STARTER.test(fileName || "")) return null;
    var isB64 = /\.opus$/i.test(fileName);
    var path = "starter/" + fileName + (isB64 ? ".b64" : "");
    var r = await fetch(new URL(path, document.baseURI), { cache: "no-cache" });
    if (!r.ok) { // arquivo dividido em partes (bigmono)
      var parts = [], got = false;
      for (var pi = 1; pi <= 9; pi++) {
        var pr = await fetch(new URL(path + ".part" + pi, document.baseURI), { cache: "no-cache" });
        if (!pr.ok) break;
        got = true; parts.push(await pr.text());
      }
      if (!got) throw new Error("pacote inicial HTTP " + r.status);
      return new Response(parts.join(""), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (!isB64) return r;
    var txt = (await r.text()).trim();
    var bin = atob(txt), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Response(u, { status: 200, headers: { "content-type": "audio/ogg", "content-length": String(u.length) } });
  }
  var songsIndexP = null;
  function songSlug(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .replace(/\.(musica|preset|presets|padkit|pacote|kit)\.json$/i, "").replace(/\.json$/i, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }
  function songsIndex() {
    if (!songsIndexP) songsIndexP = fetch(new URL("songs/index.json", document.baseURI), { cache: "no-cache" })
      .then(function (r) { if (!r.ok) throw new Error("índice HTTP " + r.status); return r.json(); })
      .then(function (j) { return (j && j.songs) || []; })
      .catch(function (e) { songsIndexP = null; throw e; });
    return songsIndexP;
  }
  async function songFetch(fileName) {
    if (window.__skipSameOriginSong) return null;
    var name = String(fileName || "");
    if (!/\.json$/i.test(name) || /\.(padkit|pacote|kit|preset|presets)\.json$/i.test(name)) return null;
    // Nome exato do índice primeiro (ex.: a-bencao-gabriela-rocha.musica.json).
    if (/\.musica\.json$/i.test(name)) {
      var direct = await fetch(new URL("songs/" + encodeURIComponent(name), document.baseURI), { cache: "no-cache" });
      if (direct.ok) return direct;
    }
    // Nome reconstruído com espaços/sem .musica (ex.: "a bencao gabriela rocha.json"):
    // resolve pelo campo file exato do songs/index.json, mesma origem, sem Drive.
    var want = songSlug(name);
    if (!want) return null;
    var songs = await songsIndex();
    var entry = songs.find(function (e) { return e.file && songSlug(e.file) === want; }) ||
      songs.find(function (e) { return songSlug((e.title || "") + " " + (e.artist || "")) === want; });
    if (!entry || !entry.file) return null;
    var r = await fetch(new URL("songs/" + encodeURIComponent(entry.file), document.baseURI), { cache: "no-cache" });
    return r.ok ? r : null;
  }
  window.AndroidDrive = {
    fetchText: function (id, url) {
      (async function () {
        try {
          var folder = String(url).match(/embeddedfolderview\?id=([\w-]+)/);
          if (folder) {
            var cat = await catalog();
            var entries = (cat.folders && (cat.folders[folder[1]] || cat.folders.__root)) || [];
            cb(id, true, listingHtml(entries));
            return;
          }
          var r = await fetchRetry(url);
          if (!r.ok) throw new Error("HTTP " + r.status);
          cb(id, true, await r.text());
        } catch (e) { cb(id, false, friendly(e)); }
      })();
    },
    download: function (id, url, fileName) {
      cancelled[id] = false;
      (async function () {
        try {
          var r = null;
          try { r = await songFetch(fileName); } catch (e0) { r = null; }
          if (!r) try { r = await starterFetch(fileName); } catch (e0) { r = null; }
          if (!r) r = await fetchRetry(url);
          if (!r.ok) throw new Error("HTTP " + r.status);
          var total = Number(r.headers.get("content-length") || 0);
          var reader = r.body && r.body.getReader ? r.body.getReader() : null;
          var chunks = [], done = 0;
          if (reader) {
            for (;;) {
              if (cancelled[id]) { try { await reader.cancel(); } catch (e) {} cb(id, false, "__cancelado__"); return; }
              var part = await reader.read();
              if (part.done) break;
              chunks.push(part.value); done += part.value.length;
              progress(id, done, total || done);
            }
          } else {
            var buf = await r.arrayBuffer(); chunks.push(new Uint8Array(buf)); done = buf.byteLength;
            progress(id, done, done);
          }
          var blob = new Blob(chunks, { type: r.headers.get("content-type") || "application/octet-stream" });
          cb(id, true, URL.createObjectURL(blob));
        } catch (e) { cb(id, false, cancelled[id] ? "__cancelado__" : friendly(e)); }
        finally { delete cancelled[id]; }
      })();
    },
    cancel: function (id) { cancelled[id] = true; }
  };
  var exports_ = {};
  function finishExport(id, share) {
    var ex = exports_[id]; delete exports_[id];
    if (!ex) return;
    try {
      var bin = atob(ex.chunks.join(""));
      var u = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      var file = new File([u], ex.name, { type: ex.mime || "application/octet-stream" });
      if (share && navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: ex.name }).catch(function () {});
        return;
      }
      var a = document.createElement("a");
      a.href = URL.createObjectURL(file); a.download = ex.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    } catch (e) {
      if (window.toast) window.toast("Não consegui exportar: " + ((e && e.message) || e));
    }
  }
  window.AndroidShare = {
    openUrl: function (url) { if (/^https?:\/\//.test(String(url || ""))) window.open(url, "_blank"); },
    begin: function (id, fileName, mime) {
      exports_[id] = { name: String(fileName || "preset.json").replace(/[^\w.-]+/g, "_"), mime: mime, chunks: [] };
    },
    append: function (id, base64) { if (exports_[id]) exports_[id].chunks.push(base64); },
    share: function (id) { finishExport(id, true); },
    save: function (id) { finishExport(id, false); },
    takePending: function () { return ""; }
  };
})();
