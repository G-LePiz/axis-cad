"""Derive the light theme from the dark style rules at build time.

Every colour declaration is repeated under html.light, so each rule gains the
same specificity and the cascade keeps its original order. The drawing surface
is left alone: its background is a separate setting.
"""
import colorsys, re

COLOR_PROPS = ('color', 'background', 'border', 'box-shadow', 'fill', 'stroke', 'outline', 'accent-color')
COLOR = re.compile(r'#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|(?<![-\w])(?:white|black)(?![-\w])')
SKIP = re.compile(r'#axisIntro|\.blueprint|#scene3|#c\b|#stage(?![\w-])[^ >+~]*$')


def parse(color):
    if color in ('white', 'black'):
        return (1, 1, 1, 1) if color == 'white' else (0, 0, 0, 1)
    if color.startswith('#'):
        h = color[1:]
        if len(h) < 6:
            h = ''.join(c * 2 for c in h)
        v = [int(h[i:i + 2], 16) / 255 for i in range(0, len(h), 2)]
    else:
        v = [float(x) for x in re.findall(r'[\d.]+', color)]
        v = [x / 255 for x in v[:3]] + v[3:]
    return tuple(v[:3]) + (v[3] if len(v) > 3 else 1,)


def is_accent(color):
    r, g, b, a = parse(color)
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    return s > .45 and .3 <= l <= .68 and a > .6


def convert(color, prop):
    r, g, b, a = parse(color)
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    if prop == 'box-shadow':
        if l > .9:
            return color
        a *= .4
    elif a < 1 and l > .95:
        return color
    elif is_accent(color):
        if prop.startswith('background') or prop.startswith('border') or l <= .4:
            return color
        l = .31
    else:
        l = .98 - l * .55 if l < .5 else max(.08, (1 - l) * .9 + .05)
        s = min(s, .6)
    out = '#%02x%02x%02x' % tuple(round(x * 255) for x in colorsys.hls_to_rgb(h, l, s))
    return out + ('%02x' % round(a * 255) if a < 1 else '')


def split_top(text, sep):
    parts, depth, quote, last = [], 0, '', 0
    for i, c in enumerate(text):
        if quote:
            if c == quote:
                quote = ''
        elif c in '"\'':
            quote = c
        elif c == '(':
            depth += 1
        elif c == ')':
            depth -= 1
        elif c == sep and not depth:
            parts.append(text[last:i])
            last = i + 1
    parts.append(text[last:])
    return parts


def blocks(css):
    """Yield (prelude, body) for each top-level rule."""
    depth, quote, start, brace = 0, '', 0, 0
    for i, c in enumerate(css):
        if quote:
            if c == quote:
                quote = ''
        elif c in '"\'':
            quote = c
        elif c == '{':
            if not depth:
                brace = i
            depth += 1
        elif c == '}':
            depth -= 1
            if not depth:
                yield css[start:brace].strip(), css[brace + 1:i]
                start = i + 1
        elif c == ';' and not depth:
            start = i + 1


def declaration(prop, value, keep_text):
    def swap(piece):
        if piece.startswith('url('):
            return piece.replace('%23F6FBFF', '%23111B2E')
        if keep_text and prop == 'color':
            return piece
        return COLOR.sub(lambda m: convert(m[0], prop), piece)
    return prop + ':' + ''.join(swap(p) for p in re.split(r'(url\("[^"]*"\)|url\([^)]*\))', value))


def light_rules(css):
    out = []
    for prelude, body in blocks(re.sub(r'/\*.*?\*/', '', css, flags=re.S)):
        if prelude.startswith('@'):
            if prelude.startswith(('@media', '@supports')):
                inner = light_rules(body)
                if inner:
                    out.append(prelude + '{' + inner + '}')
            continue
        pairs = []
        for item in split_top(body, ';'):
            prop, colon, value = item.partition(':')
            prop = prop.strip()
            custom = prop.startswith('--') and COLOR.search(value)
            if colon and (custom or prop.startswith(COLOR_PROPS)):
                pairs.append((prop, value.strip()))
        selectors = [s.strip() for s in split_top(prelude, ',') if not SKIP.search(s.strip())]
        if not pairs or not selectors:
            continue
        # Text on a solid accent fill (save, primary buttons) stays as designed.
        keep_text = any(p.startswith('background') and any(is_accent(c) for c in COLOR.findall(v)) for p, v in pairs)
        scoped = []
        for s in selectors:
            m = re.match(r'(:root|html)(?![\w-])', s)
            scoped.append('html.light' + s[m.end():] if m else 'html.light ' + s)
        out.append(','.join(scoped) + '{' + ';'.join(declaration(p, v, keep_text) for p, v in pairs) + '}')
    return '\n'.join(out)


# Things a colour swap cannot decide. The drawing keeps its own dark sheet
# unless '도면 밝은 배경' is on, because its lines are drawn in light colours.
FIXES = '''
html.light{color-scheme:light;--system-home-top:#e4edf9;--system-edit-top:#edf2f8}html.light .hex{stroke:#111b2e}
html.light body:not(.day) #stage{background-color:#0b1220;background-image:radial-gradient(#23344d .75px,transparent 1px);background-size:24px 24px}
html.light body:not(.day) #stage.dwgModel{background-color:#212830}
html.light body.day #stage{background-color:#112030;background-image:radial-gradient(#23344d .75px,transparent 1px);background-size:24px 24px}
html.light :is(header,#homeBrand,#busy) strong span svg g{fill:#111b2e}
html.light body nav#bar button.on,html.light body nav#bar button.on svg{color:#fff!important;stroke:#fff}
html.light #fileHome .homeChoices button{background:#dbe8ff;border-color:#a9c4f5;color:#10264d}
html.light #fileHome #homeSkp{background:#d8f1ee;border-color:#9fd6ce;color:#0c3b37}
html.light #fileHome .homeChoices button:after{color:#1c4a8a}
html.light #fileHome .homeChoices svg{color:#1f55b0}
html.light #fileHome #homeSkp svg{color:#0d7a6c}
html.light #fileHome .homeChoices small{color:#3c5272}
html.light #askDialog #askYes.danger{background:#c62f22;color:#fff}
html.light #homeBrand strong span svg path:nth-child(n+5){fill:#0d7a6c}
'''


def light_style(html):
    css = '\n'.join(re.findall(r'<style>(.*?)</style>', html, flags=re.S))
    return '<style>' + light_rules(css) + FIXES + '</style>'
