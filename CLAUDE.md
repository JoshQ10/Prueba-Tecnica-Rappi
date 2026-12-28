# Prueba Técnica Rappi — Disponibilidad de tiendas

Dashboard de disponibilidad histórica + chatbot sobre los mismos datos.
Monorepo: `backend/` (FastAPI, se despliega en Azure) y `frontend/` (React + Vite, se despliega en Vercel).

**Antes de trabajar, lee `docs/ARQUITECTURA.md`**: describe el dataset, las definiciones de negocio
(incidente, gap, disponibilidad), el stack elegido y el contrato de la API. Es la fuente de verdad.

- Responde y documenta en español.
- La sesión de backend sólo toca `backend/`; la de frontend sólo `frontend/`.
- No cambies el contrato de la API sin actualizar primero `docs/ARQUITECTURA.md`.
- Los CSV de `Archivo/` son de sólo lectura.
- Python local: usar el launcher `py` (no hay `python` en PATH). Runtime objetivo: Python 3.12.
