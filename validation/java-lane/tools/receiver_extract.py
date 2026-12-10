"""Call-site receiver extraction from SOURCE text (oracle side, never brain_symbol).

Two bugs in the prior lane's extractor are fixed here:

1. `line.find(name)` matched DECLARATIONS and non-call occurrences
   (`int size = ((List<?>) parts).size();` matched `size` in the declaration),
   which silently mislabelled qualified calls as "unqualified".
   A call site must now be `name` followed by whitespace and `(`.

2. Naive prefix-taking put the whole left-hand expression into the receiver
   (`...  ? ImmutableMap.of() : ImmutableEnumMap`), so ordinary static calls
   landed in an "other" bucket. Receivers are now extracted as the maximal
   trailing POSTFIX expression, balanced over (), [], and type arguments.
"""

import re

_IDENT = re.compile(r'[A-Za-z_$][A-Za-z0-9_$]*')

# Statement keywords are NOT part of an expression; absorbing them makes
# `return Foo.bar()` classify as a call chain instead of a static-type receiver.
_STMT_KW = {
    'return', 'throw', 'yield', 'else', 'case', 'do', 'assert', 'if', 'while',
    'for', 'switch', 'catch', 'try', 'synchronized', 'instanceof', 'package',
    'import', 'class', 'interface', 'enum', 'record', 'final', 'static',
}


def _call_positions(line, nm):
    return [m.start() for m in re.finditer(r'(?<![A-Za-z0-9_$])%s\s*\(' % re.escape(nm), line)]


def _match_backward(s, i, close, open_):
    """s[i-1] == close. Return index of the matching open_, or -1."""
    d = 0
    j = i - 1
    while j >= 0:
        c = s[j]
        if c == close:
            d += 1
        elif c == open_:
            d -= 1
            if d == 0:
                return j
        j -= 1
    return -1


def trailing_expr(s):
    """Maximal trailing postfix expression of s: ident, call, index, field chain,
    optionally prefixed by `new Type` or a cast."""
    s = s.rstrip()
    i = len(s)
    while i > 0:
        c = s[i - 1]
        if c in ')]':
            j = _match_backward(s, i, c, '(' if c == ')' else '[')
            if j < 0:
                break
            i = j
            continue
        if c.isalnum() or c in '_$':
            i -= 1
            continue
        if c in '.<>':
            # '.' chains and type-argument brackets inside a generic type
            i -= 1
            continue
        if c == ' ':
            k = i - 1
            while k > 0 and s[k - 1] == ' ':
                k -= 1
            if k <= 0:
                break
            # the word immediately left of the run of spaces
            m = re.search(r'([A-Za-z_$][A-Za-z0-9_$]*)$', s[:k])
            word = m.group(1) if m else None
            if word in _STMT_KW:
                break
            if s[k - 1].isalnum() or s[k - 1] in '_$.)]>':
                i = k
                continue
            break
        break
    return s[i:]


def receiver_of(L, ln, nm):
    """Return (receiver_text, is_fluent_continuation).
    receiver_text == '' means the call is genuinely unqualified.
    """
    if not (0 < ln <= len(L)):
        return None, False
    line = L[ln - 1]
    pos = _call_positions(line, nm)
    if not pos:
        return None, False
    qualified = [p for p in pos if line[:p].rstrip().endswith('.')]
    p = qualified[0] if qualified else pos[0]
    pre = line[:p].rstrip()
    if not pre.endswith('.'):
        return '', False
    stem = pre[:-1].rstrip()
    expr = trailing_expr(stem)
    if expr:
        return expr, False
    # fluent continuation: the receiver expression starts on an earlier line
    j = ln - 2
    while j >= 0 and j >= ln - 15:
        prev = L[j].strip()
        if prev and not prev.startswith('.') and not prev.endswith(';'):
            return (trailing_expr(prev) or prev.rstrip('.')), True
        j -= 1
    return None, True


def classify_receiver(recv, fluent):
    if recv is None:
        return 'not-recoverable'
    if fluent:
        return 'fluent-chain'
    r = recv.strip()
    if r == '':
        return 'unqualified'
    if r == 'super':
        return 'super.'
    if r == 'this':
        return 'this.'
    if re.fullmatch(r'[A-Z][A-Za-z0-9_$]*', r):
        return 'static-type'
    if r.startswith('new '):
        return 'new-expression'
    if r.startswith('(') and r.endswith(')'):
        return 'cast/expression'
    if r.endswith(']'):
        return 'index'
    if r.startswith('"') or r.startswith("'"):
        return 'string-literal'
    if re.search(r'\)\s*$', r):
        return 'method-call-chain'
    if '.' in r:
        return 'dotted-chain'
    if re.fullmatch(r'[a-z_$][A-Za-z0-9_$]*', r):
        return 'simple-local'
    return 'other-expr'
