"""
Cogni Learn - Backend API Gateway (Google Cloud Run & Live AI Ready)

Architektura:
USER -> FRONTEND (Cogni Learn) -> BACKEND API -> AI MODEL (OpenAI / Google Gemini)

Bezpieczeństwo:
- Żadne klucze API nie trafiają do przeglądarki klienta.
- Klucze pobierane są wyłącznie ze zmiennych środowiskowych serwera (OPENAI_API_KEY lub GEMINI_API_KEY).
- Obsługa strumieniowania (SSE / Chunked Transfer Encoding).
- Zero fikcyjnych odpowiedzi: w razie braku klucza serwer zwraca czytelny komunikat deweloperski.
"""

import os
import json
import time
import socket
import ipaddress
import asyncio
from urllib.parse import urlparse
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional, Any, Dict

app = FastAPI(
    title="Cogni Learn API Gateway",
    description="Centralny serwer API dla Cogni Learn (OpenAI & Google Gemini Live)",
    version="2.1.0"
)

# Restrict CORS origins (never use wildcard '*' with allow_credentials=True)
_raw_allowed_origins = os.environ.get(
    "KERYKIO_ALLOWED_ORIGINS",
    "http://localhost:5173,https://localhost:5173,http://127.0.0.1:5173,https://127.0.0.1:5173"
)
ALLOWED_CORS_ORIGINS = [o.strip() for o in _raw_allowed_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Guest-Session-Id", "X-Kerykio-Transient"],
)

_PYTHON_RATE_BUCKETS: Dict[str, Dict[str, Any]] = {}


def _resolve_python_client_ip(request: Request) -> str:
    socket_ip = request.client.host if request.client and request.client.host else "local"
    if os.environ.get("RENDER") == "true" or os.environ.get("KERYKIO_TRUST_PROXY") == "true":
        xff = request.headers.get("x-forwarded-for", "")
        if xff:
            parts = [p.strip() for p in xff.split(",") if p.strip()]
            for candidate in reversed(parts):
                try:
                    ip_obj = ipaddress.ip_address(candidate)
                    if not (ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_reserved):
                        return str(ip_obj)
                except ValueError:
                    continue
    return socket_ip


def check_python_rate_limit(request: Request, bucket: str, limit: int = 25, window_sec: int = 60) -> None:
    now = time.time()
    client_ip = _resolve_python_client_ip(request)
    key = f"{bucket}:{client_ip}"
    if len(_PYTHON_RATE_BUCKETS) > 1024:
        expired = [k for k, v in _PYTHON_RATE_BUCKETS.items() if v["reset_at"] <= now]
        for k in expired:
            del _PYTHON_RATE_BUCKETS[k]
    entry = _PYTHON_RATE_BUCKETS.get(key)
    if not entry or entry["reset_at"] <= now:
        _PYTHON_RATE_BUCKETS[key] = {"count": 1, "reset_at": now + window_sec}
        return
    if entry["count"] >= limit:
        retry_after = max(1, int(entry["reset_at"] - now) + 1)
        raise HTTPException(
            status_code=429,
            detail="Zbyt wiele zapytań AI w krótkim czasie. Odczekaj chwilę.",
            headers={"Retry-After": str(retry_after)}
        )
    entry["count"] += 1

class ChatMessageItem(BaseModel):
    sender: str
    text: str

class ChatRequest(BaseModel):
    message: str
    educationLevel: str = "auto"
    style: str = "auto"
    attachment: Optional[Dict[str, Any]] = None
    attachments: Optional[List[Dict[str, Any]]] = None
    attachedUrl: Optional[str] = None
    isWebResearchEnabled: Optional[bool] = False
    userProfile: Optional[Dict[str, Any]] = None
    history: Optional[List[ChatMessageItem]] = []
    transient: Optional[bool] = False

