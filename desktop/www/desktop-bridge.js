/* Ponte desktop (Electron/Windows) com a mesma interface do Android:
   AndroidDrive via processo principal (sem CORS), AndroidShare via download. */
(function () {
  if (!window.DesktopDrive || window.AndroidDrive) return;
  var cancelled = {};
  function cb(id, ok, payload) { if (window.__driveCb) window.__driveCb(id, ok, payload); }
  function progress(id, done, total) { if (window.__driveProgress) window.__driveProgress(id, done, total); }
  function friendly(e) {
    var m = String((e && e.message) || e || "");
    if (/404/.test(m)) return "Não achei esse arquivo ou pasta no Drive. Confira o link.";
    if (/network|internet|offline|timed? ?out|connection|fetch/i.test(m))
      return "Sem internet ou a conexão caiu. Confira a conexão e tente de novo.";
    return "Falhou a leitura do Drive: " + m;
  }
  window.AndroidDrive = {
    fetchText: function (id, url) {
      window.DesktopDrive.fetchText(url).then(
        function (t) { cb(id, true, t); },
        function (e) { cb(id, false, friendly(e)); });
    },
    download: function (id, url, fileName) {
      cancelled[id] = false;
      progress(id, 0, 0);
      window.DesktopDrive.fetchBase64(url).then(function (b64) {
        if (cancelled[id]) { cb(id, false, "__cancelado__"); return; }
        var bin = atob(b64), bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        var blob = new Blob([bytes], { type: "application/octet-stream" });
        progress(id, bytes.length, bytes.length);
        cb(id, true, URL.createObjectURL(blob));
      }, function (e) { cb(id, false, cancelled[id] ? "__cancelado__" : friendly(e)); })
      .finally(function () { delete cancelled[id]; });
    },
    cancel: function (id) { cancelled[id] = true; }
  };
  var exports_ = {};
  function deliver(id) {
    var ex = exports_[id]; delete exports_[id];
    if (!ex) return;
    try {
      var bin = atob(ex.chunks.join("")), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([bytes], { type: ex.mime }));
      a.download = ex.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
      if (window.toast) window.toast("Arquivo salvo na pasta de downloads: " + ex.name);
    } catch (e) {
      if (window.toast) window.toast("⚠️ Não consegui salvar: " + ((e && e.message) || e));
    }
  }
  window.AndroidShare = {
    openUrl: function (url) { if (/^https?:\/\//.test(String(url || ""))) window.open(url, "_blank"); },
    begin: function (id, fileName, mime) {
      exports_[id] = { name: String(fileName || "preset.json").replace(/[^A-Za-z0-9._-]/g, "_"),
                      mime: mime || "application/octet-stream", chunks: [] };
    },
    append: function (id, base64) { if (exports_[id]) exports_[id].chunks.push(base64); },
    share: deliver,
    save: deliver,
    takePending: function () { return ""; }
  };
})();
