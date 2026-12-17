# Músicas e Pads — multiplataforma

Um único núcleo HTML5 (`www/`, com seed embutida: 7 músicas (sem playlists de
exemplo), Worship Pad 24 tons, AdoracionDulce 15 seções,
kits BigMono e JF80, 198 áudios .opus) roda em todas as plataformas.
Base desta cópia: **Android v1.19** (busca primeiro no Drive,
presets, tags, onboarding, slots multi-tons, gestos). No iOS, a
ponte nativa é `www/ios-bridge.js` (Capacitor HTTP/Filesystem/Share),
com a mesma interface das pontes do Android.

Nome ainda é **Músicas e Pads** (nome mais vendável não escolhido:
LouvaPad / PadWorship / CultoPlay / Levada).

## Android
Projeto separado: `~/workspace/musicas-e-pads-android/` (APK v1.3/v1.4).

## Linux (compilado aqui)
Electron + electron-builder:

```bash
npm install
npx electron-builder --linux AppImage deb
```

Gera `dist/*.AppImage` (roda em qualquer distro, sem instalar) e
`dist/*.deb` (Ubuntu/Debian). Teclado: setas = Main/Fill, espaço =
liga/encerra o pad; trackpad dois dedos rola a letra e troca de música.

## macOS (pronto para compilar no GitHub)
Mesmo projeto Electron. Daqui do Linux já saíram os `.zip` sem
assinatura para Intel (x64) e Apple Silicon (arm64), em
`~/workspace/your_files/musicas-e-pads-desktop/`. Quem baixar abre
com **clique direito > Abrir** (Gatekeeper bloqueia clique duplo em
app não assinado). Workflow `.github/workflows/build-mac.yml`
(runner macos) gera também `.dmg`.
Assinatura + notarização, para abrir normal e vender, exigem conta
**Apple Developer (US$ 99/ano)** e os certificados como secrets do
repositório. Build de Mac não foi testado em Mac de verdade.

## iOS (projeto pronto, compila no GitHub)
Capacitor em `ios-capacitor/`, apontando para o mesmo `../www`
(seed, gestos de um/dois dedos e armazenamento offline inclusos).
Workflow `.github/workflows/build-ios.yml` compila no runner macOS
com Xcode e gera **IPA sem assinatura** (`musicas-e-pads-v1.19-unsigned.ipa`,
artefato da execução), para sideload via SideStore/AltStore com
Apple ID gratuito (renovar a cada 7 dias, máx. 3 apps). iOS mínimo
18.4 (áudio Opus). Passo a passo em
`~/workspace/your_files/musicas-e-pads-desktop/LEIA-ME-iOS.txt`.
Para público geral/vender: conta **Apple Developer (US$ 99/ano)**,
TestFlight/App Store. Nenhum IPA é gerado no Linux (sem Xcode).

## Atualizar o núcleo
Quando o Android mudar, copiar de novo
`app/src/main/assets/index.html` + `seed/` para `www/`, recolocar a
linha `<script src="ios-bridge.js"></script>` antes de `</body>` e
subir a versão em `package.json` / `ios-capacitor/package.json`,
alinhada com a do APK.
