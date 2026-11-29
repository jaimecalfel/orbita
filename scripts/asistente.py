"""Administra tu asistente desde la PC (lo usa Claude Code).

Requiere la llave de administración en llaves/admin.txt (se crea con crearLlaveAdmin en Apps Script).
La URL del servidor se toma de web/config.js.

Ejemplos:
  python scripts/asistente.py resumen
  python scripts/asistente.py dinero 2026-12
  python scripts/asistente.py pestana T5                  (metas)
  python scripts/asistente.py llamar editarMeta '{"id":2,"prio":1}'
  python scripts/asistente.py llamar escribirFila '"T3"' '{"cta":301,"monto":2255.09,"frec":15,"prox":"2027-01-01","desc":"Crédito nómina"}'
  python scripts/asistente.py conciliar estado.json 201   (lista de cargos [{fecha,monto,desc}])
"""
import json, re, sys, urllib.request
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

ROOT = Path(__file__).resolve().parent.parent

def config():
    cfg = (ROOT / 'web' / 'config.js').read_text(encoding='utf-8')
    url = re.search(r"API_URL:\s*'([^']+)'", cfg).group(1)
    llave_f = ROOT / 'llaves' / 'admin.txt'
    if not llave_f.exists():
        sys.exit('Falta llaves/admin.txt — ejecuta crearLlaveAdmin en Apps Script y pega ahí la llave.')
    return url, llave_f.read_text(encoding='utf-8').strip()

def llamar(fn, *args):
    url, llave = config()
    body = json.dumps({'deviceToken': llave, 'fn': fn, 'args': list(args)}).encode('utf-8')
    req = urllib.request.Request(url, data=body, headers={'Content-Type': 'text/plain;charset=utf-8'})
    with urllib.request.urlopen(req, timeout=120) as r:   # urllib sigue la redirección de Apps Script
        j = json.loads(r.read().decode('utf-8'))
    if not j.get('ok'):
        sys.exit('Error: ' + str(j.get('error')))
    return j.get('data')

def main(a):
    if not a:
        print(__doc__); return
    cmd = a[0]
    if cmd == 'resumen':
        out = llamar('resumen')
    elif cmd == 'dinero':
        out = llamar('dinero', a[1] if len(a) > 1 else None)
    elif cmd == 'pestana':
        out = llamar('leerPestana', a[1])
    elif cmd == 'conciliar':
        cargos = json.loads(Path(a[1]).read_text(encoding='utf-8'))
        out = llamar('conciliar', cargos, int(a[2]) if len(a) > 2 else None)
    elif cmd == 'llamar':
        out = llamar(a[1], *[json.loads(x) for x in a[2:]])
    else:
        sys.exit('Comando desconocido. Usa: resumen | dinero | pestana | conciliar | llamar')
    print(json.dumps(out, ensure_ascii=False, indent=2, default=str))

if __name__ == '__main__':
    main(sys.argv[1:])
