"""Crea la llave de firma de la app Android (PKCS12) sin necesidad de instalar Java.
Uso: python scripts/crear_llave_android.py
Genera (en la carpeta llaves/, que NUNCA se sube a GitHub):
  - firma-android.p12           → la llave
  - firma-android.base64.txt    → la misma llave en texto, para pegar como secreto en GitHub
  - LEEME.txt                   → contraseña y huella SHA-1 (para Google Cloud)
Si la llave ya existe, no la reemplaza (perderla impediría actualizar la app).
"""
import base64, datetime, secrets, sys
from pathlib import Path
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509.oid import NameOID

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

DIR = Path(__file__).resolve().parent.parent / 'llaves'
P12 = DIR / 'firma-android.p12'

def main():
    DIR.mkdir(exist_ok=True)
    if P12.exists():
        print('Ya existe llaves/firma-android.p12 — no se reemplaza.')
        print((DIR / 'LEEME.txt').read_text(encoding='utf-8'))
        return
    pwd = secrets.token_urlsafe(24)
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, 'Mi Asistente')])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(now - datetime.timedelta(days=1))
            .not_valid_after(now + datetime.timedelta(days=365 * 30)).sign(key, hashes.SHA256()))
    data = pkcs12.serialize_key_and_certificates(b'asistente', key, cert, None,
                                                 serialization.BestAvailableEncryption(pwd.encode()))
    P12.write_bytes(data)
    (DIR / 'firma-android.base64.txt').write_text(base64.b64encode(data).decode())
    sha1 = cert.fingerprint(hashes.SHA1()).hex(':').upper()
    info = (f'Contraseña de la llave (secreto KEYSTORE_PASSWORD): {pwd}\n'
            f'Alias: asistente\n'
            f'Huella SHA-1 (para el cliente Android en Google Cloud): {sha1}\n'
            'NO borres ni compartas esta carpeta. Haz una copia en un lugar seguro.\n')
    (DIR / 'LEEME.txt').write_text(info, encoding='utf-8')
    print('Llave creada en llaves/. Huella SHA-1:', sha1)

if __name__ == '__main__':
    main()
