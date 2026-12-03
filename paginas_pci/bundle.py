"""
paginas_pci.bundle
==================
Localiza os arquivos do bundle React gerado pelo Vite (frontend/ → build).

O Vite grava nomes com hash e um manifest em
static/paginas_pci/dist/.vite/manifest.json. Este módulo lê esse manifest
para o shell saber quais <script>/<link> incluir e para o Service Worker
saber o que pré-cachear. O resultado é recarregado quando o arquivo muda
(útil com `npm run dev:build` em desenvolvimento).
"""

import json
import logging
from pathlib import Path

logger = logging.getLogger(__name__)

DIRETORIO_STATIC = "paginas_pci/dist"
ENTRADA = "src/main.tsx"

_MANIFEST = Path(__file__).resolve().parent / "static" / DIRETORIO_STATIC / ".vite" / "manifest.json"
_FILA_SW = Path(__file__).resolve().parent / "static" / "paginas_pci" / "dist-sw" / "fila-sw.js"
_cache = {"mtime": None, "manifest": {}}


def _manifest():
    try:
        mtime = _MANIFEST.stat().st_mtime
    except FileNotFoundError:
        logger.error(
            "paginas_pci: bundle do frontend não encontrado (%s). "
            "Rode `npm ci && npm run build` em paginas_pci/frontend.", _MANIFEST,
        )
        return {}
    if _cache["mtime"] != mtime:
        _cache["manifest"] = json.loads(_MANIFEST.read_text(encoding="utf-8"))
        _cache["mtime"] = mtime
    return _cache["manifest"]


def _caminho(arquivo):
    return f"{DIRETORIO_STATIC}/{arquivo}"


def entrada():
    """{"js": "...", "css": [...]} relativos ao STATIC_URL, ou None sem build."""
    item = _manifest().get(ENTRADA)
    if not item:
        return None
    return {
        "js": _caminho(item["file"]),
        "css": [_caminho(c) for c in item.get("css", [])],
    }


def todos_os_arquivos():
    """Todos os arquivos do bundle (JS, chunks, CSS, fontes) — para pré-cache offline."""
    arquivos = set()
    for item in _manifest().values():
        arquivos.add(item["file"])
        arquivos.update(item.get("css", []))
        arquivos.update(item.get("assets", []))
    return sorted(_caminho(a) for a in arquivos)


def versao():
    """Identificador do build atual (hash do arquivo de entrada)."""
    item = _manifest().get(ENTRADA)
    return item["file"].rsplit("/", 1)[-1] if item else "sem-build"


def codigo_fila_sw():
    """
    Código da fila offline de formulários para o Service Worker (build IIFE
    de frontend/src/fila/sw.ts, que define `PaginasPCIFila`). O sw.js o
    embute; "" sem build (o SW não esvazia a fila; a página continua esvaziando).
    """
    try:
        return _FILA_SW.read_text(encoding="utf-8")
    except FileNotFoundError:
        logger.warning(
            "paginas_pci: %s ausente — o SW não enviará formulários pendentes. "
            "Rode `npm run build` em paginas_pci/frontend.", _FILA_SW,
        )
        return ""
