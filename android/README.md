# Músicas e Pads — APK Android

App Android (WebView + HTML5 embutido) do Músicas e Pads: acervo de
letras/cifras, playlists do culto, pads infinitos, pacotes de loops,
kits de bateria e modo ao vivo. Tudo guardado no aparelho, offline.

- Pacote: `br.pablo.musicaspads` · versão 1.14 · Android 8.0+ (API 26+)
- O app em si fica em `app/src/main/assets/index.html`.
- Presets por música: cada música pode ter vários presets nomeados
  guardando kit, pacote de loops, pad, sequência (intro/Main/fills/
  final, repetições, marcadores, entrada ao ligar o pad), BPM e tom.
  Na playlist, ao adicionar ou editar a música, escolhe-se o preset e
  a configuração entra pronta (copiada para o item: editar o preset
  depois não muda playlist já preparada; se o item divergir do preset,
  a tela avisa e oferece atualizar o preset ou reaplicar).
- Transpose ao vivo tipo capotraste: botões −/+ de meio tom na barra
  ao vivo (teclas [ ] no PC), pad em crossfade para o novo tom, cifra
  transposta, letra e loop/BPM intactos, sem salvar na playlist/preset;
  botão ⟲ volta ao tom da playlist e trocar de música reseta.
- Importação do Drive público (aba Importar): lista pads, loops e
  kits da pasta pública, a pessoa marca o que quer e só o marcado
  baixa, sem login. Também importa por arquivos do aparelho:
  pack de pads (`.padkit.json` + `.opus` de cada tom), pacote de
  loops (`.pacote.json`) e kit de bateria (`.kit.json`).

## Compilar no GitHub Actions (sem instalar nada no PC)

1. Crie um repositório novo no GitHub (pode ser privado), ex.:
   `musicas-e-pads-android`.
2. Suba o conteúdo desta pasta para o repositório (pela página do
   GitHub: "uploading an existing file", ou por git:
   `git init`, `git add .`, `git commit`, `git push`).
   **Não suba a keystore** (`musicaspads.keystore` já está no
   `.gitignore`) nem senhas.
3. Abra a aba **Actions** do repositório. O workflow
   **Build APK** roda sozinho a cada push na branch principal
   (ou clique em "Run workflow").
4. Quando terminar (sinal verde), clique na execução e baixe o
   artefato **musicas-e-pads-apk** — dentro vem o `app-debug.apk`.
5. Passe o APK para o celular e instale permitindo "instalar apps
   desconhecidos" para o app de arquivos/navegador usado.

### Assinatura: local × GitHub Actions

- O APK compilado localmente é assinado com a keystore própria
  `musicaspads.keystore` (guardada só nesta pasta, fora do Git).
  Atualizações por cima dele precisam da **mesma** chave.
- O APK do GitHub Actions sai como **debug**, assinado com a chave
  de debug gerada no workflow. Como a assinatura é diferente, para
  instalar o APK do Actions por cima do local (ou vice-versa) pode
  ser preciso **desinstalar antes** — e desinstalar apaga os dados
  guardados no aparelho.
- Para o Actions assinar com a mesma chave depois: cadastre a
  keystore em base64 como secret do repositório
  (Settings → Secrets and variables → Actions), ex.:
  `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`,
  `KEY_PASSWORD`, e ajuste o workflow para decodificar a keystore e
  rodar `assembleRelease` com `signingConfig` lendo esses secrets.
  Nunca coloque a keystore nem as senhas direto no código.

## Compilar localmente

Com Gradle (JDK 17 + Android SDK):

```bash
./gradlew assembleDebug
# APK em app/build/outputs/apk/debug/app-debug.apk
```

Sem Gradle, com as ferramentas do SDK (aapt2/javac/d8/apksigner):

```bash
./build-local.sh
# APK em ./musicas-e-pads.apk, assinado com musicaspads.keystore
```

## Versão 1.1 — dados do Pablo embutidos (seed)

Esta versão abre já com o acervo real do Pablo: músicas, playlists
(com tom, BPM e sequência por música), Worship Pad (24 tons),
AdoracionDulce (15 seções) e os kits BigMono (13 peças) e
JF80' acoustic (16 peças), com todos os áudios em
`app/src/main/assets/seed/`. Na primeira abertura a seed entra no
armazenamento do aparelho; se já houver dados da v1, ela só
acrescenta o que falta, sem apagar nem sobrescrever o que ele criou.

> ⚠️ **Privacidade:** a pasta `seed/` contém dados e áudios
> pessoais do Pablo. **Não suba este projeto para repositório
> público). Código e workflow podem ir para repo público, mas a
> seed pessoal só em **repositório privado**. Para compilar no
> GitHub Actions com os dados dentro, o repositório precisa ser
> privado e conter a pasta `seed/`.
