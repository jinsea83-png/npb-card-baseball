# -*- coding: utf-8 -*-
"""Transforms public/app.js: Korean string/template literals -> T("kNNN",[exprs])."""
import json, re, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
from i18n_lib import scan_tokens, split_template, unescape_js, HAN, _skip_braces

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOK = json.load(open(os.path.join(ROOT, 'tools/i18n_tokens.json'), encoding='utf-8'))

# canonical (untransformed) ids: PRODUCTS names, SCREEN_TITLE, defMailbox data, mail defaults, ERR_KO, mission titles
EXCLUDE = set(['k%03d' % i for i in list(range(1, 21)) + list(range(117, 127)) + list(range(21, 40))])

ID_BY_PLAIN = {}
ID_BY_TPL = {}
for t in TOK:
    if t['nargs'] == 0:
        ID_BY_PLAIN.setdefault(t['src'], t['id'])
    else:
        ID_BY_TPL.setdefault(t['src'], t['id'])


def transform(src, s, e, stats):
    out = []
    pos = s
    for kind, ts, te in scan_tokens(src, s, e):
        if kind in ('comment', 'regex'):
            continue
        if ts < pos:
            continue
        out.append(src[pos:ts])
        if kind == 'string':
            inner = unescape_js(src[ts + 1:te - 1])
            if HAN.search(inner):
                kid = ID_BY_PLAIN.get(inner)
                if kid is None:
                    raise RuntimeError('no id for string %r' % inner[:60])
                if kid in EXCLUDE:
                    out.append(src[ts:te])
                else:
                    out.append('T("%s")' % kid)
                    stats['replaced'] += 1
            else:
                out.append(src[ts:te])
            pos = te
        elif kind == 'template':
            parts = split_template(src, ts, te)
            exprs_transformed = []
            static_text = []
            n = 0
            for pk, pv in parts:
                if pk == 'text':
                    static_text.append(unescape_js(pv))
                else:
                    # locate the expression source in original src: pv is raw expr text; transform recursively
                    exprs_transformed.append(transform_fragment(pv, stats))
                    static_text.append('{%d}' % n)
                    n += 1
            joined = ''.join(static_text)
            if HAN.search(joined):
                kid = ID_BY_TPL.get(joined) if n else ID_BY_PLAIN.get(joined)
                if kid is None:
                    raise RuntimeError('no id for template %r' % joined[:80])
                if kid in EXCLUDE:
                    # keep literal but replace nested expressions only (none of excluded templates have exprs)
                    raise RuntimeError('excluded template with exprs: %s' % kid)
                if n:
                    out.append('T("%s",[%s])' % (kid, ','.join(exprs_transformed)))
                else:
                    out.append('T("%s")' % kid)
                stats['replaced'] += 1
            else:
                # keep template literal, rebuild with transformed exprs
                pieces = []
                ei = 0
                for pk, pv in parts:
                    if pk == 'text':
                        pieces.append(pv)
                    else:
                        pieces.append('${' + exprs_transformed[ei] + '}')
                        ei += 1
                out.append('`' + ''.join(pieces) + '`')
            pos = te
    out.append(src[pos:e])
    return ''.join(out)


def iter_parts(parts):
    idx = 0
    for pk, pv in parts:
        if pk == 'text':
            yield ('text', pv)
        else:
            yield ('expr', idx)
            idx += 1


def transform_fragment(code, stats):
    """Transform a JS expression fragment; returns transformed code (scan recursively)."""
    return transform(code, 0, len(code), stats)


def main():
    path = os.path.join(ROOT, 'public/app.js')
    src = open(path, encoding='utf-8').read()
    stats = {'replaced': 0}
    res = transform(src, 0, len(src), stats)
    # integrity: remaining korean literals should only be from EXCLUDE ids
    left = []
    for kind, ts, te in scan_tokens(res, 0, len(res)):
        if kind == 'string':
            inner = unescape_js(res[ts + 1:te - 1])
            if HAN.search(inner):
                left.append(('s', inner[:40]))
        elif kind == 'template':
            parts = split_template(res, ts, te)
            st = ''.join(unescape_js(pv) for pk, pv in parts if pk == 'text')
            if HAN.search(st):
                left.append(('t', st[:40]))
    print('replaced', stats['replaced'], 'remaining korean literals', len(left))
    for k, v in left[:80]:
        print('  LEFT', k, repr(v))
    out_path = os.path.join(ROOT, 'public/app.js')
    open(out_path, 'w', encoding='utf-8').write(res)
    print('wrote', out_path, len(res))


if __name__ == '__main__':
    main()
