import sys, re, html
from html.parser import HTMLParser

class P(HTMLParser):
    def __init__(self):
        super().__init__()
        self.depth = 0
        self.inbody = False
        self.skip = 0
        self.out = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'div' and 'devsite-article-body' in (a.get('class') or ''):
            self.inbody = True
            self.depth = 0
        if self.inbody:
            if tag == 'div': self.depth += 1
            if tag in ('script', 'style'): self.skip += 1
            if tag in ('p','h1','h2','h3','h4','tr','li','pre','br','table','div','section'): self.out.append('\n')
            if tag in ('td','th'): self.out.append(' | ')
    def handle_endtag(self, tag):
        if self.inbody:
            if tag in ('script','style') and self.skip: self.skip -= 1
            if tag == 'div':
                self.depth -= 1
                if self.depth <= 0: self.inbody = False
    def handle_data(self, data):
        if self.inbody and not self.skip:
            self.out.append(data)

p = P()
p.feed(open(sys.argv[1], encoding='utf-8', errors='replace').read())
text = ''.join(p.out)
text = re.sub(r'[ \t]+', ' ', text)
text = re.sub(r'\n\s*\n+', '\n', text)
print(text.strip())
