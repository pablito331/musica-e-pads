/* Ponte nativa iOS (Capacitor) com a mesma interface das pontes do Android:
   window.AndroidDrive (fetchText/download/cancel -> __driveCb/__driveProgress)
   window.AndroidShare (openUrl/begin/append/share/save/takePending)
   Fora do app nativo (navegador), não define nada e o núcleo avisa. */
(function () {
  var Cap = window.Capacitor;
  if (!Cap || !Cap.isNativePlatform || !Cap.isNativePlatform()) return;
  var Plugins = Cap.Plugins || {};
  var Http = Cap.CapacitorHttp || Plugins.CapacitorHttp;
  var Filesystem = Plugins.Filesystem;
  var Share = Plugins.Share;
  var Browser = Plugins.Browser;
  var cancelled = {};

  function friendly(e) {
    var m = String((e && e.message) || e || "");
    if (/404/.test(m)) return "Não achei esse arquivo ou pasta no Drive. Confira o link.";
    if (/network|internet|offline|timed? ?out|connection/i.test(m))
      return "Sem internet ou a conexão caiu. Confira a conexão e tente de novo.";
    return "Falhou a leitura do Drive: " + m;
  }
  function cb(id, ok, payload) { if (window.__driveCb) window.__driveCb(id, ok, payload); }
  function progress(id, done, total) { if (window.__driveProgress) window.__driveProgress(id, done, total); }

  window.AndroidDrive = {
    fetchText: function (id, url) {
      (async function () {
        try {
          if (!Http) throw new Error("ponte HTTP indisponível");
          var r = await Http.get({ url: url, responseType: "text" });
          if (r.status < 200 || r.status >= 300) throw new Error("HTTP " + r.status);
          cb(id, true, typeof r.data === "string" ? r.data : JSON.stringify(r.data));
        } catch (e) { cb(id, false, friendly(e)); }
      })();
    },
    download: function (id, url, fileName) {
      cancelled[id] = false;
      (async function () {
        try {
          if (!Http || !Filesystem) throw new Error("ponte de download indisponível");
          var safe = String(fileName || "arquivo").replace(/[^A-Za-z0-9._-]/g, "_");
          progress(id, 0, 0);
          var r = await Http.get({ url: url, responseType: "arraybuffer" });
          if (cancelled[id]) { cb(id, false, "__cancelado__"); return; }
          if (r.status < 200 || r.status >= 300) throw new Error("HTTP " + r.status);
          var b64 = typeof r.data === "string" ? r.data : "";
          if (!b64) throw new Error("download vazio");
          await Filesystem.mkdir({ path: "drive-cache", directory: "CACHE", recursive: true }).catch(function () {});
          var w = await Filesystem.writeFile({
            path: "drive-cache/" + safe, data: b64, directory: "CACHE"
          });
          var approx = Math.floor(b64.length * 3 / 4);
          progress(id, approx, approx);
          cb(id, true, Cap.convertFileSrc(w.uri));
        } catch (e) { cb(id, false, cancelled[id] ? "__cancelado__" : friendly(e)); }
        finally { delete cancelled[id]; }
      })();
    },
    cancel: function (id) { cancelled[id] = true; }
  };

  var exports_ = {};
  async function shareExport(id) {
    var ex = exports_[id]; delete exports_[id];
    if (!ex) return;
    try {
      if (!Filesystem || !Share) throw new Error("compartilhamento indisponível neste aparelho");
      await Filesystem.mkdir({ path: "shared", directory: "CACHE", recursive: true }).catch(function () {});
      var w = await Filesystem.writeFile({
        path: "shared/" + ex.name, data: ex.chunks.join(""), directory: "CACHE"
      });
      /* No iOS a mesma folha serve para compartilhar e para "Salvar em Arquivos". */
      await Share.share({ title: ex.name, files: [w.uri] });
    } catch (e) {
      if (window.toast) window.toast("⚠️ Não consegui compartilhar: " + ((e && e.message) || e));
    }
  }
  window.AndroidShare = {
    openUrl: function (url) {
      if (!/^https?:\/\//.test(String(url || ""))) return;
      if (Browser && Browser.open) Browser.open({ url: url }).catch(function () { window.open(url, "_blank"); });
      else window.open(url, "_blank");
    },
    begin: function (id, fileName, mime) {
      exports_[id] = { name: String(fileName || "preset.json").replace(/[^A-Za-z0-9._-]/g, "_"),
                      mime: mime || "application/octet-stream", chunks: [] };
    },
    append: function (id, base64) { if (exports_[id]) exports_[id].chunks.push(base64); },
    share: function (id) { shareExport(id); },
    save: function (id) { shareExport(id); },
    takePending: function () { return ""; }
  };
})();