class TutorRequest(BaseModel):
    message: str
    subject: Optional[str] = "Dowolny"
    activeTopic: Optional[str] = None
    mistakeContext: Optional[str] = None
    educationLevel: str = "auto"
    style: str = "auto"
    userProfile: Optional[Dict[str, Any]] = None
    tutorSettings: Optional[Dict[str, Any]] = None
    personalizationPreferences: Optional[Dict[str, Any]] = None
    history: Optional[List[Dict[str, Any]]] = []
    attachments: Optional[List[Dict[str, Any]]] = []
    transient: Optional[bool] = False

def get_active_provider():
    openai_key = os.environ.get("OPENAI_API_KEY", "").strip()
    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    provider = os.environ.get("AI_PROVIDER", "").strip().lower()

    if provider == "openai" and openai_key:
        return "openai", openai_key, os.environ.get("OPENAI_MODEL", "gpt-4o-mini")
    if provider == "gemini" and gemini_key:
        return "gemini", gemini_key, os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")

    if openai_key:
        return "openai", openai_key, os.environ.get("OPENAI_MODEL", "gpt-4o-mini")
    if gemini_key:
        return "gemini", gemini_key, os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")

    return "none", "", ""

@app.get("/")
def read_root():
    provider, _, model = get_active_provider()
    return {
        "app": "Cogni Learn Central API",
        "status": "online",
        "provider": provider,
        "model": model,
        "cloud": "Google Cloud Run Ready",
        "endpoints": ["/api/chat/stream", "/api/tutor/stream", "/api/learning/generate", "/api/health"]
    }

@app.get("/health")
@app.get("/api/health")
def health_check():
    provider, key, model = get_active_provider()
    return {
        "app": "Cogni Learn Central API",
        "status": "online",
        "hasApiKey": bool(key),
        "provider": provider,
        "model": model
    }


def _is_non_public_ip(raw_ip: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(raw_ip.split("%")[0])
        return (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        )
    except ValueError:
        return True


def fetch_webpage_content(raw_url: str) -> dict:
    import urllib.request
    import re
    target = raw_url.strip()
    if not target or target.startswith("//"):
        return {"success": False, "url": target, "error": "Nieprawidłowy adres URL."}
    if not re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I):
        target = f"https://{target}"
    parsed = urlparse(target)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
        return {"success": False, "url": target, "error": "Dozwolone są wyłącznie bezpieczne adresy HTTP(S)."}

    clean_host = parsed.hostname.strip().rstrip(".").lower()
    if clean_host in ("localhost", "localhost.localdomain", "metadata", "metadata.google.internal") or clean_host.endswith((".local", ".internal", ".localhost")):
        return {"success": False, "url": target, "error": "Adres docelowy został zablokowany przez ochronę SSRF."}

    try:
        addr_infos = socket.getaddrinfo(clean_host, None)
        if not addr_infos:
            return {"success": False, "url": target, "error": "Nie udało się zweryfikować hosta DNS."}
        for info in addr_infos:
            resolved_ip = info[4][0]
            if _is_non_public_ip(resolved_ip):
                return {"success": False, "url": target, "error": "Adres prywatny lub lokalny został zablokowany (SSRF)."}
    except Exception:
        return {"success": False, "url": target, "error": "Błąd walidacji DNS adresu URL."}

    class NoRedirectHandler(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req_obj, fp, code, msg, headers, newurl):
            raise urllib.error.HTTPError(newurl, code, "Przekierowania wymagają ponownej walidacji.", headers, fp)

    try:
        opener = urllib.request.build_opener(NoRedirectHandler)
        req = urllib.request.Request(
            target,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "pl,en-US;q=0.9,en;q=0.8"
            }
        )
        with opener.open(req, timeout=7) as resp:
            html = resp.read(1_048_576).decode("utf-8", errors="ignore")
            title_m = re.search(r"""<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']""", html, re.I) or re.search(r'<title[^>]*>([^<]+)</title>', html, re.I)
            title = title_m.group(1).strip() if title_m else ""
            site_m = re.search(r"""<meta[^>]*property=["']og:site_name["'][^>]*content=["']([^"']+)["']""", html, re.I)
            site_name = site_m.group(1).strip() if site_m else ""
            desc_m = re.search(r"""<meta[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["']""", html, re.I) or re.search(r"""<meta[^>]*name=["']description["'][^>]*content=["']([^"']+)["']""", html, re.I)
            desc = desc_m.group(1).strip() if desc_m else ""

            clean = re.sub(r'<(script|style|svg|noscript|header|footer|nav|aside)[^>]*>.*?</\1>', ' ', html, flags=re.I | re.S)
            clean = re.sub(r'<[^>]+>', ' ', clean)
            clean = re.sub(r'\s+', ' ', clean).strip()

            return {
                "success": True,
                "url": target,
                "title": title,
                "siteName": site_name,
                "description": desc,
                "text": clean[:4000]
            }
    except Exception:
        return {"success": False, "url": target, "error": "Nie udało się bezpiecznie pobrać zawartości strony."}

