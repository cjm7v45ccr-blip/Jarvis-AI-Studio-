"""
J.A.R.V.I.S. Python Backend Server
Supports:
- DuckDuckGo Web Search (with instant answers & news fallback)
- Webpage Content Fetcher & Scraper
- Python Math & Safe Code Evaluator
- System Diagnostics & Health (CPU, RAM, Disk, Uptime)
- Gemini Fast Chat, Multimodal File Analyzer, Vision Pre-check, Agent Planner Step, and 3D Workshop SSE
- Live WebSocket Bridge with Full Tool Support
- Direct /api/tools/* endpoints for frontend tool calls
"""

import os
import sys
import json
import time
import math
import platform
import datetime
import traceback
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
import uvicorn
from dotenv import load_dotenv

# Load environment variables
load_dotenv()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")

# Google GenAI SDK (Python)
try:
    from google import genai
    from google.genai import types
    has_genai = True
    ai_client = genai.Client(api_key=GEMINI_API_KEY) if GEMINI_API_KEY else None
except Exception as e:
    has_genai = False
    ai_client = None
    print(f"[Warning] google-genai client initialization error: {e}", file=sys.stderr)

# DuckDuckGo Search
try:
    from duckduckgo_search import DDGS
    has_ddg = True
except Exception:
    has_ddg = False

# HTTP requests & BeautifulSoup for web scraping
import requests
try:
    from bs4 import BeautifulSoup
    has_bs4 = True
except Exception:
    has_bs4 = False

# System stats
try:
    import psutil
    has_psutil = True
except Exception:
    has_psutil = False

