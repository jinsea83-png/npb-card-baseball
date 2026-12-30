# -*- coding: utf-8 -*-
import json, re, sys
sys.path.insert(0, 'tools')
from i18n_lib import scan_tokens, split_template, unescape_js, HAN

def source_of(src, kind, s, e):
    """Return (template_string_with_placeholders, exprs_count) for a literal token."""
    if kind == 'string':
        return unescape_js(src[s+1:e-1]), 0
    parts = split_template(src, s, e)
    out = []
    n = 0
    for pk, pv in parts:
        if pk == 'text':
            out.append(unescape_js(pv))
        else:
            out.append('{%d}' % n)
            n += 1
    return ''.join(out), n

def walk(src, s, e, found, memo):
    for kind, ts, te in scan_tokens(src, s, e):
        if kind in ('comment', 'regex'):
            continue
        if kind == 'string':
            inner = unescape_js(src[ts+1:te-1])
            if HAN.search(inner):
                found.append((kind, ts, te, inner, 0, src.count('\n', 0, ts)+1))
        elif kind == 'template':
            parts = split_template(src, ts, te)
            src_t, n = source_of(src, kind, ts, te)
            # recurse into expressions
            pos = ts + 1
            for pk, pv in parts:
                if pk == 'expr':
                    # find expr offsets
                    pass
            # simpler: recurse over inner region (exprs) via scanning template token's inner as code; expressions only
            for m in re.finditer(r'\$\{', src[ts:te]):
                pass
            if HAN.search(src_t):
                found.append((kind, ts, te, src_t, n, src.count('\n', 0, ts)+1))
            # also find nested Korean literals inside expressions
            j = ts + 1
            while j < te - 1:
                if src[j] == '\\':
                    j += 2; continue
                if src[j] == '$' and src[j+1] == '{':
                    # find matching
                    k = j + 2; depth = 1
                    while k < te - 1 and depth > 0:
                        c = src[k]
                        if c == '\\': k += 2; continue
                        if c == '{': depth += 1
                        elif c == '}': depth -= 1
                        k += 1
                    walk(src, j+2, k-1, found, memo)
                    j = k
                    continue
                j += 1

src = open('public/app.js', encoding='utf-8').read()
found = []
walk(src, 0, len(src), found, {})
print('found tokens', len(found))
uniq = {}
for kind, ts, te, t, n, line in found:
    uniq.setdefault(t, []).append((line, kind, n))
print('unique', len(uniq))
out = []
for i, (t, occ) in enumerate(sorted(uniq.items(), key=lambda kv: kv[1][0][0]), 1):
    out.append({'id': 'k%03d' % i, 'src': t, 'nargs': occ[0][2], 'lines': [o[0] for o in occ]})
json.dump(out, open('tools/i18n_tokens.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
for o in out:
    print(o['id'], 'L%s' % o['lines'][0], 'n=%d' % o['nargs'], len(o['src']), repr(o['src'][:90]))