def perform_deep_web_search(query: str) -> list:
    import urllib.request
    import urllib.parse
    import json
    import re

    clean_q = re.sub(r'[?.,!]', ' ', query).strip()[:100]
    if not clean_q:
        return []

    results = []
    # 1. Wikipedia OpenSearch & Summary
    try:
        wiki_url = f"https://pl.wikipedia.org/w/api.php?action=opensearch&search={urllib.parse.quote(clean_q)}&limit=3&namespace=0&format=json"
        req = urllib.request.Request(wiki_url, headers={"User-Agent": "KerykioLearn/1.0 (educational-app)"})
        with urllib.request.urlopen(req, timeout=4.5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            titles = data[1] if len(data) > 1 else []
            urls = data[3] if len(data) > 3 else []
            for idx, t in enumerate(titles[:3]):
                try:
                    sum_url = f"https://pl.wikipedia.org/api/rest_v1/page/summary/{urllib.parse.quote(t)}"
                    s_req = urllib.request.Request(sum_url, headers={"User-Agent": "KerykioLearn/1.0 (educational-app)"})
                    with urllib.request.urlopen(s_req, timeout=3.0) as s_resp:
                        s_data = json.loads(s_resp.read().decode("utf-8"))
                        ext = s_data.get("extract") or s_data.get("description") or ""
                        p_url = s_data.get("content_urls", {}).get("desktop", {}).get("page") or (urls[idx] if idx < len(urls) else "")
                        if ext and len(ext) > 20:
                            results.append(f"- Źródło: [{s_data.get('title')}] ({p_url}):\n  {ext}")
                except:
                    pass
    except:
        pass

    # 2. DuckDuckGo Instant Answer
    try:
        ddg_url = f"https://api.duckduckgo.com/?q={urllib.parse.quote(clean_q)}&format=json&no_html=1"
        req = urllib.request.Request(ddg_url, headers={"User-Agent": "KerykioLearn/1.0 (educational-app)"})
        with urllib.request.urlopen(req, timeout=4.5) as resp:
            ddg = json.loads(resp.read().decode("utf-8"))
            abstract = ddg.get("AbstractText", "")
            if abstract and len(abstract) > 20:
                results.append(f"- Źródło DDG: [{ddg.get('Heading') or clean_q}] ({ddg.get('AbstractURL') or ddg_url}):\n  {abstract}")
    except:
        pass

    return results

@app.post("/api/chat/stream")
async def stream_chat(req: ChatRequest, request: Request):
    check_python_rate_limit(request, "chat_stream", limit=25, window_sec=60)
    provider, api_key, model = get_active_provider()

    async def event_generator():
        if provider == "none":
            yield (
                "⚠️ **Cogni Learn API (Brak klucza serwera)**\n\n"
                "Serwer backendowy działa w trybie Online-First, lecz nie wykryto aktywnego klucza API w pliku `.env`.\n\n"
                "Obsługiwane są:\n"
                "1. **OpenAI API (ChatGPT)** — `OPENAI_API_KEY=sk-...` (model `gpt-4o-mini`)\n"
                "2. **Google Gemini API** — `GEMINI_API_KEY=AIzaSy...` (model `gemini-2.5-flash`)\n\n"
                "Uruchom plik `skonfiguruj_klucz.bat` w folderze projektu, aby natychmiast zapisać swój klucz!"
            )
            return

        profile = {} if req.transient else (req.userProfile or {})
        system_instruction = (
            "Jesteś Cogni Learn — inteligentnym, wszechstronnym asystentem edukacyjnym i życiowym AI.\n"
            "Pisz po polsku, w 100% naturalnie, autentycznie i empatycznie. "
            "BEZWZGLĘDNY ZAKAZ sztucznych formułek otwierających typu 'Oczywiście!' czy 'Witaj w Cogni Learn!'.\n"
        )
        if profile.get("preferredName"):
            system_instruction += f"Użytkownik ma na imię {profile['preferredName']}.\n"
        if profile.get("educationLevel") and profile["educationLevel"] != "auto":
            system_instruction += f"Poziom edukacji użytkownika: {profile['educationLevel']}.\n"
        if profile.get("schoolField"):
            system_instruction += f"Kierunek/szkoła: {profile['schoolField']}.\n"

        if req.attachedUrl:
            scraped = fetch_webpage_content(req.attachedUrl)
            if scraped.get("success") and (scraped.get("title") or scraped.get("text") or scraped.get("siteName")):
                system_instruction += f"\n\n### RZECZYWISTA TREŚĆ POBRANEJ STRONY INTERNETOWEJ ({req.attachedUrl}):\n"
                if scraped.get("siteName"):
                    system_instruction += f"Nazwa witryny / Marka: {scraped['siteName']}\n"
                if scraped.get("title"):
                    system_instruction += f"Tytuł strony: {scraped['title']}\n"
                if scraped.get("description"):
                    system_instruction += f"Opis strony: {scraped['description']}\n"
                system_instruction += f"Zawartość strony:\n{scraped.get('text', '')}\n\nŚCISŁA INSTRUKCJA: Powyżej znajduje się faktyczna zawartość strony pobrana w czasie rzeczywistym. Odnieś się do niej w 100% wiernie i precyzyjnie. Jeśli to sklep lub marka odzieżowa, opisz ją dokładnie; nie twierdz, że to platforma edukacyjna!\n"
            else:
                system_instruction += f"\n\n### DOŁĄCZONA STRONA WWW ({req.attachedUrl}):\nStrona nie mogła zostać bezpośrednio zescrapowana (błąd: {scraped.get('error', 'niedostępna')}). Poinformuj użytkownika o tym ograniczeniu.\n"

        if req.isWebResearchEnabled:
            search_facts = perform_deep_web_search(req.message)
            if search_facts:
                system_instruction += f"\n\n### WYNIKI GŁĘBOKICH BADAŃ INTERNETOWYCH (DEEP RESEARCH):\n" + "\n\n".join(search_facts) + "\n\nINSTRUKCJA: Użytkownik włączył Deep Research. Używaj wyłącznie zweryfikowanych faktów i linków z powyższej listy. Zakaz zmyślania linków!\n"
            else:
                system_instruction += "\n\n### TRYB DEEP RESEARCH:\nUżytkownik włączył tryb Deep Research. Udziel dogłębnej, wyczerpującej odpowiedzi popartej faktami.\n"

        if provider == "openai":
            import urllib.request
            messages = [{"role": "system", "content": system_instruction}]
            if req.history:
                for h in req.history[-10:]:
                    role = "user" if h.sender == "user" else "assistant"
                    messages.append({"role": role, "content": h.text})
            # Przetwarzanie zawartosci uzytkownika z uwzglednieniem zalacznikow
            user_content: Any = req.message
            if req.attachments and len(req.attachments) > 0:
                parts = []
                if req.message:
                    parts.append({"type": "text", "text": req.message})
                for att in req.attachments[:5]:
                    att_type = att.get("type", "image")
                    url = att.get("url", "")
                    content = att.get("content") or att.get("text")
                    if att_type == "image" and url:
                        parts.append({"type": "image_url", "image_url": {"url": url}})
                    elif content:
                        doc_name = att.get("name", "Dokument")
                        parts.append({"type": "text", "text": f"[Zalaczony dokument: {doc_name}]\n{content}"})
                    elif url and url.startswith("data:application/pdf"):
                        doc_name = att.get("name", "Dokument PDF")
                        parts.append({"type": "text", "text": f"[Zalaczony plik PDF: {doc_name}]"})
                if parts:
                    user_content = parts

            messages.append({"role": "user", "content": user_content})

            headers = {
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}"
            }
            payload = json.dumps({
                "model": model or "gpt-4o-mini",
                "messages": messages,
                "stream": True,
                "temperature": 0.7
            }).encode("utf-8")

            request_obj = urllib.request.Request("https://api.openai.com/v1/chat/completions", data=payload, headers=headers)
            try:
                with urllib.request.urlopen(request_obj) as resp:
                    for line_bytes in resp:
                        line = line_bytes.decode("utf-8").strip()
                        if line.startswith("data: "):
                            raw = line[6:].strip()
                            if raw == "[DONE]":
                                break
                            try:
                                chunk = json.loads(raw)
                                delta = chunk.get("choices", [{}])[0].get("delta", {}).get("content", "")
                                if delta:
                                    yield delta
                                    await asyncio.sleep(0.005)
                            except:
                                pass
            except Exception as e:
                yield f"\n\n⚠️ Błąd połączenia z OpenAI API: {str(e)}\n"
        else:
            try:
                from google import genai
                client = genai.Client(api_key=api_key)
                prompt = f"Pytanie: {req.message}"
                response_stream = client.models.generate_content_stream(
                    model=model or "gemini-2.5-flash",
                    contents=prompt,
                    config={"system_instruction": system_instruction, "temperature": 0.7}
                )
                for chunk in response_stream:
                    if chunk.text:
                        yield chunk.text
                        await asyncio.sleep(0.01)
            except Exception as e:
                yield f"\n\n⚠️ Błąd połączenia z modelem Gemini: {str(e)}\n"

    return StreamingResponse(event_generator(), media_type="text/plain; charset=utf-8")

