/* Enviar playlist para o Escalas (integração preparada)
   Sem Supabase configurado: gera o arquivo da playlist para compartilhar.
   Com Supabase configurado e login Google feito: reaproveita música já
   cadastrada (título+artista), cadastra a que faltar com letra/cifra/tom/
   tempo/tags, cria/atualiza a escala da data e liga na ordem e no tom.
   URL e chave pública ficam só neste aparelho. */
(function () {
  var CFG = "escalasSupabaseCfg", TOK = "escalasSupabaseToken";
  function cfg() { try { return JSON.parse(localStorage.getItem(CFG) || "{}"); } catch (e) { return {}; } }
  function salvarCfg(c) { try { localStorage.setItem(CFG, JSON.stringify(c)); } catch (e) {} }
  function token() { try { return localStorage.getItem(TOK); } catch (e) { return null; } }
  function normalizar(t) {
    return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/\s+/g, " ").trim();
  }
  // token do login Google volta no hash da URL
  (function () {
    var h = new URLSearchParams(location.hash.replace(/^#/, ""));
    if (h.get("access_token")) {
      try { localStorage.setItem(TOK, h.get("access_token")); } catch (e) {}
      history.replaceState(null, "", location.pathname + location.search);
    }
  })();

  function payloadDaPlaylist(p) {
    return {
      tipo: "musicas-e-pads-playlist", versao: 1,
      titulo: p.name || "Culto", data: p.date || new Date().toISOString().slice(0, 10),
      hora: p.time || null,
      musicas: p.items.map(function (it, i) {
        var s = songById(it.songId); if (!s) return null;
        return {
          ordem: i + 1, titulo: s.title, artista: s.artist || "",
          tom: s.key || "", tom_definido: it.key || s.key || "",
          tempo_bpm: it.bpm || s.bpm || null,
          letra: s.lyrics || "", cifra: s.chords || "",
          tags: (typeof songTags === "function" ? songTags(s) : s.tags) || []
        };
      }).filter(Boolean)
    };
  }

  function baixarArquivo(payload) {
    var nome = "playlist-" + payload.data + ".escalas.json";
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nome; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }

  function rest(c, caminho, metodo, corpo, prefer) {
    return fetch(c.url.replace(/\/$/, "") + "/rest/v1/" + caminho, {
      method: metodo || "GET",
      headers: {
        apikey: c.anon, Authorization: "Bearer " + (token() || c.anon),
        "Content-Type": "application/json",
        ...(prefer ? { Prefer: prefer } : {})
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error("Supabase respondeu " + r.status + ". " + t.slice(0, 160)); });
      return r.text().then(function (t) { return t ? JSON.parse(t) : null; });
    });
  }

  function enviarSupabase(c, payload) {
    var mid = c.ministerio;
    return rest(c, "musicas?ministerio_id=eq." + mid + "&select=*").then(function (existentes) {
      var porChave = {};
      (existentes || []).forEach(function (m) {
        porChave[normalizar(m.titulo) + "|" + normalizar(m.artista)] = m;
      });
      var cadeia = Promise.resolve([]);
      payload.musicas.forEach(function (item) {
        cadeia = cadeia.then(function (ids) {
          var achada = porChave[normalizar(item.titulo) + "|" + normalizar(item.artista)];
          if (achada) { ids.push({ item: item, musica: achada }); return ids; }
          return rest(c, "musicas", "POST", {
            ministerio_id: mid, titulo: item.titulo, artista: item.artista || null,
            tom: item.tom || null, tempo_bpm: item.tempo_bpm,
            letra: item.letra || null, cifra: item.cifra || null,
            links: {}, tags: item.tags || []
          }, "return=representation").then(function (nova) {
            ids.push({ item: item, musica: nova[0] }); return ids;
          });
        });
      });
      return cadeia;
    }).then(function (ligacoes) {
      return rest(c, "escalas?ministerio_id=eq." + mid + "&data=eq." + payload.data +
        "&titulo=eq." + encodeURIComponent(payload.titulo) + "&select=*")
        .then(function (existentes) {
          if (existentes && existentes[0]) return { escala: existentes[0], ligacoes: ligacoes };
          return rest(c, "escalas", "POST", {
            ministerio_id: mid, titulo: payload.titulo, data: payload.data, hora: payload.hora
          }, "return=representation").then(function (nova) {
            return { escala: nova[0], ligacoes: ligacoes };
          });
        });
    }).then(function (ctx) {
      return rest(c, "escala_musicas?escala_id=eq." + ctx.escala.id, "DELETE")
        .then(function () {
          var cadeia = Promise.resolve();
          ctx.ligacoes.forEach(function (l) {
            cadeia = cadeia.then(function () {
              return rest(c, "escala_musicas", "POST", {
                escala_id: ctx.escala.id, musica_id: l.musica.id,
                ordem: l.item.ordem, tom_definido: l.item.tom_definido || null
              });
            });
          });
          return cadeia;
        });
    });
  }

  function telaConfig(p) {
    var c = cfg();
    var fundo = document.createElement("div");
    fundo.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:80;display:flex;align-items:center;justify-content:center;padding:16px";
    fundo.innerHTML =
      '<div style="background:var(--card,#fff);color:inherit;border-radius:18px;padding:18px;max-width:440px;width:100%">' +
      "<h3 style='margin:0 0 8px'>Enviar para o Escalas</h3>" +
      "<p class='mut'>Playlist <b>" + esc(p.name) + "</b> · " + p.items.length + " músicas. " +
      "Quem está na escala já recebe na ordem e no tom; música que já existe lá é reaproveitada, sem duplicar.</p>" +
      "<label>Endereço do Supabase</label><input id='escUrl' placeholder='https://seu-projeto.supabase.co' value='" + esc(c.url || "") + "'>" +
      "<label>Chave pública</label><input id='escAnon' placeholder='chave anon/publishable' value='" + esc(c.anon || "") + "'>" +
      "<label>Código do ministério</label><input id='escMin' placeholder='id do ministério no Escalas' value='" + esc(c.ministerio || "") + "'>" +
      "<p class='mut' id='escStatus'>" + (token() ? "Login Google feito neste aparelho ✓" : "Sem login ainda: configura e toca em Entrar com Google.") + "</p>" +
      "<div class='row' style='flex-wrap:wrap;gap:8px;margin-top:10px'>" +
      "<button class='pri' id='escEnviar'>Enviar playlist</button>" +
      "<button id='escLogin'>Entrar com Google</button>" +
      "<button id='escArquivo'>Baixar arquivo</button>" +
      "<button id='escFechar'>Fechar</button></div></div>";
    document.body.appendChild(fundo);
    function lerCfg() {
      var novo = {
        url: fundo.querySelector("#escUrl").value.trim(),
        anon: fundo.querySelector("#escAnon").value.trim(),
        ministerio: fundo.querySelector("#escMin").value.trim()
      };
      salvarCfg(novo); return novo;
    }
    fundo.querySelector("#escFechar").onclick = function () { fundo.remove(); };
    fundo.querySelector("#escArquivo").onclick = function () {
      baixarArquivo(payloadDaPlaylist(p));
      fundo.querySelector("#escStatus").textContent =
        "Arquivo da playlist baixado. Dá para compartilhar ou importar no Escalas quando ele estiver ligado.";
    };
    fundo.querySelector("#escLogin").onclick = function () {
      var novo = lerCfg();
      if (!novo.url) { fundo.querySelector("#escStatus").textContent = "Preenche o endereço do Supabase primeiro."; return; }
      location.href = novo.url.replace(/\/$/, "") +
        "/auth/v1/authorize?provider=google&redirect_to=" +
        encodeURIComponent(location.origin + location.pathname);
    };
    fundo.querySelector("#escEnviar").onclick = function () {
      var novo = lerCfg(), st = fundo.querySelector("#escStatus");
      if (!novo.url || !novo.anon || !novo.ministerio) {
        st.textContent = "Falta configurar o Supabase. Por enquanto, baixa o arquivo da playlist.";
        return;
      }
      if (!token()) { st.textContent = "Entra com Google primeiro, para o Escalas saber quem está enviando."; return; }
      st.textContent = "Enviando para o Escalas…";
      enviarSupabase(novo, payloadDaPlaylist(p)).then(function () {
        st.textContent = "Playlist enviada ✓ A equipe já vê as músicas na escala.";
        if (typeof toast === "function") toast("Playlist enviada para o Escalas ✓");
      }).catch(function (e) {
        st.textContent = "Não consegui enviar: " + e.message + " Baixa o arquivo para não perder a playlist.";
      });
    };
  }

  window.enviarParaEscalas = function (playlistId) {
    var p = S.playlists.find(function (x) { return x.id === playlistId; });
    if (!p) return;
    if (!p.items.length) { if (typeof toast === "function") toast("Playlist sem músicas ainda."); return; }
    telaConfig(p);
  };
})();
