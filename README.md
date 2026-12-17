# Músicas e Pads

Letra, pad, bateria e música pronta para o culto.

**Abrir o app (PWA):** https://pablito331.github.io/musica-e-pads/

No iPhone: abre o link no Safari, toca em **Compartilhar** e depois em
**Adicionar à Tela de Início**. No Android: abre no Chrome e toca em
**Instalar app**. Na **primeira abertura** (com internet) o app baixa sozinho o
**pacote inicial**: pad em todos os tons, kit de bateria BigMono e
quatro ritmos versáteis, com progresso na tela — assim ele já abre
pronto para tocar. Se a conexão cair, ele continua de onde parou na
próxima tentativa, e em **Gerenciar** dá para completar ou baixar o
pacote inicial de novo. O resto da biblioteca (músicas prontas e
outros pads, loops e kits) a pessoa baixa só o que quiser. Tudo o que
foi baixado fica guardado no aparelho para usar sem internet no culto.

## O que tem neste repositório

- Raiz — o PWA publicado no GitHub Pages (`index.html`, `sw.js`,
  `manifest.webmanifest`, `catalog.json`).
- `android/` — projeto do APK Android.
- `desktop/` — projeto Windows, Linux e Mac (Electron) e iOS (Capacitor).
- `workflows-para-ativar/` — receitas de compilação automática (APK,
  Windows, Linux, Mac, IPA de iOS e atualização do catálogo). Para
  ativar, mover os `.yml` para `.github/workflows/` no GitHub; ver o
  LEIA-ME da pasta.

## Áudios e binários

Os áudios (pads, kits, slots) **não ficam neste repositório**: eles vêm da
biblioteca pública em tempo de uso: o pacote inicial baixa na
primeira abertura e o resto só quando a pessoa escolhe, sempre
guardado no aparelho. Por isso o repositório é só
código em texto.

Os programas prontos (APK, executável do Windows, AppImage, Mac e IPA)
são gerados pelos workflows do GitHub Actions e ficam como artefatos de
cada compilação (aba **Actions**), ou em **Releases** quando publicados.
A chave de assinatura do Android também não fica aqui: o APK do Actions
sai com assinatura de teste; o APK oficial é assinado fora do GitHub.