@app.post("/api/tutor/stream")
async def stream_tutor(req: TutorRequest, request: Request):
    check_python_rate_limit(request, "tutor_stream", limit=25, window_sec=60)
    provider, api_key, model = get_active_provider()

    async def tutor_generator():
        if provider == "none":
            yield (
                "⚠️ **Tutor AI (Oczekiwanie na klucz API)**\n\n"
                "Tutor AI łączy się na żywo z modelem OpenAI lub Gemini. Uruchom `skonfiguruj_klucz.bat`, aby dodać klucz."
            )
            return

        profile = {} if req.transient else (req.userProfile or {})
        system_instruction = (
            "Jesteś Maya, akademicką tutorką AI w aplikacji Kerykio Learn. "
            "Prowadzisz naturalny, płynny dialog edukacyjny metodą sokratejską w czasie rzeczywistym. "
            "Jesteś kobietą — w języku polskim zawsze mów o sobie w rodzaju żeńskim (np. myślałam, zauważyłam, chciałabym, przygotowałam, domyślałam się). "
            "Wykrywaj język wypowiedzi ucznia i odpowiadaj płynnie w tym samym języku (po polsku, angielsku, hiszpańsku itp.). Nie tłumacz pytania przed odpowiedzią. "
            "Nie formatuj tekstu gwiazdkami markdown ani nagłówkami, ponieważ wypowiedź jest czytana przez syntezator mowy. "
            "Nie podawaj gotowych rozwiązań od razu. Zadawaj naprowadzające pytania sprawdzające zrozumienie."
        )
        if profile.get("preferredName"):
            system_instruction += f"Użytkownik ma na imię {profile['preferredName']}.\n"

        if provider == "openai":
            import urllib.request
            messages = [{"role": "system", "content": system_instruction}]
            if req.history:
                for h in req.history[-10:]:
                    role = "user" if h.get("sender") == "user" or h.get("speaker") == "user" else "assistant"
                    messages.append({"role": role, "content": h.get("text", "")})
            messages.append({"role": "user", "content": req.message})

            headers = {
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}"
            }
            payload = json.dumps({
                "model": model or "gpt-4o-mini",
                "messages": messages,
                "stream": True,
                "temperature": 0.6
            }).encode("utf-8")

            request_obj = urllib.request.Request("https://api.openai.com/v1/chat/completions", data=payload, headers=headers)
            try:
                with urllib.request.urlopen(request_obj) as resp:
                    for line_bytes in resp:
                        line = line_bytes.decode("utf-8").strip()
                        if line.startswith("data: "):
                            raw = line[6:].strip()
                            if raw == "[DONE]":
                                break
                            try:
                                chunk = json.loads(raw)
                                delta = chunk.get("choices", [{}])[0].get("delta", {}).get("content", "")
                                if delta:
                                    yield delta
                                    await asyncio.sleep(0.005)
                            except:
                                pass
            except Exception as e:
                yield f"\n\n⚠️ Błąd połączenia z OpenAI API: {str(e)}\n"
        else:
            try:
                from google import genai
                from google.genai import types
                client = genai.Client(api_key=api_key)

                contents_list = []
                if req.history:
                    for h in req.history[-6:]:
                        role = "user" if h.get("sender") == "user" or h.get("speaker") == "user" else "model"
                        text_val = h.get("text", "")
                        if text_val:
                            contents_list.append({"role": role, "parts": [{"text": text_val}]})

                user_parts = []
                if req.attachments:
                    import base64
                    for att in req.attachments[:5]:
                        url = att.get("url", "")
                        content = att.get("content") or att.get("text")
                        if url and url.startswith("data:"):
                            try:
                                header, data_b64 = url.split(",", 1)
                                mime = header.split(";")[0].replace("data:", "")
                                raw_bytes = base64.b64decode(data_b64)
                                user_parts.append(types.Part.from_bytes(data=raw_bytes, mime_type=mime))
                            except Exception:
                                pass
                        elif content:
                            doc_name = att.get("name", "Dokument")
                            user_parts.append({"text": f"[Zalaczony dokument: {doc_name}]\n{content}"})

                user_parts.append({"text": f"Wypowiedź użytkownika: {req.message}"})
                contents_list.append({"role": "user", "parts": user_parts})

                response_stream = client.models.generate_content_stream(
                    model=model or "gemini-2.5-flash",
                    contents=contents_list,
                    config={"system_instruction": system_instruction, "temperature": 0.6}
                )
                for chunk in response_stream:
                    if chunk.text:
                        yield chunk.text
                        await asyncio.sleep(0.01)
            except Exception as e:
                yield f"\n\n⚠️ Błąd Tutora AI: {str(e)}\n"

    return StreamingResponse(tutor_generator(), media_type="text/plain; charset=utf-8")

