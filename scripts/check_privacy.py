"""Revisión de privacidad: busca datos personales en lo que se va a publicar o subir a GitHub.
Uso:
  python scripts/check_privacy.py public          → revisa una carpeta
  python scripts/check_privacy.py --staged        → revisa lo que está por subirse con git (hook pre-commit)
Las palabras a buscar vienen de scripts/privacy_terms.txt (ese archivo NO se sube: está en .gitignore).
Sale con código 1 si encuentra algo, y la publicación o el commit se detienen.
"""
import re, subprocess, sys
try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TERMS_FILE = ROOT / 'scripts' / 'privacy_terms.txt'
GENERIC = [
    r'sk-ant-[A-Za-z0-9_-]{10,}',               # claves de Anthropic
    r'AIza[0-9A-Za-z_-]{30,}',                  # claves de Google API
    r'\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b', # números de tarjeta completos
    r'\b\d{18}\b',                              # CLABE
    r'"monto"\s*:\s*\d+\.\d{2}\b',               # montos con centavos en ejemplos
    r'[A-Za-z0-9._%+-]+@(gmail|hotmail|outlook|yahoo|icloud)\.com',
]
SKIP_EXT = {'.png', '.jpg', '.ico', '.webp'}

def terms():
    if not TERMS_FILE.exists():
        print('⚠ Falta scripts/privacy_terms.txt (tus palabras personales). Solo reviso patrones genéricos.')
        return []
    return [t.strip() for t in TERMS_FILE.read_text(encoding='utf-8').splitlines() if t.strip() and not t.startswith('#')]

def files_from(args):
    if args and args[0] == '--staged':
        out = subprocess.run(['git', 'diff', '--cached', '--name-only', '--diff-filter=ACM'], cwd=ROOT, capture_output=True, text=True).stdout
        return [ROOT / f for f in out.split()]
    base = ROOT / (args[0] if args else 'public')
    return [p for p in base.rglob('*') if p.is_file()]

def main():
    pats = [re.compile(re.escape(t), re.I) for t in terms()] + [re.compile(g) for g in GENERIC]
    hits = []
    for f in files_from(sys.argv[1:]):
        if f.suffix.lower() in SKIP_EXT or not f.exists() or f.name == 'privacy_terms.txt':
            continue
        try:
            text = f.read_text(encoding='utf-8')
        except UnicodeDecodeError:
            continue
        for n, line in enumerate(text.splitlines(), 1):
            for p in pats:
                m = p.search(line)
                if m:
                    hits.append(f'{f.relative_to(ROOT)}:{n}  →  "{m.group(0)}"')
    if hits:
        print('✖ DATOS PERSONALES ENCONTRADOS — no se publica:')
        print('\n'.join(hits[:50]))
        sys.exit(1)
    print('✔ Revisión de privacidad: sin datos personales')

if __name__ == '__main__':
    main()
