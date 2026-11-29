# Mi Asistente

Asistente personal con IA, instalable como app (PWA) en PC y en el móvil (también en plegables, abierto o cerrado). Incluye agenda, rol de guardias, pendientes, finanzas al estilo Mobills, salud, súper e ideas proactivas.

- **Frente:** `public/` en GitHub Pages. Se genera con `python scripts/build_public.py`.
- **Backend:** Google Apps Script (`app/*.gs`), con datos en Google Sheets, Calendar, Tasks y Gmail, e IA de Claude.
- **Acceso:** “Iniciar sesión con Google” (Google Identity Services + FedCM). El backend verifica el ID token y solo acepta al dueño (`OWNER_EMAIL`).
- **Privacidad:**
  - Los datos personales van en `app/Privado.gs` y `app/Seed.gs`, que nunca se suben. Las plantillas son `*.ejemplo.gs`.
  - `scripts/check_privacy.py` bloquea publicaciones y commits que contengan datos personales.