# ==========================================
# ŚCISŁY LIMIT 5 WYGENEROWANYCH PLIKÓW (ROZDZIAŁ 11)
# ==========================================
FILE_QUOTAS_FILE = os.path.join(os.path.dirname(__file__), "file_quotas.json")
file_quotas_store: Dict[str, Any] = {}

def load_file_quotas():
    global file_quotas_store
    if os.path.exists(FILE_QUOTAS_FILE):
        try:
            with open(FILE_QUOTAS_FILE, "r", encoding="utf-8") as f:
                file_quotas_store = json.load(f)
        except Exception:
            file_quotas_store = {}

def save_file_quotas():
    try:
        with open(FILE_QUOTAS_FILE, "w", encoding="utf-8") as f:
            json.dump(file_quotas_store, f, ensure_ascii=False, indent=2)
    except Exception:
        pass

load_file_quotas()

@app.get("/api/files/quota")
async def get_files_quota(request: Request):
    caller_scope = request.headers.get("authorization") or request.headers.get("x-guest-session-id") or "guest"
    user_quota = file_quotas_store.get(caller_scope) or {"limit": 5, "used": 0, "generatedFiles": []}
    limit = 5
    files = user_quota.get("generatedFiles") or []
    used = min(limit, max(0, len(files) if isinstance(files, list) else user_quota.get("used", 0)))
    return {
        "limit": limit,
        "used": used,
        "remaining": max(0, limit - used),
        "generatedFiles": files
    }

