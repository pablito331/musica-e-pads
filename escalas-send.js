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
      var auth = f.auth.getAuth(f.app);
      if (auth.currentUser) return auth.currentUser;
      // No APK: login Google nativo (seletor de conta do Android), sem
      // navegador/WebView, que o Google bloqueia. A ponte devolve o ID token.
      var ponte = window.AndroidMusicas || window.AndroidEscalas;
      if (ponte && ponte.nativeGoogleSignIn) {
        return new Promise(function (resolve, reject) {
          var timer = setTimeout(function () { reject(new Error("O login demorou demais. Tenta de novo.")); }, 120000);
          window.__musicasNativeAuth = window.__escalasNativeAuth = function (r) {
            clearTimeout(timer);
            if (r && r.idToken) {
              var cred = f.auth.GoogleAuthProvider.credential(r.idToken);
              f.auth.signInWithCredential(auth, cred).then(function (u) { resolve(u.user); }, reject);
            } else reject(new Error((r && r.error) || "Login cancelado."));
          };
          ponte.nativeGoogleSignIn();
        });
      }
      // iOS/Safari instalado: popup e bloqueado; vai por redirect e volta.
      var ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
        (navigator.standalone === true) ||
        (window.matchMedia && matchMedia("(display-mode: standalone)").matches && /Safari/.test(navigator.userAgent));
      if (ios) return f.auth.signInWithRedirect(auth, new f.auth.GoogleAuthProvider())
        .then(function () { throw new Error("REDIRECTING"); });
      return f.auth.signInWithPopup(auth, new f.auth.GoogleAuthProvider())
        .then(function (u) { return u.user; })
        .catch(function (e) {
          if (e && /popup-blocked|operation-not-supported/.test(e.code || ""))
            return f.auth.signInWithRedirect(auth, new f.auth.GoogleAuthProvider())
              .then(function () { throw new Error("REDIRECTING"); });
          throw e;
        });
    });
  }
  // "Codigo do ministerio" e o codigo de convite que a pessoa ve no Escalas
  // (campo codigo), nao o id interno do documento. Sem codigo, acha o
  // ministerio da propria conta logada (users/{uid} ou dono do ministerio).
  function resolverMinisterio(f, user, codigo) {
    var fs = f.fs;
    if (codigo) {
      return fs.getDocs(fs.query(fs.collection(f.db, "ministries"),
        fs.where("codigo", "==", codigo.trim().toUpperCase()))).then(function (snap) {
        if (!snap.empty) return { id: snap.docs[0].id, nome: snap.docs[0].data().nome || "" };
        // aceita tambem o id interno, se alguem colar ele
        return fs.getDoc(fs.doc(f.db, "ministries", codigo.trim())).then(function (d) {
          if (d.exists()) return { id: d.id, nome: d.data().nome || "" };
          throw new Error("Código de ministério não encontrado. Confere o código no app Escalas.");
        });
      });
    }
    return fs.getDoc(fs.doc(f.db, "users", user.uid)).then(function (u) {
      var mid = u.exists() ? u.data().ministryId : null;
      if (mid) return fs.getDoc(fs.doc(f.db, "ministries", mid)).then(function (d) {
        return d.exists() ? { id: mid, nome: d.data().nome || "" } : null; });
      return null;
    }).then(function (r) {
      if (r) return r;
      return fs.getDocs(fs.query(fs.collection(f.db, "ministries"),
        fs.where("ownerUid", "==", user.uid))).then(function (snap) {
        if (snap.empty) throw new Error("Tua conta ainda não tem ministério no Escalas. Cria ou entra num ministério lá primeiro, ou preenche o código aqui.");
        return { id: snap.docs[0].id, nome: snap.docs[0].data().nome || "" };
      });
    });
  }
  function enviarFirestore(c, payload, user) {
    return carregarSdk(c).then(function (f) {
      return resolverMinisterio(f, user, c.ministerio).then(function (min) {
      var fs = f.fs, mid = min.id;
      var col = function (n) { return fs.collection(f.db, "ministries", mid, n); };
      var cadeia = Promise.resolve([]);
      payload.musicas.forEach(function (item) {
        cadeia = cadeia.then(function (ids) {
          var chave = normalizar(item.titulo) + "|" + normalizar(item.artista);
          return fs.getDocs(fs.query(col("songs"), fs.where("chave", "==", chave))).then(function (snap) {
            if (!snap.empty) {
              var d = snap.docs[0], atual = d.data(), falta = {};
              // reaproveita sem duplicar; so completa o que estiver vazio la
              if (!atual.letra && item.letra) falta.letra = item.letra;
              if (!atual.cifra && item.cifra) falta.cifra = item.cifra;
              if (!atual.tom && item.tom) falta.tom = item.tom;
              if (atual.tempoBpm == null && item.tempo_bpm != null) falta.tempoBpm = item.tempo_bpm;
              ids.push({ item: item, id: d.id, reaproveitada: true });
              return Object.keys(falta).length ? fs.updateDoc(d.ref, falta).then(function () { return ids; }) : ids;
            }
            return fs.addDoc(col("songs"), { chave: chave, titulo: item.titulo, artista: item.artista,
              tom: item.tom, tempoBpm: item.tempo_bpm, letra: item.letra, cifra: item.cifra, tags: item.tags })
              .then(function (ref) { ids.push({ item: item, id: ref.id, reaproveitada: false }); return ids; });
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
            var manter = {};
            lig.forEach(function (l) { manter[escalaRef.id + "_" + l.item.ordem] = true; });
            // tira da escala o que saiu da playlist (reenvio nao deixa resto)
            return fs.getDocs(fs.query(col("scheduleSongs"), fs.where("scheduleId", "==", escalaRef.id)))
              .then(function (velhas) {
                return Promise.all(velhas.docs.filter(function (d) { return !manter[d.id]; })
                  .map(function (d) { return fs.deleteDoc(d.ref); }));
              }).then(function () {
                return Promise.all(lig.map(function (l) {
                  return fs.setDoc(fs.doc(col("scheduleSongs"), escalaRef.id + "_" + l.item.ordem),
                    { scheduleId: escalaRef.id, songId: l.id, ordem: l.item.ordem,
                      tomDefinido: l.item.tom_definido, tempoBpm: l.item.tempo_bpm });
                }));
              }).then(function () {
                return { ministerio: min.nome, total: lig.length,
                  reaproveitadas: lig.filter(function (l) { return l.reaproveitada; }).length };
              });
          });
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
      "<label>Código do ministério (opcional — sem ele, usa o ministério da tua conta)</label><input id='escMin' value='" + esc(c.ministerio || "") + "'>" +
      "<p class='mut' id='escStatus'>Firebase já vem configurado. Entra com o mesmo Google do Escalas e envia; o código só precisa se for outro ministério.</p>" +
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
      try { sessionStorage.setItem("escalas_envio_pendente", p.id); } catch (e) {}
      st.textContent = "Entrando e enviando para o Escalas…";
      entrarGoogle(n).then(function (user) { return enviarFirestore(n, payloadDaPlaylist(p), user); })
        .then(function (r) { st.textContent = "Playlist enviada ✓ " + r.total + " músicas" +
          (r.ministerio ? " para " + r.ministerio : "") + " (" + r.reaproveitadas + " já estavam lá). A equipe já vê na escala.";
          if (typeof toast === "function") toast("Playlist enviada para o Escalas ✓"); })
        .catch(function (e) { st.textContent = e.message === "REDIRECTING" ? "Indo para o login do Google… na volta, o envio continua." : "Não consegui enviar: " + e.message + " Baixa o arquivo para não perder a playlist."; }); };
  }
  // Volta do login por redirect (iOS): retoma o envio da playlist pendente.
  (function () {
    var pend = null; try { pend = sessionStorage.getItem("escalas_envio_pendente"); } catch (e) {}
    if (!pend) return;
    carregarSdk(cfg()).then(function (f) {
      return f.auth.getRedirectResult(f.auth.getAuth(f.app));
    }).then(function (r) {
      if (r && r.user) { try { sessionStorage.removeItem("escalas_envio_pendente"); } catch (e) {}
        setTimeout(function () { window.enviarParaEscalas(pend); }, 600); }
    }).catch(function () {});
  })();
  window.enviarParaEscalas = function (playlistId) {
    var p = S.playlists.find(function (x) { return x.id === playlistId; });
    if (!p) return;
    if (!p.items.length) { if (typeof toast === "function") toast("Playlist sem músicas ainda."); return; }
    telaConfig(p);
  };
})();
