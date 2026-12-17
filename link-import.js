/* Lista avulsa por link: a pessoa cola um link (ou vários, um por linha) —
   pasta pública do Drive, arquivo do Drive ou endereço direto de arquivo —
   vê o que tem, marca o que quer e importa. Nada baixa sem ela marcar.
   O link colado fica só neste aparelho (recentes), nunca é mostrado para
   outras pessoas nem sai daqui. */
(function () {
  "use strict";
  var LS = "mp-link-recentes";
  var st = { items: [], selected: new Set(), status: "", busy: false, importing: false, stop: false, progress: null, makePlaylist: true };
  window.__linkImp = st;

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); }
  function driveDl(id) { return "https://drive.usercontent.google.com/download?id=" + id + "&export=download"; }
  function kindOf(name) {
    var n = String(name || "").toLowerCase();
    if (/\.musica\.json$/.test(n)) return "song";
    if (/\.preset(\.json|\.zip)?$/.test(n) || /\.presets\.json$/.test(n)) return "preset";
    if (/\.padkit\.json$/.test(n)) return "pad";
    if (/\.pacote\.json$/.test(n)) return "loop";
    if (/\.kit\.json$/.test(n)) return "kit";
    if (/\.(opus|ogg|webm|wav|mp3|m4a)$/.test(n)) return "audio";
    if (/\.zip$/.test(n)) return "preset";
    if (/\.json$/.test(n)) return "json";
    return "unknown";
  }
  function kindLabel(k) {
    return { song: "Música pronta", preset: "Configuração pronta", pad: "Pack de pads", loop: "Ritmo", kit: "Kit de bateria", audio: "Áudio", json: "Arquivo do app", unknown: "Arquivo" }[k] || "Arquivo";
  }
  function nameFromUrl(url) {
    try {
      var u = new URL(url);
      var base = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() || "");
      return base || "arquivo";
    } catch (e) { return "arquivo"; }
  }
  function recents() { try { return JSON.parse(localStorage.getItem(LS) || "[]"); } catch (e) { return []; } }
  function saveRecent(link) {
    try {
      var list = recents().filter(function (r) { return r.link !== link; });
      var host = ""; try { host = new URL(link.split("\n")[0]).hostname; } catch (e) {}
      list.unshift({ link: link, host: host, at: Date.now() });
      localStorage.setItem(LS, JSON.stringify(list.slice(0, 6)));
    } catch (e) {}
  }
  window.linkRecentUse = function (i) {
    var r = recents()[i]; if (!r) return;
    var el = document.getElementById("linkImpText"); if (el) el.value = r.link;
    window.linkImpScan();
  };
  window.linkRecentDel = function (i) {
    try { var list = recents(); list.splice(i, 1); localStorage.setItem(LS, JSON.stringify(list)); } catch (e) {}
    if (window.render) render();
  };

  async function fetchBlob(url, label, idx, total) {
    st.progress = { label: label, idx: idx || 0, total: total || 1, done: 0, size: 0 };
    drawProgress();
    var r = await fetch(url);
    if (!r.ok) throw new Error("O link respondeu com erro (" + r.status + "). Confira se ele está público, para qualquer pessoa com o link.");
    var size = Number(r.headers.get("content-length") || 0);
    st.progress.size = size;
    var reader = r.body && r.body.getReader ? r.body.getReader() : null;
    var chunks = [], done = 0;
    if (reader) {
      for (;;) {
        if (st.stop) { try { await reader.cancel(); } catch (e) {} throw new Error("__parado__"); }
        var part = await reader.read();
        if (part.done) break;
        chunks.push(part.value); done += part.value.length;
        st.progress.done = done; drawProgress();
      }
    } else {
      var buf = await r.arrayBuffer(); chunks.push(new Uint8Array(buf)); done = buf.byteLength;
      st.progress.done = done; drawProgress();
    }
    return { blob: new Blob(chunks, { type: r.headers.get("content-type") || "application/octet-stream" }), type: r.headers.get("content-type") || "" };
  }
  function drawProgress() {
    var el = document.getElementById("linkImpProgress");
    if (!el || !st.progress) return;
    var p = st.progress;
    var frac = p.size > 0 ? Math.min(1, p.done / p.size) : 0;
    var pct = Math.round(((p.idx + frac) / Math.max(1, p.total)) * 100);
    el.innerHTML = '<progress value="' + pct + '" max="100" style="width:100%"></progress>' +
      '<p class="mut">' + esc(p.label) + " — " + pct + "%</p>";
  }
  function fileLike(name, blob) {
    return {
      name: name, size: blob.size,
      text: function () { return blob.text(); },
      arrayBuffer: function () { return blob.arrayBuffer(); }
    };
  }

  /* ---- listar pasta pública do Drive ---- */
  async function listFolder(folderId, depth) {
    var r = await fetch("https://drive.google.com/embeddedfolderview?id=" + folderId + "#list");
    if (!r.ok) throw new Error("Não consegui abrir essa pasta (" + r.status + ").");
    var html = await r.text();
    var entries = [], re = /id="entry-([^"]+)"[\s\S]*?flip-entry-title">([^<]+)</g, m;
    var dec = function (t) { var d = document.createElement("textarea"); d.innerHTML = t; return d.value; };
    while ((m = re.exec(html))) entries.push({ id: m[1], name: dec(m[2].trim()) });
    if (!entries.length) throw new Error("A pasta abriu vazia ou não está pública. Deixa ela como “qualquer pessoa com o link pode ver” e tenta de novo.");
    var files = [], subfolders = [];
    entries.forEach(function (e) {
      if (/\.[a-z0-9]{2,5}$/i.test(e.name)) files.push(e); else subfolders.push(e);
    });
    if (depth < 2) {
      for (var i = 0; i < subfolders.length; i++) {
        try {
          var sub = await listFolder(subfolders[i].id, depth + 1);
          sub.forEach(function (f) { f.folder = subfolders[i].name; files.push(f); });
        } catch (e) { /* subpasta ilegível: segue com o resto */ }
      }
    }
    return files;
  }
  function itemsFromFiles(files) {
    var items = [], used = new Set();
    var byName = {};
    files.forEach(function (f) { byName[f.name] = f; });
    files.forEach(function (f) {
      if (used.has(f.name)) return;
      var kind = kindOf(f.name);
      if (kind === "pad") {
        var prefix = f.name.replace(/\.padkit\.json$/i, "");
        var audios = files.filter(function (a) { return a.name.indexOf(prefix + "-") === 0 && kindOf(a.name) === "audio"; });
        audios.forEach(function (a) { used.add(a.name); });
        used.add(f.name);
        items.push({ key: "pad/" + f.name, name: prefix.replace(/[-_]+/g, " "), kind: "pad",
          detail: audios.length + " áudio(s) de tom junto",
          files: [{ name: f.name, url: driveDl(f.id) }].concat(audios.map(function (a) { return { name: a.name, url: driveDl(a.id) }; })) });
      } else if (kind !== "unknown") {
        used.add(f.name);
        items.push({ key: kind + "/" + f.name, name: f.name.replace(/\.(musica|preset|presets|pacote|kit)\.json$/i, "").replace(/[-_]+/g, " "),
          kind: kind, detail: (f.folder ? "na pasta " + f.folder : ""), files: [{ name: f.name, url: driveDl(f.id) }] });
      }
    });
    return items;
  }
  function itemsFromIndice(j) {
    var items = [];
    var entries = (j.entries || []).concat((j.songs || []).map(function (s) { return Object.assign({ type: "song" }, s); }));
    entries.forEach(function (e) {
      var id = e.driveId || e.fileId || (/^[\w-]{20,}$/.test(String(e.id || "")) ? e.id : "");
      if (!id || !e.file) return;
      var kind = kindOf(e.file);
      items.push({ key: kind + "/" + e.file, name: e.title || e.name || e.file, kind: kind,
        detail: e.artist || "", files: [{ name: e.file, url: driveDl(id) }] });
    });
    return items;
  }

  async function scanLink(link) {
    var folder = link.match(/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)/) ||
                 link.match(/embeddedfolderview\?id=([\w-]+)/);
    if (folder) {
      try {
        var files = await listFolder(folder[1], 0);
        var items = itemsFromFiles(files);
        if (!items.length) throw new Error("Não achei música, pad, ritmo ou kit nessa pasta.");
        return items;
      } catch (e) {
        if (/vazia|Não achei/.test(e.message)) throw e;
        throw new Error("O Drive não deixou listar essa pasta daqui. Cola o link de um arquivo de cada vez, ou o link do indice.json da pasta — assim eu consigo mostrar a lista.");
      }
    }
    var fileId = (link.match(/drive\.google\.com\/file\/d\/([\w-]+)/) || link.match(/[?&]id=([\w-]+)/) || [])[1];
    var url = fileId && /drive\.google\.com|drive\.usercontent/.test(link) ? driveDl(fileId) : link;
    var name = nameFromUrl(link);
    if (fileId && !/\.[a-z0-9]{2,5}$/i.test(name)) name = "arquivo-do-drive";
    var got = await fetchBlob(url, "Lendo o link…", 0, 1);
    var kind = kindOf(name);
    if (kind === "json" || kind === "unknown" || /json/.test(got.type)) {
      try {
        var j = JSON.parse(await got.blob.text());
        if (j && j.folders && !j.format) {
          var decId = function (x) { try { var a = atob(x), o = ""; for (var i2 = 0; i2 < a.length; i2++) o += String.fromCharCode(a.charCodeAt(i2) ^ 0x5a); return o; } catch (e) { return ""; } };
          var catFiles = [];
          Object.keys(j.folders).forEach(function (k) { (j.folders[k] || []).forEach(function (e) { var id2 = decId(e.id); if (id2) catFiles.push({ id: id2, name: e.name }); }); });
          var catItems = itemsFromFiles(catFiles);
          if (catItems.length) return catItems;
          throw new Error("Esse catálogo não trouxe arquivos que eu reconheça.");
        }
        if (j && (j.entries || j.songs) && !j.format) {
          var fromIndice = itemsFromIndice(j);
          if (fromIndice.length) return fromIndice;
          throw new Error("Esse índice não traz o endereço de cada arquivo, então não consigo baixar por ele. Cola o link da pasta ou de cada arquivo.");
        }
        if (j.format === "musicas-e-pads-preset-song") kind = "song";
        else if (/preset/.test(String(j.format || ""))) kind = "preset";
        else if (j.pieces || j.instruments) kind = "kit";
        else if (j.sections || j.allSections || j.parts) kind = "loop";
        else if (j.tones || j.keys || j.pads) kind = "pad";
        var title = (j.song && j.song.title) || j.name || j.title || name;
        return [{ key: kind + "/" + name + "/" + Date.now(), name: title, kind: kind, detail: "",
          files: [{ name: name === "arquivo-do-drive" ? title + ".json" : name, url: url, blob: got.blob }] }];
      } catch (e) {
        if (/índice/.test(e.message)) throw e;
        if (kind === "json") throw new Error("Esse link não trouxe um arquivo do app que eu reconheça.");
      }
    }
    if (/audio|opus|ogg|mpeg|wav|mp4/.test(got.type) && kind === "unknown") kind = "audio";
    if (kind === "unknown") throw new Error("Não reconheci o que esse link traz. Cola link de música pronta, configuração, pad, ritmo, kit ou áudio.");
    return [{ key: kind + "/" + name + "/" + Date.now(), name: name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "),
      kind: kind, detail: "", files: [{ name: name, url: url, blob: got.blob }] }];
  }

  window.linkImpScan = async function () {
    if (st.busy || st.importing) return;
    var el = document.getElementById("linkImpText");
    var text = el ? el.value.trim() : "";
    if (!text) { if (window.toast) toast("Cola um link primeiro."); return; }
    var links = text.split(/\s+/).filter(function (s) { return /^https?:\/\//.test(s); });
    if (!links.length) { st.status = "⚠️ Não achei um link aí. Cola o endereço completo, começando com https://"; render(); return; }
    st.busy = true; st.stop = false; st.items = []; st.selected = new Set();
    st.status = "Lendo o link…"; render();
    var errors = [];
    for (var i = 0; i < links.length; i++) {
      try {
        var found = await scanLink(links[i]);
        found.forEach(function (it) { st.items.push(it); st.selected.add(it.key); });
      } catch (e) { errors.push(e.message); }
    }
    st.busy = false; st.progress = null;
    if (st.items.length) {
      saveRecent(text);
      st.status = "Encontrei " + st.items.length + " item(ns). Desmarca o que não quiseres — nada baixa sem tu confirmar." +
        (errors.length ? " ⚠️ " + errors.join(" ") : "");
    } else {
      st.status = "⚠️ " + (errors.join(" ") || "Não consegui ler esse link.");
    }
    render();
  };
  window.linkImpToggle = function (idx, on) {
    var it = st.items[idx]; if (!it) return;
    if (on) st.selected.add(it.key); else st.selected.delete(it.key);
    render();
  };
  window.linkImpStop = function () { st.stop = true; st.status = "Parando…"; render(); };

  window.linkImpImport = async function () {
    if (st.importing) return;
    var chosen = st.items.filter(function (i) { return st.selected.has(i.key); });
    if (!chosen.length) { if (window.toast) toast("Marca pelo menos um item para importar."); return; }
    var chk = document.getElementById("linkImpPlaylist");
    st.makePlaylist = chk ? chk.checked : st.makePlaylist;
    st.importing = true; st.stop = false;
    st.status = "Importando " + chosen.length + " item(ns)…"; render();
    var msgs = [], errors = [], importedSongs = [], presetPreview = null;
    for (var ci = 0; ci < chosen.length; ci++) {
      var item = chosen[ci];
      if (st.stop) { errors.push("Importação parada por ti. O que já entrou ficou guardado."); break; }
      try {
        var files = [];
        for (var fi = 0; fi < item.files.length; fi++) {
          var f = item.files[fi];
          var blob = f.blob || (await fetchBlob(f.url, "Baixando " + item.name + "…", fi, item.files.length)).blob;
          files.push(fileLike(f.name, blob));
        }
        var msg;
        if (item.kind === "song") {
          var j = JSON.parse(await files[0].text());
          msg = await applyMusicaJson(j, { type: "song", key: "link/" + item.files[0].name, name: item.name, title: (j.song || {}).title || "", artist: (j.song || {}).artist || "", updatedAt: "", sizeBytes: files[0].size }, { name: "both", tags: "union" });
          var song = S.songs.find(function (s) { return s.title === ((j.song || {}).title || ""); });
          if (song) importedSongs.push(song);
        } else if (item.kind === "preset") {
          if (!presetPreview) presetPreview = files[0];
          msg = item.name + ": confira a prévia da configuração e confirme";
        } else if (item.kind === "pad") {
          if (files.length < 2) throw new Error("esse pack veio só com a lista dos tons, sem os áudios. Cola o link da pasta do pack, ou os links dos áudios junto.");
          msg = await importPadPack(files, {});
        } else if (item.kind === "loop") msg = await importLoopPack(files[0], {});
        else if (item.kind === "kit") msg = await importKit(files[0], {});
        else if (item.kind === "audio") msg = await importSlotAudioFile(files[0], { name: item.name });
        else throw new Error("não reconheci esse arquivo.");
        msgs.push(msg); st.selected.delete(item.key);
        st.status = "Importando… já entrou: " + msgs.length + " de " + chosen.length + "."; render();
      } catch (e) {
        if (e.message === "__parado__") { errors.push("Importação parada por ti. O que já entrou ficou guardado."); break; }
        errors.push(item.name + ": " + e.message);
      }
    }
    if (st.makePlaylist && importedSongs.length) {
      var pl = { id: uid(), name: "Lista avulsa", date: new Date().toISOString().slice(0, 10), time: "19:00",
        items: importedSongs.map(function (s) { return { id: uid(), songId: s.id, key: s.key }; }) };
      S.playlists.push(pl); await save();
      msgs.push("playlist “Lista avulsa” criada com " + importedSongs.length + " música(s)");
    }
    st.importing = false; st.progress = null;
    st.status = (msgs.length ? "Importado ✓ " + msgs.join(" · ") : "Nada foi importado.") +
      (errors.length ? " ⚠️ " + errors.join(" · ") : "");
    render();
    if (presetPreview && window.previewPresetImport) await previewPresetImport(presetPreview);
  };

  window.linkSectionHtml = function () {
    var rec = recents();
    var list = st.items.map(function (it, idx) {
      return '<label class="driveItem"><input type="checkbox" ' + (st.selected.has(it.key) ? "checked" : "") +
        ' onchange="linkImpToggle(' + idx + ',this.checked)"><span><b>' + esc(it.name) + '</b> ' +
        '<span class="badge ok">' + kindLabel(it.kind) + "</span>" +
        (it.detail ? '<div class="mut">' + esc(it.detail) + "</div>" : "") + "</span></label>";
    }).join("");
    return '<div class="card"><h2>Lista avulsa por link</h2>' +
      "<p>Recebeste um link de alguém? Cola aqui — pode ser uma <b>pasta pública</b>, um <b>arquivo</b> ou vários links, um por linha. " +
      "Eu mostro o que tem, tu marcas o que queres e só então baixa. O link fica guardado só neste aparelho.</p>" +
      '<label>Colar link</label>' +
      '<textarea id="linkImpText" rows="2" style="min-height:56px" placeholder="https://…"></textarea>' +
      '<div class="row"><button class="pri" ' + (st.busy || st.importing ? "disabled" : "") + ' onclick="linkImpScan()">' +
      (st.busy ? "Lendo…" : "Ver o que tem") + "</button>" +
      (st.items.length ? '<button class="pri" ' + (st.importing ? "disabled" : "") + ' onclick="linkImpImport()">Importar marcados (' + st.selected.size + ")</button>" : "") +
      (st.importing ? '<button class="warn" onclick="linkImpStop()">Parar</button>' : "") + "</div>" +
      (st.items.length ? '<label style="display:block;margin-top:10px"><input type="checkbox" id="linkImpPlaylist" style="width:auto" ' +
        (st.makePlaylist ? "checked" : "") + "> Criar playlist “Lista avulsa” com as músicas importadas</label>" : "") +
      (st.status ? '<p class="mut">' + esc(st.status) + "</p>" : "") +
      '<div id="linkImpProgress"></div>' + list +
      (rec.length ? '<p class="mut" style="margin-top:12px">Links recentes neste aparelho:</p><div class="row">' +
        rec.map(function (r, i) {
          return '<span class="chip">' + esc(r.host || "link") + " · " + new Date(r.at).toLocaleDateString("pt-BR") +
            ' <button class="small" onclick="linkRecentUse(' + i + ')">usar</button>' +
            ' <button class="small" onclick="linkRecentDel(' + i + ')">apagar</button></span>';
        }).join("") + "</div>" : "") +
      "</div>";
  };
})();
