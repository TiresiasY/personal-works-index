from pathlib import Path
import json
import os

ROOT = Path(__file__).resolve().parent
source = ROOT / "index.template.html"
data = ROOT / "library.json"
out = ROOT / "dist" / "index.html"

records = json.loads(data.read_text(encoding="utf-8"))
payload = json.dumps(records, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
template = source.read_text(encoding="utf-8")
if template.count("const initial=DATA;") != 1:
    raise SystemExit("index.template.html must contain one const initial=DATA; marker")
api_base = json.dumps(os.environ.get("EDITOR_API_BASE", "").rstrip("/"))
template = template.replace("const editorApiBase=EDITOR_API_BASE;", f"const editorApiBase={api_base};")
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(template.replace("const initial=DATA;", f"const initial={payload};"), encoding="utf-8")
print(f"Built {out.relative_to(ROOT)} with {len(records)} records")
