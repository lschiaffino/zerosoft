# Deploys de producción por tanda

Mergear a `main` no despliega. Producción (zerosoft.ai) se construye por tanda: cada 2 horas, al minuto 7 de las
horas pares UTC, `.github/workflows/deploy-production.yml` construye en Vercel la cabeza de `main`, solo si
zerosoft.ai no la sirve todavía. Todo lo mergeado en esas 2 horas sale en un solo build.

## Por qué

Build CPU Minutes era ~95 % del gasto del proyecto en Vercel (noviembre de 2026: $371 de $388 en 30 días). Cada
build de `main` tarda ~10 min en una máquina de 14 núcleos y cuesta ~$0,70; con varios agentes mergeando entraban
~50 por día, uno por merge, y la mayoría quedaba reemplazado por el siguiente a los pocos minutos. Con la tanda son
como mucho 12 por día, y ninguno en las horas sin merges.

## Desplegar ya

- Actions › **Deploy production** › Run workflow, o `gh workflow run deploy-production.yml -R lschiaffino/zerosoft`
  (con `-f force=true` construye aunque zerosoft.ai ya sirva `main`).
- O el label **`deploy-now`** en el PR antes de que se mergee: al mergearse, despliega en el momento.
- Si GitHub Actions no anda: `vercel deploy --prod` desde un checkout limpio de `main` (sube el código desde la
  máquina; queda sin los datos del commit de GitHub).

Las corridas van de a una (concurrency `deploy-production`): una pedida a mano mientras otra construye espera.

## ¿Ya está en producción mi cambio?

```bash
node scripts/deploy-status.mjs <sha del merge>   # sin sha: origin/main
```

Lee el commit que sirve zerosoft.ai (`/api/version`, sin token) y dice si incluye el tuyo (es el mismo o lo
contiene). Sale con 0 si ya está y con 3 si todavía no, con la hora de la próxima tanda. Nunca digas "está en
producción" sin este chequeo.

`curl -s https://zerosoft.ai/api/version` da el mismo commit a mano.

## Qué hace la corrida

`scripts/deploy-main.mjs` (la decisión, sin red, en `scripts/deploy-plan.mjs`, probada en
`tests/unit/deploy-plan.test.ts`):

1. Lee la cabeza de `main` y el commit que sirve zerosoft.ai. Si son el mismo, termina.
2. Si hay un deploy de producción en curso, lo espera (dos a la vez terminan en desorden y gana el último en
   terminar, aunque sea el commit más viejo).
3. Si `main` ya está construido pero no servido, lo promueve sin construir. Si no, crea el deploy en Vercel desde
   GitHub (`gitSource`, con los datos del commit).
4. Espera el build y comprueba que zerosoft.ai sirva ese commit; si a los 5 minutos no, lo promueve y vuelve a
   comprobar. Si falla, la corrida queda en rojo en Actions.

`DRY_RUN=1` dice qué haría sin crear ni promover nada.

## Qué hace falta

- El secreto `VERCEL_DEPLOY_TOKEN` en GitHub (un token de Vercel con acceso al team). Sin él la corrida avisa y
  no hace nada.
- Que Vercel no construya cada push a `main`: `git.deploymentEnabled` en `vercel.json` sin `"main": true`. Mientras
  esté en `true`, cada merge sigue construyendo y la tanda solo cubre lo que haya quedado sin desplegar.