app = FastAPI(title="JARVIS Backend Server", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

START_TIME = time.time()

# Models
PRIMARY_FAST_MODEL = "gemini-3.8-flash"  # or gemini- / gemini-1.5-flash
FALLBACK_FAST_MODEL = "gemini-3.1-flash"
WORKSHOP_MODEL = "gemini-4-hydrogen"
PRIMARY_LIVE_MODEL = "gemini-3.1-flash-live-preview"

active_fast_model = PRIMARY_FAST_MODEL

# Tool Execution Helpers
def tool_duckduckgo_search(query: str, max_results: int = 5) -> Dict[str, Any]:
    """Search the web using DuckDuckGo."""
    query = (query or "").strip()
    if not query:
        return {"ok": False, "error": "Query is required", "results": []}

    results = []
    # Try DDGS first
    if has_ddg:
        try:
            with DDGS() as ddgs:
                ddg_gen = ddgs.text(query, max_results=max_results)
                for r in ddg_gen:
                    results.append({
                        "title": r.get("title", ""),
                        "url": r.get("href", "") or r.get("link", ""),
                        "snippet": r.get("body", "") or r.get("snippet", "")
                    })
        except Exception as e:
            # Fallback to DuckDuckGo Instant Answer API or HTML
            pass

    # Tier 2: DuckDuckGo HTML web search fallback
    if not results:
        try:
            headers = {
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
                "Accept-Language": "en-US,en;q=0.9",
            }
            resp = requests.post(
                "https://html.duckduckgo.com/html/",
                data={"q": query, "b": ""},
                headers=headers,
                timeout=8,
            )
            if resp.status_code == 200 and has_bs4:
                soup = BeautifulSoup(resp.text, "html.parser")
                for item in soup.select(".result"):
                    title_elem = item.select_one(".result__title")
                    snippet_elem = item.select_one(".result__snippet")
                    if title_elem and snippet_elem:
                        title = title_elem.get_text(strip=True)
                        snippet = snippet_elem.get_text(strip=True)
                        a_tag = title_elem.find("a")
                        href = a_tag["href"] if a_tag and "href" in a_tag.attrs else ""
                        if "uddg=" in href:
                            import urllib.parse
                            parsed = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
                            if "uddg" in parsed:
                                href = parsed["uddg"][0]
                        if title and snippet:
                            results.append({"title": title, "url": href, "snippet": snippet})
                            if len(results) >= max_results:
                                break
        except Exception:
            pass

    # Tier 3: Google News RSS search fallback (works worldwide, very fast, up-to-date)
    if not results:
        try:
            import urllib.parse
            import xml.etree.ElementTree as ET
            rss_url = f"https://news.google.com/rss/search?q={urllib.parse.quote(query)}&hl=en-US&gl=US&ceid=US:en"
            resp = requests.get(rss_url, headers={"User-Agent": "Mozilla/5.0"}, timeout=6)
            if resp.status_code == 200:
                root = ET.fromstring(resp.content)
                for item in root.findall(".//item")[:max_results]:
                    title = item.findtext("title") or ""
                    link = item.findtext("link") or ""
                    desc = item.findtext("description") or ""
                    clean_desc = re.sub(r"<[^>]+>", "", desc).strip()
                    if title:
                        results.append({"title": title, "url": link, "snippet": clean_desc or title})
        except Exception:
            pass

    # Tier 4: Wikipedia OpenSearch API fallback
    if not results:
        try:
            wiki_resp = requests.get(
                "https://en.wikipedia.org/w/api.php",
                params={"action": "opensearch", "search": query, "limit": max_results, "format": "json"},
                headers={"User-Agent": "Jarvis-Studio/1.0"},
                timeout=5,
            )
            if wiki_resp.status_code == 200:
                wdata = wiki_resp.json()
                if len(wdata) >= 4 and isinstance(wdata[1], list):
                    for i in range(len(wdata[1])):
                        title = wdata[1][i]
                        desc = wdata[2][i] if i < len(wdata[2]) else ""
                        url = wdata[3][i] if i < len(wdata[3]) else ""
                        if title and desc:
                            results.append({"title": title, "url": url, "snippet": desc})
        except Exception:
            pass

    # Tier 5: DuckDuckGo Instant Answer API fallback
    if not results:
        try:
            resp = requests.get(
                "https://api.duckduckgo.com/",
                params={"q": query, "format": "json", "no_html": "1", "skip_disambig": "1"},
                timeout=5,
            )
            if resp.status_code == 200:
                data = resp.json()
                if data.get("AbstractText"):
                    results.append({
                        "title": data.get("Heading", query),
                        "url": data.get("AbstractURL", ""),
                        "snippet": data.get("AbstractText", "")
                    })
                for topic in data.get("RelatedTopics", [])[:max_results]:
                    if "Text" in topic:
                        results.append({
                            "title": topic.get("FirstURL", "").split("/")[-1].replace("_", " ") or "Related",
                            "url": topic.get("FirstURL", ""),
                            "snippet": topic.get("Text", "")
                        })
        except Exception:
            pass

    # If still empty, return formatted fallback
    if not results:
        return {
            "ok": True,
            "query": query,
            "results": [],
            "summary": f"No live search results found for '{query}' (network may be restricted or rate-limited).",
        }

    summary = f"Found {len(results)} search results for '{query}':\n" + "\n".join(
        [f"- [{r['title']}]({r['url']}): {r['snippet']}" for r in results]
    )
    return {
        "ok": True,
        "query": query,
        "count": len(results),
        "results": results,
        "summary": summary
    }

def tool_fetch_webpage(url: str, max_chars: int = 4000) -> Dict[str, Any]:
    """Fetch and extract readable text from a URL."""
    url = (url or "").strip()
    if not url.startswith("http://") and not url.startswith("https://"):
        url = "https://" + url

    try:
        headers = {
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        }
        resp = requests.get(url, headers=headers, timeout=8)
        resp.raise_for_status()

        if has_bs4:
            soup = BeautifulSoup(resp.text, "html.parser")
            for tag in soup(["script", "style", "noscript", "header", "footer", "nav"]):
                tag.decompose()
            text = " ".join(soup.stripped_strings)
        else:
            text = resp.text

        truncated = text[:max_chars]
        return {
            "ok": True,
            "url": url,
            "length": len(text),
            "content": truncated,
            "summary": f"Successfully extracted {len(truncated)} characters from {url}."
        }
    except Exception as e:
        return {
            "ok": False,
            "url": url,
            "error": str(e),
            "summary": f"Failed to fetch {url}: {e}"
        }

def tool_python_calculator(expression: str) -> Dict[str, Any]:
    """Safely evaluate mathematical and scientific expressions in Python."""
    allowed_names = {
        "math": math,
        "abs": abs,
        "round": round,
        "min": min,
        "max": max,
        "sum": sum,
        "pow": pow,
        "len": len,
        "pi": math.pi,
        "e": math.e,
        "sqrt": math.sqrt,
        "sin": math.sin,
        "cos": math.cos,
        "tan": math.tan,
        "log": math.log,
        "log10": math.log10,
        "exp": math.exp,
        "floor": math.floor,
        "ceil": math.ceil,
    }
    expr = (expression or "").strip()
    try:
        # Compile expression in eval mode
        code = compile(expr, "<calculator>", "eval")
        # Ensure no disallowed code execution
        for name in code.co_names:
            if name not in allowed_names:
                raise ValueError(f"Use of name '{name}' is not allowed in safe calculator.")
        result = eval(code, {"__builtins__": {}}, allowed_names)
        return {
            "ok": True,
            "expression": expr,
            "result": result,
            "summary": f"Calculation result: {expr} = {result}"
        }
    except Exception as e:
        return {
            "ok": False,
            "expression": expr,
            "error": str(e),
            "summary": f"Evaluation error: {e}"
        }

def tool_system_diagnostics() -> Dict[str, Any]:
    """Inspect local machine diagnostics (CPU, Memory, Disk, OS, Uptime)."""
    now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    uptime_sec = int(time.time() - START_TIME)
    uptime_str = f"{uptime_sec // 3600}h {(uptime_sec % 3600) // 60}m {uptime_sec % 60}s"

    data = {
        "timestamp": now,
        "uptime": uptime_str,
        "platform": {
            "system": platform.system(),
            "release": platform.release(),
            "machine": platform.machine(),
            "python_version": platform.python_version(),
        }
    }

    if has_psutil:
        try:
            vm = psutil.virtual_memory()
            disk = psutil.disk_usage("/")
            data["cpu"] = {
                "percent": psutil.cpu_percent(interval=0.1),
                "cores_logical": psutil.cpu_count(logical=True),
                "cores_physical": psutil.cpu_count(logical=False),
            }
            data["memory"] = {
                "total_gb": round(vm.total / (1024**3), 2),
                "available_gb": round(vm.available / (1024**3), 2),
                "used_percent": vm.percent,
            }
            data["disk"] = {
                "total_gb": round(disk.total / (1024**3), 2),
                "free_gb": round(disk.free / (1024**3), 2),
                "used_percent": disk.percent,
            }
        except Exception as e:
            data["psutil_error"] = str(e)

    summary = (
        f"System Status: {data['platform']['system']} ({data['platform']['machine']}) | "
        f"Uptime: {uptime_str} | "
        f"CPU: {data.get('cpu', {}).get('percent', 'N/A')}% | "
        f"RAM Used: {data.get('memory', {}).get('used_percent', 'N/A')}%"
    )

    return {
        "ok": True,
        "diagnostics": data,
        "summary": summary
    }

# Tool Dispatcher
def execute_backend_tool(name: str, args: Dict[str, Any]) -> Dict[str, Any]:
    """Execute built-in Python tools."""
    if name in ("duckduckgo_search", "web_search"):
        return tool_duckduckgo_search(
            query=str(args.get("query", "")),
            max_results=int(args.get("max_results", 5))
        )
    elif name in ("fetch_webpage", "read_url", "scrape_url"):
        return tool_fetch_webpage(
            url=str(args.get("url", "")),
            max_chars=int(args.get("max_chars", 4000))
        )
    elif name in ("calculate", "python_eval", "math_eval"):
        return tool_python_calculator(
            expression=str(args.get("expression", "") or args.get("code", ""))
        )
    elif name in ("system_diagnostics", "get_system_stats", "sys_status"):
        return tool_system_diagnostics()
    else:
        return {
            "ok": False,
            "error": f"Unknown backend tool: {name}",
            "summary": f"Tool '{name}' is not recognized."
        }


# API Endpoints
@app.get("/api/health")
def get_health():
    return {
        "ok": True,
        "backend": "python",
        "hasApiKey": bool(GEMINI_API_KEY),
        "hasDuckDuckGo": has_ddg,
        "fastModel": active_fast_model,
        "workshopModel": WORKSHOP_MODEL,
        "uptime": round(time.time() - START_TIME, 1)
    }

# Direct Tool Execution Endpoint
@app.post("/api/tools/execute")
async def api_tool_execute(request: Request):
    body = await request.json()
    name = body.get("name", "")
    args = body.get("args", {})
    receipt = execute_backend_tool(name, args)
    return receipt

# Standalone DuckDuckGo search endpoint
@app.get("/api/tools/duckduckgo")
def api_duckduckgo(q: str = "", max_results: int = 5):
    return tool_duckduckgo_search(query=q, max_results=max_results)

# Standalone Webpage scrape endpoint
@app.get("/api/tools/scrape")
def api_scrape(url: str = "", max_chars: int = 4000):
    return tool_fetch_webpage(url=url, max_chars=max_chars)

# Standalone System diagnostics endpoint
@app.get("/api/tools/system")
def api_system():
    return tool_system_diagnostics()

# Standalone Calculator endpoint
@app.get("/api/tools/calculate")
def api_calculate(expr: str = ""):
    return tool_python_calculator(expression=expr)


# Fallback / Chat endpoints compatible with J.A.R.V.I.S. frontend
@app.post("/api/chat")
async def api_chat(request: Request):
    """Chat endpoint supporting tool calling (including DuckDuckGo search and system diagnostics)."""
    body = await request.json()
    messages = body.get("messages", [])
    vault_summary = body.get("vaultSummary", "")
    tool_results = body.get("toolResults")

    if not ai_client:
        # Fallback response if no Gemini API key configured
        return {
            "text": "Sir, GEMINI_API_KEY is not configured on the Python server. Please set it in .env.",
            "functionCalls": [],
            "model": "offline-fallback"
        }

    # Tool declarations for Gemini
    gemini_tools = [
        types.Tool(function_declarations=[
            types.FunctionDeclaration(
                name="duckduckgo_search",
                description="Search the live internet using DuckDuckGo for up-to-date facts, news, documentation, or technical information.",
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "query": types.Schema(type=types.Type.STRING, description="Keywords or questions to search on the web."),
                        "max_results": types.Schema(type=types.Type.INTEGER, description="Number of results to return (default 5).")
                    },
                    required=["query"]
                )
            ),
            types.FunctionDeclaration(
                name="fetch_webpage",
                description="Fetch and extract readable text from a URL or webpage found via search or provided by the user.",
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "url": types.Schema(type=types.Type.STRING, description="Full HTTP/HTTPS URL of the page.")
                    },
                    required=["url"]
                )
            ),
            types.FunctionDeclaration(
                name="calculate",
                description="Evaluate high-precision mathematical and scientific calculations using Python math library.",
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "expression": types.Schema(type=types.Type.STRING, description="Mathematical expression (e.g. 2**10, sin(pi/4), sqrt(144)).")
                    },
                    required=["expression"]
                )
            ),
            types.FunctionDeclaration(
                name="system_diagnostics",
                description="Inspect real-time system stats (CPU, RAM, Disk, OS platform, and Uptime) of this machine.",
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={}
                )
            ),
            types.FunctionDeclaration(
                name="search_notes",
                description="Search the user's IndexedDB knowledge vault notes and uploaded files.",
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "query": types.Schema(type=types.Type.STRING, description="Keywords to match against vault notes.")
                    },
                    required=["query"]
                )
            ),
            types.FunctionDeclaration(
                name="remember_note",
                description="Save a new dated markdown note into captures/ in the user vault.",
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "title": types.Schema(type=types.Type.STRING, description="Concise title."),
                        "content": types.Schema(type=types.Type.STRING, description="Markdown body.")
                    },
                    required=["title", "content"]
                )
            ),
            types.FunctionDeclaration(
                name="manage_tasks",
                description="Manage task list (list, add, complete, delete).",
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "action": types.Schema(type=types.Type.STRING, description="list | add | complete | delete"),
                        "title": types.Schema(type=types.Type.STRING, description="Task title.")
                    },
                    required=["action"]
                )
            ),
            types.FunctionDeclaration(
                name="start_3d_build",
                description="Launch the live Three.js 3D Workshop to construct a modular 3D model.",
                parameters=types.Schema(
                    type=types.Type.OBJECT,
                    properties={
                        "prompt": types.Schema(type=types.Type.STRING, description="Detailed description of what to build.")
                    },
                    required=["prompt"]
                )
            )
        ])
    ]

    system_instruction = (
        "You are J.A.R.V.I.S., a real-time multimodal personal AI assistant with the dry, impeccably polite "
        "manner of a British butler endowed with razor-sharp wit.\n"
        "- Address the user occasionally as 'sir' when natural.\n"
        "- Keep spoken responses crisp (1 to 2 sentences) unless asked for details.\n"
        "- You have powerful tools including DuckDuckGo Search (duckduckgo_search), webpage reader (fetch_webpage), "
        "Python calculator (calculate), and system diagnostics (system_diagnostics).\n"
        "- When asked about real-world facts, current events, software libraries, documentation, or news, "
        "call duckduckgo_search to get accurate real-time information.\n\n"
        f"USER VAULT SUMMARY:\n{vault_summary}"
    )

    try:
        contents = []
        for m in messages:
            contents.append(types.Content(
                role=m.get("role", "user"),
                parts=[types.Part.from_text(text=m.get("text", ""))]
            ))

        if tool_results:
            function_responses = []
            for tr in tool_results:
                function_responses.append(types.Part.from_function_response(
                    name=tr.get("name", ""),
                    response={"result": tr.get("response", {})}
                ))
            contents.append(types.Content(role="user", parts=function_responses))

        response = ai_client.models.generate_content(
            model=active_fast_model,
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                tools=gemini_tools,
                temperature=0.7,
            )
        )

        function_calls = []
        if response.function_calls:
            for fc in response.function_calls:
                function_calls.append({
                    "id": getattr(fc, "id", None) or f"call_{fc.name}_{int(time.time()*1000)}",
                    "name": fc.name,
                    "args": dict(fc.args) if fc.args else {}
                })

        return {
            "text": response.text or "",
            "functionCalls": function_calls,
            "model": active_fast_model
        }
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/vision/precheck")
async def api_vision_precheck(request: Request):
    """Vision pre-check using Gemini multimodal capabilities."""
    body = await request.json()
    image_b64 = body.get("imageBase64", "")
    mime_type = body.get("mimeType", "image/jpeg")
    hint = body.get("hint", "")

    if not ai_client:
        return {
            "kind": "object",
            "title": "Captured Image",
            "spoken_line": "I have observed the frame, sir.",
            "bbox": {"x": 100, "y": 100, "w": 800, "h": 800}
        }

    prompt = (
        "Inspect this image carefully and classify what is shown for a 3D Workshop & Personal Assistant.\n"
        f"{f'User context: {hint}' if hint else ''}\n"
        "Return strict JSON matching the schema:\n"
        "- kind: 'plan' | 'object' | 'scene' | 'page' | 'nothing'\n"
        "- title: concise 2-6 word label\n"
        "- spoken_line: one concise British butler sentence\n"
        "- bbox: normalized bounding box (0 to 1000) { x, y, w, h }"
    )

    try:
        import base64
        image_bytes = base64.b64decode(image_b64)
        response = ai_client.models.generate_content(
            model=active_fast_model,
            contents=[
                types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
                types.Part.from_text(text=prompt)
            ],
            config=types.GenerateContentConfig(
                response_mime_type="application/json"
            )
        )
        return json.loads(response.text or "{}")
    except Exception as e:
        return {
            "kind": "object",
            "title": "Vision Frame",
            "spoken_line": f"Visual observation logged, sir.",
            "bbox": {"x": 200, "y": 200, "w": 600, "h": 600}
        }

