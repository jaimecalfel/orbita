"""Arma la carpeta public/ (lo único que se publica en GitHub Pages).
Uso:  python scripts/build_public.py
- Une index + estilos + lógica de app/ en public/index.html.
- Agrega PWA (manifest, service worker), inicio de sesión con Google y config.js.
- Genera los íconos.
- Al final corre la revisión de privacidad: si encuentra un dato personal, falla.
"""
import shutil, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP, WEB, OUT = ROOT / 'app', ROOT / 'web', ROOT / 'public'

def icons(dst):
    from PIL import Image, ImageDraw
    dst.mkdir(parents=True, exist_ok=True)
    def draw(size, pad_ratio, rounded):
        im = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        top, bot = (127, 180, 255), (47, 128, 237)
        grad = Image.new('RGBA', (size, size))
        g = ImageDraw.Draw(grad)
        for y in range(size):
            t = y / size
            g.line([(0, y), (size, y)], fill=tuple(int(top[i] + (bot[i] - top[i]) * t) for i in range(3)) + (255,))
        mask = Image.new('L', (size, size), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * (0.22 if rounded else 0)), fill=255)
        im.paste(grad, (0, 0), mask)
        d = ImageDraw.Draw(im)
        c, r = size / 2, size * (0.5 - pad_ratio)
        k = 0.28  # cintura de la estrella de 4 puntas
        pts = [(c, c - r), (c + r * k, c - r * k), (c + r, c), (c + r * k, c + r * k), (c, c + r), (c - r * k, c + r * k), (c - r, c), (c - r * k, c - r * k)]
        d.polygon(pts, fill=(255, 255, 255, 255))
        r2, cx2, cy2 = r * 0.32, c + r * 0.72, c - r * 0.72
        d.polygon([(cx2, cy2 - r2), (cx2 + r2 * k, cy2 - r2 * k), (cx2 + r2, cy2), (cx2 + r2 * k, cy2 + r2 * k), (cx2, cy2 + r2), (cx2 - r2 * k, cy2 + r2 * k), (cx2 - r2, cy2), (cx2 - r2 * k, cy2 - r2 * k)], fill=(255, 255, 255, 230))
        return im
    draw(192, 0.2, True).save(dst / 'icon-192.png')
    draw(512, 0.2, True).save(dst / 'icon-512.png')
    draw(512, 0.3, False).save(dst / 'maskable-512.png')
    draw(180, 0.2, False).save(dst / 'apple-touch-icon.png')

HEAD = '''  <link rel="manifest" href="manifest.webmanifest">
  <meta name="theme-color" content="#2f80ed">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="referrer" content="strict-origin-when-cross-origin">
  <link rel="icon" href="icons/icon-192.png">
  <link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
  <script src="config.js"></script>
  <script src="https://accounts.google.com/gsi/client" async></script>
  <script src="auth.js"></script>
  <script src="lock.js"></script>
'''
SW = '''<script>
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js'));
</script>
'''

def main():
    OUT.mkdir(exist_ok=True)
    for f in OUT.rglob('*'):   # limpia archivos viejos sin borrar carpetas (OneDrive las bloquea)
        if f.is_file():
            try: f.unlink()
            except OSError: pass
    html = (APP / 'index.html').read_text(encoding='utf-8')
    html = html.replace('  <base target="_top">\n', '')
    html = html.replace("<?!= include('styles'); ?>", (APP / 'styles.html').read_text(encoding='utf-8'))
    html = html.replace("<?!= include('app.js'); ?>", (APP / 'app.js.html').read_text(encoding='utf-8') + SW)
    html = html.replace('</title>\n', '</title>\n' + HEAD, 1)
    assert '<?' not in html, 'quedó una etiqueta de Apps Script sin reemplazar'
    (OUT / 'index.html').write_text(html, encoding='utf-8')
    for f in ['auth.js', 'lock.js', 'config.js', 'sw.js', 'manifest.webmanifest']:
        shutil.copy(WEB / f, OUT / f)
    (OUT / '.nojekyll').write_text('')
    icons(OUT / 'icons')
    print('public/ listo')
    r = subprocess.run([sys.executable, str(ROOT / 'scripts' / 'check_privacy.py'), 'public'], cwd=ROOT)
    sys.exit(r.returncode)

if __name__ == '__main__':
    main()
