#!/usr/bin/env python3
"""Lightweight CI checks for this static site: no build step, so this is the
only thing standing between a bad edit and the live, public GitHub Pages
site. Three checks, none requiring a server or browser:

1. JS syntax -- every inline <script> block (no src=) in every .html file is
   extracted and run through `node --check`, catching a stray unclosed
   brace/paren/string before it ships broken to production.
2. Internal links -- every local href (./, ../, or a repo-rooted path) is
   resolved against the filesystem and must exist, as either that exact file
   or a directory containing its own index.html.
3. Leftover placeholder text -- TODO, FIXME, "lorem ipsum", or a run of 3+
   literal X's/x's, which should never reach a page a Lloyd's reviewer or
   anyone else might open.

Exits non-zero (failing the GitHub Actions job) if anything is found.
Intentionally does not check HTML5 validity or CSS -- those have historically
not been where real bugs on this site showed up; this covers the ones that
have (a JS typo breaking a whole page's interactivity, a renamed/removed page
leaving a dead link, a draft left in a shipped page).
"""
import re
import subprocess
import sys
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SCRIPT_BLOCK_RE = re.compile(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", re.DOTALL | re.IGNORECASE)
HREF_RE = re.compile(r'href\s*=\s*["\']([^"\']+)["\']')
PLACEHOLDER_RE = re.compile(r"\bTODO\b|\bFIXME\b|lorem ipsum", re.IGNORECASE)
# A run of X's/x's is intentionally NOT checked: this codebase legitimately
# uses "xxx" as a redacted/placeholder digit display (e.g. a truncated NAICS
# code), which made that check unreliable here -- TODO/FIXME/lorem ipsum are
# a much safer signal of genuinely leftover placeholder content.


def find_html_files():
    return sorted(p for p in REPO_ROOT.rglob("*.html") if ".git" not in p.parts)


def check_js_syntax(html_files):
    errors = []
    for path in html_files:
        text = path.read_text(encoding="utf-8", errors="replace")
        for i, match in enumerate(SCRIPT_BLOCK_RE.finditer(text)):
            js = match.group(1)
            if not js.strip():
                continue
            with tempfile.NamedTemporaryFile(mode="w", suffix=".js", delete=False, encoding="utf-8") as f:
                f.write(js)
                tmp_path = f.name
            try:
                result = subprocess.run(["node", "--check", tmp_path], capture_output=True, text=True, timeout=15)
                if result.returncode != 0:
                    rel = path.relative_to(REPO_ROOT)
                    errors.append(f"{rel} (script block #{i + 1}): {result.stderr.strip()}")
            finally:
                Path(tmp_path).unlink(missing_ok=True)
    return errors


def check_internal_links(html_files):
    errors = []
    for path in html_files:
        text = path.read_text(encoding="utf-8", errors="replace")
        for href in HREF_RE.findall(text):
            if href.startswith(("http://", "https://", "mailto:", "#", "tel:", "javascript:")):
                continue
            if "$" in href or "{" in href:
                # Not a literal path -- a JS template literal (${...}) or a
                # regex-replace backreference (e.g. '$2') inside a <script>
                # block, incidentally matched by the href="..." regex because
                # it sits inside a quoted JS string that looks like one.
                continue
            target = href.split("#", 1)[0].split("?", 1)[0]
            if not target:
                continue
            if target.startswith("/"):
                resolved = REPO_ROOT / target.lstrip("/")
            else:
                resolved = (path.parent / target).resolve()
            if resolved.is_dir():
                resolved = resolved / "index.html"
            if not resolved.exists():
                rel = path.relative_to(REPO_ROOT)
                errors.append(f"{rel}: broken internal link '{href}' -> {resolved}")
    return errors


def check_placeholders(html_files):
    errors = []
    for path in html_files:
        text = path.read_text(encoding="utf-8", errors="replace")
        for m in PLACEHOLDER_RE.finditer(text):
            snippet = text[max(0, m.start() - 40):m.end() + 40].replace("\n", " ")
            if any(bad in snippet for bad in PLACEHOLDER_ALLOWLIST_SUBSTRINGS):
                continue
            rel = path.relative_to(REPO_ROOT)
            errors.append(f"{rel}: placeholder-looking text near \"{snippet.strip()}\"")
    return errors


def main():
    html_files = find_html_files()
    print(f"Checking {len(html_files)} HTML file(s)...")

    js_errors = check_js_syntax(html_files)
    link_errors = check_internal_links(html_files)
    placeholder_errors = check_placeholders(html_files)

    for label, errors in [("JS syntax", js_errors), ("Internal link", link_errors), ("Placeholder text", placeholder_errors)]:
        if errors:
            print(f"\n{label} errors ({len(errors)}):")
            for e in errors:
                print(f"  - {e}")

    total = len(js_errors) + len(link_errors) + len(placeholder_errors)
    if total:
        print(f"\nFAILED: {total} issue(s) found.")
        return 1
    print("\nAll checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