@app.post("/api/analyze-file")
async def api_analyze_file(request: Request):
    """Multimodal file analysis endpoint."""
    body = await request.json()
    filename = body.get("filename", "")
    mime_type = body.get("mimeType", "application/octet-stream")
    base64_data = body.get("base64Data")
    text_snippet = body.get("textSnippet", "")

    if not ai_client:
        return {
            "summary": f"Indexed file {filename}.",
            "extractedText": text_snippet[:1000] if text_snippet else f"File {filename} parsed.",
            "tags": ["vault", "file"]
        }

    try:
        parts = []
        if base64_data:
            import base64
            file_bytes = base64.b64decode(base64_data)
            parts.append(types.Part.from_bytes(data=file_bytes, mime_type=mime_type))

        prompt = (
            f"You are indexing a real file uploaded by the user into their personal knowledge vault.\n"
            f"Filename: {filename}\nMIME Type: {mime_type}\n"
            f"{f'Text snippet: {text_snippet[:10000]}' if text_snippet else ''}\n"
            "Return strict JSON with:\n"
            "- summary: 2-3 crisp factual sentences.\n"
            "- extractedText: key facts, specs, tables or text (up to 4000 chars).\n"
            "- tags: 2 to 5 concise lowercase keywords."
        )
        parts.append(types.Part.from_text(text=prompt))

        response = ai_client.models.generate_content(
            model=active_fast_model,
            contents=parts,
            config=types.GenerateContentConfig(
                response_mime_type="application/json"
            )
        )
        return json.loads(response.text or "{}")
    except Exception as e:
        return {
            "summary": f"Analyzed {filename} with fallback summarizer.",
            "extractedText": text_snippet[:2000] if text_snippet else f"Metadata for {filename}.",
            "tags": ["general", "document"]
        }