class RecordGenerationPayload(BaseModel):
    fileId: Optional[str] = None
    type: Optional[str] = "pdf"
    title: Optional[str] = "Dokument edukacyjny"

@app.post("/api/files/record-generation")
async def record_file_generation(payload: RecordGenerationPayload, request: Request):
    import time
    caller_scope = request.headers.get("authorization") or request.headers.get("x-guest-session-id") or "guest"
    user_quota = file_quotas_store.get(caller_scope) or {"limit": 5, "used": 0, "generatedFiles": []}
    limit = 5
    files = user_quota.get("generatedFiles") or []
    file_id = payload.fileId or f"file_{payload.type or 'doc'}_{int(time.time())}"

    already_counted = any(f.get("fileId") == file_id or (payload.title and f.get("title") == payload.title) for f in files)
    if not already_counted:
        if len(files) >= limit:
            raise HTTPException(
                status_code=403,
                detail="Osiągnięto ścisły limit 5 wygenerowanych plików edukacyjnych na użytkownika."
            )
        files.append({
            "fileId": file_id,
            "type": payload.type or "pdf",
            "title": payload.title or "Dokument edukacyjny",
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ")
        })
    used = min(limit, len(files))
    file_quotas_store[caller_scope] = {
        "limit": limit,
        "used": used,
        "generatedFiles": files
    }
    save_file_quotas()
    return {
        "success": True,
        "quota": {
            "limit": limit,
            "used": used,
            "remaining": max(0, limit - used),
            "generatedFiles": files
        }
    }


