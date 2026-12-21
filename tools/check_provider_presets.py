#!/usr/bin/env python3
"""Check that the Linux model picker and provider relay use the same catalog."""

import json
from pathlib import Path
import re
import sys


def check(root):
    linux = root / 'linux' / 'multiverse-rp'
    backend = json.loads((linux / 'providers.json').read_text(encoding='utf-8'))
    script = (linux / 'static' / 'providers.js').read_text(encoding='utf-8')
    assignment = re.fullmatch(r'\s*const\s+PORTABLE_PROVIDER_PRESETS\s*=\s*(\{.*\})\s*;\s*', script, re.S)
    if assignment is None:
        raise ValueError('static/providers.js must assign a JSON catalog to PORTABLE_PROVIDER_PRESETS')
    frontend = json.loads(assignment.group(1))
    different = sorted(name for name in backend.keys() | frontend.keys()
                       if name not in backend or name not in frontend or backend[name] != frontend[name])
    if different:
        raise ValueError('Linux provider presets differ between providers.json and static/providers.js: '
                         + ', '.join(different))
    return len(backend)


if __name__ == '__main__':
    try:
        count = check(Path(__file__).resolve().parents[1])
    except (OSError, ValueError) as error:
        sys.exit(str(error))
    print(f'Linux provider presets match ({count} providers).')
