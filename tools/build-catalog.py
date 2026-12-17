#!/usr/bin/env python3
"""Atualiza catalog.json a partir da biblioteca pública.
O navegador não consegue listar a biblioteca direto (o Google não libera
essa leitura para sites), então esta lista é gerada aqui e servida junto
do app. Os arquivos em si baixam direto da biblioteca."""
import base64, json, os, re, sys, urllib.request
from datetime import datetime, timezone
from html import unescape

# Identificador da biblioteca vem de segredo do GitHub Actions
# (Settings > Secrets and variables > Actions > DRIVE_FOLDER_ID),
# nunca fica escrito neste repositório público.
ROOT = os.environ.get("DRIVE_FOLDER_ID", "")

def enc(s):
    return base64.b64encode(bytes(b ^ 0x5A for b in s.encode())).decode()

def listing(folder_id):
    url = f"https://drive.google.com/embeddedfolderview?id={folder_id}#list"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    html = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "replace")
    entries = []
    for m in re.finditer(r'id="entry-([\w-]+)".*?flip-entry-title">([^<]+)</div>', html, re.S):
        entries.append({"id": m.group(1), "name": unescape(m.group(2)).strip()})
    return entries

def main():
    if not ROOT:
        print("DRIVE_FOLDER_ID não configurado; catálogo mantido", file=sys.stderr)
        return 1
    folders = {}
    root = listing(ROOT)
    if not root:
        print("biblioteca vazia ou inacessível; mantendo catálogo atual", file=sys.stderr)
        return 1
    folders["root"] = [{"id": enc(e["id"]), "name": e["name"]} for e in root]
    for e in root:
        if "." not in e["name"]:  # subpasta
            try:
                folders[enc(e["id"])] = [{"id": enc(x["id"]), "name": x["name"]} for x in listing(e["id"])]
            except Exception as ex:
                print(f"pasta {e['name']}: {ex}", file=sys.stderr)
    catalog = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "folders": folders, "encoded": True,
    }
    with open("catalog.json", "w", encoding="utf-8") as f:
        json.dump(catalog, f, ensure_ascii=False, separators=(",", ":"))
    total = sum(len(v) for v in folders.values())
    print(f"catalog.json: {len(folders)} pastas, {total} itens")
    return 0

if __name__ == "__main__":
    sys.exit(main())
