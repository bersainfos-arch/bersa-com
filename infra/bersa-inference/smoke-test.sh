#!/usr/bin/env bash
set -euo pipefail

# End-to-end text-generation check for the self-hosted BERSA inference server.
# The token is read from the environment and is never printed.
export BERSA_AI_BASE_URL="${BERSA_AI_BASE_URL:-http://127.0.0.1:8000}"
export BERSA_AI_MODEL="${BERSA_AI_MODEL:-bersa-core}"

if [[ -z "${BERSA_AI_INTERNAL_TOKEN:-}" ]]; then
  echo "ERREUR : définissez BERSA_AI_INTERNAL_TOKEN dans l'environnement." >&2
  exit 2
fi

python3 - <<'PY'
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

base = os.environ["BERSA_AI_BASE_URL"].rstrip("/")
model = os.environ["BERSA_AI_MODEL"]
token = os.environ["BERSA_AI_INTERNAL_TOKEN"]
parsed = urllib.parse.urlparse(base)
loopback = parsed.hostname in {"localhost", "127.0.0.1", "::1"}
if parsed.scheme != "https" and not (parsed.scheme == "http" and loopback):
    sys.exit("ERREUR : le serveur distant doit utiliser HTTPS.")

headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}

def request(path, data=None, timeout=120):
    body = None if data is None else json.dumps(data).encode("utf-8")
    req = urllib.request.Request(base + path, data=body, headers=headers, method="GET" if body is None else "POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        detail = error.read(500).decode("utf-8", "replace")
        sys.exit(f"ERREUR HTTP {error.code} sur {path} : {detail}")
    except Exception as error:
        sys.exit(f"ERREUR de connexion sur {path} : {type(error).__name__}")

models = request("/v1/models", timeout=15)
available = [item.get("id") for item in models.get("data", []) if isinstance(item, dict)]
if model not in available:
    sys.exit(f"ERREUR : modèle attendu « {model} » absent. Modèles servis : {available}")

result = request("/v1/chat/completions", {
    "model": model,
    "messages": [
        {"role": "system", "content": "Tu es BERSA AI. Réponds brièvement et clairement en français."},
        {"role": "user", "content": "Écris exactement : BERSA_CORE_OK"},
    ],
    "temperature": 0,
    "max_tokens": 32,
    "stream": False,
})
choices = result.get("choices", [])
text = choices[0].get("message", {}).get("content", "") if choices else ""
if not isinstance(text, str) or not text.strip():
    sys.exit("ERREUR : le serveur a répondu, mais aucun texte n'a été généré.")
print("SUCCÈS : modèle privé présent et génération de texte réelle confirmée.")
print("Modèle :", model)
print("Réponse :", text.strip()[:200])
PY
