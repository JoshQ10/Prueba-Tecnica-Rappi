"""Diagnóstico de la integración con Grok: prueba la petición por partes y muestra qué rechaza la API.

Uso (en Azure por SSH o en local con GROK_API_KEY en el entorno): python scripts/diagnose_grok.py
Nunca imprime la API key. Cada prueba es una llamada corta a la API (costo mínimo).
"""

import json
import os
import sys
from pathlib import Path

try:
    import httpx
except ModuleNotFoundError:  # en producción openai 3.x trae httpx2, no httpx
    import httpx2 as httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.chat import SYSTEM_PROMPT  # noqa: E402
from app.services.llm_providers import GROK_TOOLS  # noqa: E402

KEY = os.environ.get("GROK_API_KEY", "")
BASE = os.environ.get("GROK_BASE_URL", "https://api.grok.com/v1").rstrip("/")
MODEL = os.environ.get("LLM_MODEL") or "grok-4.7"
HEADERS = {"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"}


def show(name: str, resp: httpx.Response) -> None:
    body = resp.text.replace(KEY, "***") if KEY else resp.text
    print(f"[{resp.status_code}] {name}\n    {body[:600]}\n")


def post(name: str, path: str, payload: dict) -> None:
    show(name, httpx.post(f"{BASE}{path}", headers=HEADERS, json=payload, timeout=60))


def main() -> None:
    if not KEY:
        sys.exit("Falta GROK_API_KEY en el entorno")
    dirty = KEY != KEY.strip() or any(c in KEY for c in "\"' ")
    print(f"BASE={BASE} MODEL={MODEL} key_len={len(KEY)} empieza_con_xai={KEY.startswith('xai-')} sucia={dirty}\n")

    resp = httpx.get(f"{BASE}/models", headers=HEADERS, timeout=30)
    ids = [m.get("id") for m in resp.json().get("data", [])] if resp.status_code == 200 else []
    show("GET /models", resp) if resp.status_code != 200 else print(f"[200] GET /models -> {ids}\n")

    hello = [{"role": "user", "content": "Responde solo: ok"}]
    post("responses mínimo", "/responses", {"model": MODEL, "input": hello})
    post("responses + instructions", "/responses", {"model": MODEL, "instructions": SYSTEM_PROMPT, "input": hello})
    post("responses + reasoning", "/responses", {"model": MODEL, "input": hello, "reasoning": {"effort": "medium"}})
    post("responses + tools", "/responses", {"model": MODEL, "input": hello, "tools": GROK_TOOLS})
    for tool in GROK_TOOLS:
        post(f"responses + tool {tool['name']}", "/responses", {"model": MODEL, "input": hello, "tools": [tool]})

    chat_tools = [{"type": "function", "function": {k: v for k, v in t.items() if k != "type"}} for t in GROK_TOOLS]
    post("chat.completions + tools", "/chat/completions", {"model": MODEL, "messages": hello, "tools": chat_tools})
    print("Herramientas enviadas:\n" + json.dumps(GROK_TOOLS, ensure_ascii=False)[:1500])


if __name__ == "__main__":
    main()