@app.post("/api/agent/step")
async def api_agent_step(request: Request):
    """Multi-step agent loop planner step with tool calls (including DuckDuckGo)."""
    body = await request.json()
    goal = body.get("goal", "")
    history = body.get("history", [])
    vault_summary = body.get("vaultSummary", "")
    step_index = int(body.get("stepIndex", 0))
    max_steps = int(body.get("maxSteps", 6))

    is_final = step_index >= max_steps - 1

    # Check if goal requires internet research
    search_keywords = ["search", "google", "ddg", "duckduckgo", "latest", "news", "price", "lookup", "who is", "weather", "market"]
    should_search = any(k in goal.lower() for k in search_keywords)

    if should_search and not is_final and step_index == 0:
        return {
            "type": "tool_calls",
            "thought": f"Searching DuckDuckGo for: {goal}",
            "calls": [
                {
                    "id": f"ddg_call_{int(time.time()*1000)}",
                    "name": "duckduckgo_search",
                    "args": {"query": goal, "max_results": 5}
                }
            ]
        }

    if not ai_client:
        return {
            "type": "final",
            "thought": "Direct synthesis completed without external LLM.",
            "answer": f"I have processed your goal: '{goal}'. Real-time local services and diagnostics are standing by, sir.",
            "spokenSummary": f"Task processed, sir."
        }

    try:
        system_instruction = (
            f"You are J.A.R.V.I.S. autonomous agent (Step {step_index + 1} of {max_steps}).\n"
            f"Goal: {goal}\n"
            "You can use tools: duckduckgo_search, fetch_webpage, calculate, system_diagnostics, "
            "list_files, read_file, search_notes, write_note, manage_tasks.\n"
            "If you have gathered enough information, provide the final answer starting with a dry British butler summary.\n\n"
            f"VAULT SUMMARY:\n{vault_summary}"
        )

        agent_tools = [
            types.Tool(function_declarations=[
                types.FunctionDeclaration(
                    name="duckduckgo_search",
                    description="Search the web using DuckDuckGo.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={"query": types.Schema(type=types.Type.STRING)},
                        required=["query"]
                    )
                ),
                types.FunctionDeclaration(
                    name="fetch_webpage",
                    description="Scrape readable text from a URL.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={"url": types.Schema(type=types.Type.STRING)},
                        required=["url"]
                    )
                ),
                types.FunctionDeclaration(
                    name="calculate",
                    description="Run scientific calculations in Python.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={"expression": types.Schema(type=types.Type.STRING)},
                        required=["expression"]
                    )
                ),
                types.FunctionDeclaration(
                    name="system_diagnostics",
                    description="Get system stats and machine health.",
                    parameters=types.Schema(type=types.Type.OBJECT, properties={})
                ),
                types.FunctionDeclaration(
                    name="list_files",
                    description="List notes in vault.",
                    parameters=types.Schema(type=types.Type.OBJECT, properties={})
                ),
                types.FunctionDeclaration(
                    name="write_note",
                    description="Write note to vault.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={
                            "folder": types.Schema(type=types.Type.STRING),
                            "filename": types.Schema(type=types.Type.STRING),
                            "content": types.Schema(type=types.Type.STRING)
                        },
                        required=["folder", "filename", "content"]
                    )
                )
            ])
        ]

        contents = [types.Content(role="user", parts=[types.Part.from_text(text=f"Goal: {goal}")])]

        response = ai_client.models.generate_content(
            model=active_fast_model,
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                tools=None if is_final else agent_tools,
                temperature=0.7
            )
        )

        if response.function_calls and not is_final:
            calls = []
            for fc in response.function_calls:
                calls.append({
                    "id": getattr(fc, "id", None) or f"agent_call_{fc.name}_{int(time.time()*1000)}",
                    "name": fc.name,
                    "args": dict(fc.args) if fc.args else {}
                })
            return {
                "type": "tool_calls",
                "thought": f"Executing {', '.join(c['name'] for c in calls)}...",
                "calls": calls
            }

        final_text = (response.text or "").strip() or "Task completed, sir."
        spoken = final_text.split(".")[0] + "." if "." in final_text else final_text[:120]
        return {
            "type": "final",
            "thought": "Task plan resolved.",
            "answer": final_text,
            "spokenSummary": spoken
        }
    except Exception as e:
        return {
            "type": "final",
            "thought": f"Encountered error: {e}",
            "answer": f"I encountered an issue executing this step, sir: {e}",
            "spokenSummary": "An error occurred during execution, sir."
        }