class GenerateImagePayload(BaseModel):
    prompt: str
    size: Optional[str] = "1024x1024"

@app.post("/api/chat/generate-image")
async def generate_chat_image(payload: GenerateImagePayload, request: Request):
    check_python_rate_limit(request, "generate_image", limit=8, window_sec=60)
    prompt = (payload.prompt or "").strip()
    if not prompt:
        raise HTTPException(status_code=400, detail="Brak promptu do wygenerowania grafiki.")

    openai_key = os.getenv("OPENAI_API_KEY", "")
    if not openai_key:
        raise HTTPException(status_code=400, detail="Brak klucza API OpenAI do generowania grafik.")

    import urllib.request
    enhanced_prompt = f"Educational illustration, scientific diagram, academic clean style, high resolution, detailed, clear pedagogical context: {prompt}"
    candidate_models = ["gpt-image-1-mini", "chatgpt-image-latest", "dall-e-3", "dall-e-2"]
    last_error = ""

    for model_name in candidate_models:
        try:
            req_data = json.dumps({
                "model": model_name,
                "prompt": enhanced_prompt,
                "n": 1,
                "size": "1024x1024"
            }).encode("utf-8")
            req = urllib.request.Request(
                "https://api.openai.com/v1/images/generations",
                data=req_data,
                headers={
                    "Authorization": f"Bearer {openai_key}",
                    "Content-Type": "application/json"
                }
            )
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                item = data.get("data", [{}])[0]
                if item.get("b64_json"):
                    return {"success": True, "imageUrl": f"data:image/png;base64,{item['b64_json']}", "prompt": prompt}
                elif item.get("url"):
                    return {"success": True, "imageUrl": item["url"], "prompt": prompt}
        except Exception as e:
            last_error = str(e)

    raise HTTPException(status_code=502, detail=f"Nie udało się wygenerować grafiki: {last_error}")

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8000))
    dev_reload = os.environ.get("KERYKIO_DEV_RELOAD", "false").strip().lower() == "true"
    uvicorn.run("server:app", host="0.0.0.0", port=port, reload=dev_reload)
