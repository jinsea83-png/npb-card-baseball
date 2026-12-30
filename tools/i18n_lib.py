# -*- coding: utf-8 -*-
"""Minimal JS scanner used to locate string/template literals and transform them."""
import re

_REGEX_PREV = set("(,=:[!&|?{};+-*%<>~^")


def _regex_allowed(src, i):
    k = i - 1
    while k >= 0 and src[k] in " \t\n\r":
        k -= 1
    if k < 0:
        return True
    pc = src[k]
    if pc in _REGEX_PREV:
        return True
    # after keywords like return/typeof/case/in/of/delete/void/throw/new
    m = re.search(r"([A-Za-z_$][\w$]*)\s*$", src[max(0, k - 12):k + 1])
    if m and m.group(1) in ("return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "instanceof", "do", "else", "yield", "await"):
        return True
    return False


def scan_tokens(src, start=0, end=None):
    """Top-level tokens: (kind, start, end). kind in string/template/comment/regex."""
    if end is None:
        end = len(src)
    i = start
    out = []
    while i < end:
        c = src[i]
        if c == "/" and i + 1 < end and src[i + 1] == "/":
            j = src.find("\n", i)
            if j < 0 or j > end:
                j = end
            out.append(("comment", i, j))
            i = j
            continue
        if c == "/" and i + 1 < end and src[i + 1] == "*":
            j = src.find("*/", i + 2)
            j = end if j < 0 else j + 2
            out.append(("comment", i, j))
            i = j
            continue
        if c == "/" and _regex_allowed(src, i):
            j = i + 1
            incls = False
            while j < end:
                if src[j] == "\\":
                    j += 2
                    continue
                if src[j] == "[":
                    incls = True
                elif src[j] == "]":
                    incls = False
                elif src[j] == "/" and not incls:
                    j += 1
                    break
                elif src[j] == "\n":
                    break
                j += 1
            out.append(("regex", i, j))
            i = j
            continue
        if c == '"' or c == "'":
            q = c
            j = i + 1
            while j < end:
                if src[j] == "\\":
                    j += 2
                    continue
                if src[j] == q:
                    j += 1
                    break
                j += 1
            out.append(("string", i, j))
            i = j
            continue
        if c == "`":
            j = _skip_template(src, i, end)
            out.append(("template", i, j))
            i = j
            continue
        i += 1
    return out


def _skip_template(src, i, end):
    """i points to opening backtick; return index after closing backtick."""
    j = i + 1
    while j < end:
        c = src[j]
        if c == "\\":
            j += 2
            continue
        if c == "`":
            return j + 1
        if c == "$" and j + 1 < end and src[j + 1] == "{":
            j = _skip_braces(src, j + 2, end)
            continue
        j += 1
    return end


def _skip_braces(src, i, end):
    """i points just after '${'; return index after matching '}'."""
    depth = 1
    j = i
    while j < end:
        c = src[j]
        if c == '"' or c == "'":
            q = c
            j += 1
            while j < end:
                if src[j] == "\\":
                    j += 2
                    continue
                if src[j] == q:
                    j += 1
                    break
                j += 1
            continue
        if c == "`":
            j = _skip_template(src, j, end)
            continue
        if c == "/" and j + 1 < end and src[j + 1] == "/":
            k = src.find("\n", j)
            j = end if k < 0 else k
            continue
        if c == "/" and j + 1 < end and src[j + 1] == "*":
            k = src.find("*/", j + 2)
            j = end if k < 0 else k + 2
            continue
        if c == "/" and _regex_allowed(src, j):
            k = j + 1
            incls = False
            while k < end:
                if src[k] == "\\":
                    k += 2
                    continue
                if src[k] == "[":
                    incls = True
                elif src[k] == "]":
                    incls = False
                elif src[k] == "/" and not incls:
                    k += 1
                    break
                elif src[k] == "\n":
                    break
                k += 1
            j = k
            continue
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return j + 1
        j += 1
    return end


def split_template(src, ts, te):
    """Split template token [ts,te) into parts: ('text', raw) and ('expr', raw_expr)."""
    parts = []
    j = ts + 1
    buf = []
    end = te - 1  # closing backtick
    while j < end:
        c = src[j]
        if c == "\\":
            buf.append(src[j:j + 2])
            j += 2
            continue
        if c == "$" and j + 1 < end and src[j + 1] == "{":
            parts.append(("text", "".join(buf)))
            buf = []
            k = _skip_braces(src, j + 2, end)
            parts.append(("expr", src[j + 2:k - 1]))
            j = k
            continue
        buf.append(c)
        j += 1
    parts.append(("text", "".join(buf)))
    return parts


_ESC = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f", "v": "\v", "0": "\0", "\\": "\\", "'": "'", '"': '"', "`": "`", "$": "$"}


def unescape_js(raw):
    out = []
    i = 0
    n = len(raw)
    while i < n:
        c = raw[i]
        if c == "\\" and i + 1 < n:
            nx = raw[i + 1]
            if nx in _ESC:
                out.append(_ESC[nx])
                i += 2
                continue
            if nx == "x" and i + 3 < n:
                out.append(chr(int(raw[i + 2:i + 4], 16)))
                i += 4
                continue
            if nx == "u" and i + 2 < n:
                if raw[i + 2] == "{":
                    k = raw.find("}", i + 3)
                    out.append(chr(int(raw[i + 3:k], 16)))
                    i = k + 1
                    continue
                out.append(chr(int(raw[i + 2:i + 6], 16)))
                i += 6
                continue
            if nx == "\n":
                i += 2
                continue
            out.append(nx)
            i += 2
            continue
        out.append(c)
        i += 1
    return "".join(out)


HAN = re.compile(r"[가-힣]")