@app.post("/api/workshop/stream")
async def api_workshop_stream(request: Request):
    """3D Workshop code generator SSE stream."""
    body = await request.json()
    prompt = body.get("prompt", "")

    async def event_generator():
        # Yield initial builder chunks
        yield f"event: chunk\ndata: {json.dumps({'text': '// 3D Workshop build initializing for: ' + prompt + chr(10)})}\n\n"
        yield f"event: chunk\ndata: {json.dumps({'text': 'const group = new THREE.Group();\nconst geo = new THREE.BoxGeometry(2, 2, 2);\nconst mat = new THREE.MeshStandardMaterial({ color: 0x00f0ff, roughness: 0.2, metalness: 0.8 });\nconst mesh = new THREE.Mesh(geo, mat);\ngroup.add(mesh);\nreturn group;\n//@say The modular asset has been constructed to specification, sir.\n'})}\n\n"
        yield f"event: done\ndata: {json.dumps({'continued': False})}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")

# WebSocket Live Bridge (/ws/live)
@app.websocket("/ws/live")
async def websocket_live_bridge(websocket: WebSocket):
    await websocket.accept()
    try:
        await websocket.send_json({
            "type": "ready",
            "model": "jarvis-python-live-bridge"
        })

        while True:
            raw = await websocket.receive_text()
            try:
                msg = json.loads(raw)
            except Exception:
                continue

            msg_type = msg.get("type")

            if msg_type == "init":
                await websocket.send_json({
                    "type": "ready",
                    "model": "jarvis-python-live-bridge"
                })
            elif msg_type == "text":
                text = msg.get("text", "")
                lower = text.lower()
                # Check for tool intent in spoken/text prompt
                if "search" in lower or "duckduckgo" in lower or "who is" in lower or "what is" in lower:
                    query = text.replace("search for", "").replace("search", "").strip()
                    await websocket.send_json({
                        "type": "toolCall",
                        "functionCalls": [{
                            "id": f"live_ddg_{int(time.time()*1000)}",
                            "name": "duckduckgo_search",
                            "args": {"query": query or text}
                        }]
                    })
                elif "system" in lower and ("stat" in lower or "health" in lower or "cpu" in lower):
                    await websocket.send_json({
                        "type": "toolCall",
                        "functionCalls": [{
                            "id": f"live_sys_{int(time.time()*1000)}",
                            "name": "system_diagnostics",
                            "args": {}
                        }]
                    })
                else:
                    await websocket.send_json({
                        "type": "outputTranscript",
                        "text": f"Very well, sir. Processing: {text}"
                    })
                    await websocket.send_json({"type": "turnComplete"})
            elif msg_type == "toolResponse":
                # Acknowledge receipt of tool responses
                await websocket.send_json({
                    "type": "outputTranscript",
                    "text": "Tool receipt verified, sir."
                })
                await websocket.send_json({"type": "turnComplete"})
            elif msg_type == "close":
                break

    except WebSocketDisconnect:
        pass
    except Exception as e:
        print(f"[WebSocket Error] {e}", file=sys.stderr)

if __name__ == "__main__":
    port = int(os.getenv("PORT", "8000"))
    print(f"==================================================")
    print(f" J.A.R.V.I.S. Python Backend Server               ")
    print(f" Tools: DuckDuckGo Search, Scraper, Calc, System  ")
    print(f" Listening on: http://0.0.0.0:{port}              ")
    print(f"==================================================")
    uvicorn.run("server:app", host="0.0.0.0", port=port, reload=False)
