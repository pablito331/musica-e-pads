/* Enviar playlist para o Escalas via Firebase/Firestore (mesmo login Google).
   Sem config: baixa arquivo da playlist. Com config do Firebase salva so
   neste aparelho: login Google, reaproveita musica cadastrada (titulo+
   artista), cadastra a que faltar, cria/atualiza escala e liga ordem/tom. */
(function () {
  var CFG = "escalasFirebaseCfg";
  // Configuracao web publica do Firebase (identificadores publicos).
  // O que a pessoa salvar neste aparelho substitui estes padroes.
  var PADRAO = { apiKey: "AIzaSyDW2oRCtM8p26n-LlOYoeIgzE7ngUcMT50", authDomain: "escalalouvor-4161c.firebaseapp.com",
    projectId: "escalalouvor-4161c", storageBucket: "escalalouvor-4161c.firebasestorage.app",
    messagingSenderId: "381055501836", appId: "1:381055501836:web:399f8ce634e8fb8e325029" };
  function cfg() { var salva = {}; try { salva = JSON.parse(localStorage.getItem(CFG) || "{}"); } catch (e) {}
    var c = {}; for (var k in PADRAO) c[k] = salva[k] || PADRAO[k];
    c.ministerio = salva.ministerio || ""; return c; }
  function salvarCfg(c) { try { localStorage.setItem(CFG, JSON.stringify(c)); } catch (e) {} }
  function normalizar(t) { return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim(); }
  function payloadDaPlaylist(p) {
    return { tipo: "musicas-e-pads-playlist", versao: 1, titulo: p.name || "Culto",
      data: p.date || new Date().toISOString().slice(0, 10), hora: p.time || null,
      musicas: p.items.map(function (it, i) { var s = songById(it.songId); if (!s) return null;
        return { ordem: i + 1, titulo: s.title, artista: s.artist || "", tom: s.key || "",
          tom_definido: it.key || s.key || "", tempo_bpm: it.bpm || s.bpm || null,
          letra: s.lyrics || "", cifra: s.chords || "",
          tags: (typeof songTags === "function" ? songTags(s) : s.tags) || [] }; }).filter(Boolean) };
  }
  function baixarArquivo(payload) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    a.download = "playlist-" + payload.data + ".escalas.json"; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  var sdk = null;
  function carregarSdk(c) {
    if (sdk) return sdk;
    sdk = Promise.all([
      import("https://www.gstatic.com/firebasejs/12.16.0/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js"),
      import("https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js")
    ]).then(function (m) {
      var app = m[0].initializeApp({ apiKey: c.apiKey, authDomain: c.authDomain, projectId: c.projectId, storageBucket: c.storageBucket, messagingSenderId: c.messagingSenderId, appId: c.appId });
      return { app: app, auth: m[1], fs: m[2], db: m[2].getFirestore(app) };
    });
    return sdk;
  }
  function entrarGoogle(c) {
    return carregarSdk(c).then(function (f) {
      return f.auth.signInWithPopup(f.auth.getAuth(f.app), new f.auth.GoogleAuthProvider());
    });
  }
  function enviarFirestore(c, payload) {
    return carregarSdk(c).then(function (f) {
      var fs = f.fs, mid = c.ministerio;
      var col = function (n) { return fs.collection(f.db, "ministries", mid, n); };
      var cadeia = Promise.resolve([]);
      payload.musicas.forEach(function (item) {
        cadeia = cadeia.then(function (ids) {
          var chave = normalizar(item.titulo) + "|" + normalizar(item.artista);
          return fs.getDocs(fs.query(col("songs"), fs.where("chave", "==", chave))).then(function (snap) {
            if (!snap.empty) { ids.push({ item: item, id: snap.docs[0].id }); return ids; }
            return fs.addDoc(col("songs"), { chave: chave, titulo: item.titulo, artista: item.artista,
              tom: item.tom, tempoBpm: item.tempo_bpm, letra: item.letra, cifra: item.cifra, tags: item.tags })
              .then(function (ref) { ids.push({ item: item, id: ref.id }); return ids; });
          });
        });
      });
      return cadeia.then(function (lig) {
        return fs.getDocs(fs.query(col("schedules"), fs.where("data", "==", payload.data), fs.where("titulo", "==", payload.titulo)))
          .then(function (snap) {
            return snap.empty
              ? fs.addDoc(col("schedules"), { titulo: payload.titulo, data: payload.data, hora: payload.hora })
              : snap.docs[0].ref;
          }).then(function (escalaRef) {
            return Promise.all(lig.map(function (l) {
              return fs.setDoc(fs.doc(col("scheduleSongs"), escalaRef.id + "_" + l.item.ordem),
                { scheduleId: escalaRef.id, songId: l.id, ordem: l.item.ordem,
                  tomDefinido: l.item.tom_definido, tempoBpm: l.item.tempo_bpm });
            }));
          });
      });
    });
  }
  function telaConfig(p) {
    var c = cfg(), fundo = document.createElement("div");
    fundo.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:80;display:flex;align-items:center;justify-content:center;padding:16px";
    fundo.innerHTML = '<div style="background:var(--card,#fff);color:inherit;border-radius:18px;padding:18px;max-width:440px;width:100%">' +
      "<h3 style='margin:0 0 8px'>Enviar para o Escalas</h3>" +
      "<p class='mut'>Playlist <b>" + esc(p.name) + "</b> · " + p.items.length + " músicas. Quem está na escala já recebe na ordem e no tom; música que já existe lá é reaproveitada, sem duplicar.</p>" +
      "<label>Chave do Firebase (apiKey)</label><input id='escApiKey' value='" + esc(c.apiKey || "") + "'>" +
      "<label>Domínio de login (authDomain)</label><input id='escAuthDomain' placeholder='projeto.firebaseapp.com' value='" + esc(c.authDomain || "") + "'>" +
      "<label>Projeto (projectId)</label><input id='escProject' value='" + esc(c.projectId || "") + "'>" +
      "<label>App (appId)</label><input id='escAppId' value='" + esc(c.appId || "") + "'>" +
      "<label>Código do ministério</label><input id='escMin' value='" + esc(c.ministerio || "") + "'>" +
      "<p class='mut' id='escStatus'>Firebase já vem configurado; só falta o código do ministério. Ajustes ficam só neste aparelho.</p>" +
      "<div class='row' style='flex-wrap:wrap;gap:8px;margin-top:10px'>" +
      "<button class='pri' id='escEnviar'>Enviar playlist</button><button id='escLogin'>Entrar com Google</button>" +
      "<button id='escArquivo'>Baixar arquivo</button><button id='escFechar'>Fechar</button></div></div>";
    document.body.appendChild(fundo);
    var st = fundo.querySelector("#escStatus");
    function lerCfg() { var n = cfg(); n.apiKey = fundo.querySelector("#escApiKey").value.trim();
      n.authDomain = fundo.querySelector("#escAuthDomain").value.trim(); n.projectId = fundo.querySelector("#escProject").value.trim();
      n.appId = fundo.querySelector("#escAppId").value.trim(); n.ministerio = fundo.querySelector("#escMin").value.trim();
      salvarCfg(n); return n; }
    fundo.querySelector("#escFechar").onclick = function () { fundo.remove(); };
    fundo.querySelector("#escArquivo").onclick = function () { baixarArquivo(payloadDaPlaylist(p)); st.textContent = "Arquivo da playlist baixado ✓"; };
    fundo.querySelector("#escLogin").onclick = function () { var n = lerCfg();
      if (!n.apiKey || !n.projectId) { st.textContent = "Preenche a configuração do Firebase primeiro."; return; }
      entrarGoogle(n).then(function () { st.textContent = "Login Google feito ✓ Agora envia a playlist."; })
        .catch(function (e) { st.textContent = "Login não completou: " + e.message; }); };
    fundo.querySelector("#escEnviar").onclick = function () { var n = lerCfg();
      if (!n.apiKey || !n.projectId || !n.ministerio) { st.textContent = "Falta o código do ministério. Por enquanto, baixa o arquivo."; return; }
      st.textContent = "Enviando para o Escalas…";
      entrarGoogle(n).then(function () { return enviarFirestore(n, payloadDaPlaylist(p)); })
        .then(function () { st.textContent = "Playlist enviada ✓ A equipe já vê as músicas na escala.";
          if (typeof toast === "function") toast("Playlist enviada para o Escalas ✓"); })
        .catch(function (e) { st.textContent = "Não consegui enviar: " + e.message + " Baixa o arquivo para não perder a playlist."; }); };
  }
  window.enviarParaEscalas = function (playlistId) {
    var p = S.playlists.find(function (x) { return x.id === playlistId; });
    if (!p) return;
    if (!p.items.length) { if (typeof toast === "function") toast("Playlist sem músicas ainda."); return; }
    telaConfig(p);
  };
})();
