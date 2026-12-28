# Despliegue: backend en Azure, frontend en Vercel

Orden recomendado: **1) backend en Azure → 2) frontend en Vercel con la URL del backend → 3) volver a Azure y añadir la URL de Vercel a CORS.**

## 1. Backend en Azure App Service (Linux, Python 3.12)

Requisitos: [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) y una suscripción (Azure for Students sirve).

```powershell
az login

# Variables (cambia el nombre: debe ser único global)
$RG="rg-rappi-availability"
$APP="rappi-availability-api"
$LOC="eastus"

az group create --name $RG --location $LOC

# Desde la carpeta backend/ (contiene requirements.txt y data/availability.parquet)
cd backend
az webapp up --name $APP --resource-group $RG --runtime "PYTHON:3.12" --sku B1 --location $LOC
```

`az webapp up` crea el plan y la app, sube el código y Oryx instala `requirements.txt` en el build.

Comando de arranque y variables de entorno:

```powershell
az webapp config set --name $APP --resource-group $RG `
  --startup-file "gunicorn -w 2 -k uvicorn.workers.UvicornWorker -b 0.0.0.0:8000 app.main:app"

az webapp config appsettings set --name $APP --resource-group $RG --settings `
  LLM_PROVIDER="grok" `
  GROK_API_KEY="<tu-api-key-de-xai>" `
  GROK_BASE_URL="https://api.grok.com/v1" `
  CORS_ORIGINS="http://localhost:5173" `
  SCM_DO_BUILD_DURING_DEPLOYMENT=true `
  WEBSITES_PORT=8000
```

Verificar:

- `https://<APP>.azurewebsites.net/api/v1/health`
- Swagger: `https://<APP>.azurewebsites.net/docs`
- Logs: `az webapp log tail --name $APP --resource-group $RG`

Redesplegar tras cambios: `cd backend; az webapp up --name $APP --resource-group $RG`.

> Alternativa CI/CD: en el portal de Azure → App Service → *Deployment Center* → GitHub → repo `JoshQ10/Prueba-Tecnica-Rappi`, rama `main`. Azure genera un workflow de GitHub Actions; editarlo para que use `working-directory: backend` / `package: backend`.

## 2. Frontend en Vercel

1. En [vercel.com](https://vercel.com) → **Add New → Project** → importar `JoshQ10/Prueba-Tecnica-Rappi`.
2. **Root Directory**: `frontend`. Framework preset: **Vite** (build `npm run build`, output `dist`).
3. **Environment Variables**:
   `VITE_API_BASE_URL = https://<APP>.azurewebsites.net`
   (las variables `VITE_*` se incrustan en el build: si cambias la URL, hay que redesplegar).
4. Deploy. Cada push a `main` redespliega solo; cada PR obtiene una URL de preview.

`frontend/vercel.json` para que el enrutado del SPA no dé 404 al recargar:

```json
{ "rewrites": [ { "source": "/(.*)", "destination": "/index.html" } ] }
```

## 3. Conectar ambos (CORS)

El navegador bloqueará las llamadas si el backend no autoriza el dominio de Vercel:

```powershell
az webapp config appsettings set --name $APP --resource-group $RG --settings `
  CORS_ORIGINS="http://localhost:5173,https://<tu-proyecto>.vercel.app"
```

El backend lee `CORS_ORIGINS` (separado por comas) y lo pasa a `CORSMiddleware`.
Si quieres aceptar también las URLs de preview de Vercel, el backend acepta además
`CORS_ORIGIN_REGEX` (p. ej. `https://<tu-proyecto>-.*\.vercel\.app`).

## Checklist de verificación

- [ ] `/api/v1/health` responde `dataset_loaded: true` en Azure.
- [ ] `/docs` abre Swagger y los endpoints se pueden probar desde ahí.
- [ ] El dashboard en Vercel carga gráficos (pestaña Network sin errores CORS).
- [ ] El chatbot responde (si da 503, falta `GROK_API_KEY` en Azure, o `ANTHROPIC_API_KEY` si `LLM_PROVIDER=anthropic`).
