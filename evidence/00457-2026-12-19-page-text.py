"""usage: python3 -I 00457-2026-12-19-page-text.py <page.html>
Prints the visible text of the page's main article (devsite-article-body), tags stripped."""
import html, re, sys
raw = open(sys.argv[1], encoding='utf-8').read()
m = re.search(r'<div class="devsite-article-body[^"]*"[^>]*>(.*?)</article>', raw, re.S)
body = m.group(1) if m else raw
body = re.sub(r'<(script|style)\b.*?</\1>', '', body, flags=re.S)
body = re.sub(r'<(br|/p|/div|/tr|/h\d|/li|/pre|/table|/section)[^>]*>', '\n', body)
body = re.sub(r'</t[dh]>', ' | ', body)
body = re.sub(r'<[^>]+>', '', body)
body = html.unescape(body)
body = re.sub(r'[ \t]+\n', '\n', body)
body = re.sub(r'\n{3,}', '\n\n', body)
print(body.strip())
