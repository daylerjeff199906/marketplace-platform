# Poner AquíYa en producción con Dokploy, paso a paso

| Dirección | Qué es |
|---|---|
| `https://aquiya.wayri.site` | Tienda pública |
| `https://aquiya.vendedor.wayri.site` | Panel del vendedor |
| `https://aquiya.admin.wayri.site` | Administración |
| `https://aquiya.api.wayri.site` | API (solo webhooks, Google y `/health`) |

Servidor: `45.232.148.245`. Sigue los pasos en orden.

---

## 0. Subir los cambios a GitHub (en tu PC)

Dokploy construye desde GitHub (`daylerjeff199906/marketplace-platform`, rama `main`). Si los cambios no están subidos, desplegar no cambia nada.

```powershell
git -C D:\FREELANCE\marketplace add .env.example AGENTS.md README.md apps docs infra packages
```

```powershell
git -C D:\FREELANCE\marketplace commit -m "Cambiar la marca a AquíYa"
```

```powershell
git -C D:\FREELANCE\marketplace push origin main
```

Si tienes el despliegue automático en Dokploy, haz antes los pasos 1 y 2 para no desplegar dos veces.

---

## 1. DNS

Hoy `wayri.site` usa el DNS de **GoDaddy** (`ns65/ns66.domaincontrol.com`), no el de Cloudflare. Crea los registros donde estén los servidores de nombres.

| Tipo | Nombre | Valor |
|---|---|---|
| A | `aquiya` | `45.232.148.245` |
| A | `aquiya.vendedor` | `45.232.148.245` |
| A | `aquiya.admin` | `45.232.148.245` |
| A | `aquiya.api` | `45.232.148.245` |

### Con GoDaddy (lo más simple)

GoDaddy → **Mis productos** → `wayri.site` → **DNS** → **Agregar registro**. Escribe solo el nombre de la tabla, sin `.wayri.site`.

### Si prefieres Cloudflare

1. En Cloudflare, **Add a site** → `wayri.site`, plan gratuito.
2. Cloudflare importa los registros. **Compáralos uno por uno con los de GoDaddy antes de seguir**: tus otros proyectos de `wayri.site` dependen de ellos.
3. En GoDaddy, cambia los servidores de nombres por los dos que indique Cloudflare.
4. En **DNS → Records**, crea los cuatro registros con **Proxy status: DNS only** (nube gris).

La nube gris es obligatoria aquí: el certificado gratuito de Cloudflare no cubre `aquiya.vendedor.wayri.site` (dos niveles). Los certificados los emite Traefik en tu servidor.

### Comprobar antes de desplegar

```powershell
"aquiya","aquiya.vendedor","aquiya.admin","aquiya.api" | ForEach-Object { nslookup "$_.wayri.site" 1.1.1.1 }
```

Cada uno debe responder `45.232.148.245`.

---

## 2. Configurar el servicio en Dokploy

### 2.1 General

- Tipo: **Compose**
- Repositorio: `daylerjeff199906/marketplace-platform`, rama `main`
- **Compose Path**: `./infra/compose.dokploy.yml`

### 2.2 Domains

Déjala **vacía**. Las rutas ya están declaradas en el compose.

### 2.3 Environment

> **Importante:** como ya desplegaste antes, **no cambies** `POSTGRES_PASSWORD` ni `TOKEN_ENCRYPTION_KEY`: la base ya creada dejaría de abrir. `S3_ACCESS_KEY` y `S3_SECRET_KEY` ya no se usan.

```env
STOREFRONT_DOMAIN=aquiya.wayri.site
SELLER_DOMAIN=aquiya.vendedor.wayri.site
ADMIN_DOMAIN=aquiya.admin.wayri.site
API_DOMAIN=aquiya.api.wayri.site

APP_NAME=AquíYa

# Secretos (conserva los que ya tienes)
POSTGRES_PASSWORD=
REDIS_PASSWORD=
TOKEN_ENCRYPTION_KEY=

# Archivos en Cloudflare R2 (ver abajo)
CLOUDFLARE_R2_ACCOUNT_ID=
CLOUDFLARE_R2_ACCESS_KEY_ID=
CLOUDFLARE_R2_SECRET_ACCESS_KEY=
CLOUDFLARE_R2_BUCKET_NAME=

# Super administrador (tu correo real; contraseña de 12 caracteres o más)
BOOTSTRAP_ADMIN_EMAIL=
BOOTSTRAP_ADMIN_PASSWORD=

# Modo vitrina: catálogo y pedidos por WhatsApp, sin pagos en línea
SALES_MODE=catalog
PLATFORM_WHATSAPP=

# Correo (paso 6)
RESEND_API_KEY=
RESEND_FROM_EMAIL=
RESEND_FROM_NAME=AquíYa

# Google (paso 7). Deja none hasta tener las credenciales.
OIDC_PROVIDER=none
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
```

Para generar secretos **nuevos** (solo en una instalación desde cero):

```bash
openssl rand -hex 24      # contraseñas (una vez por cada una)
openssl rand -base64 32   # solo TOKEN_ENCRYPTION_KEY
```

### Archivos en Cloudflare R2

Las fotos y documentos se guardan en R2; la API los sirve. En Cloudflare → **R2**:

1. Crea un bucket **solo para AquíYa**, con el **acceso público desactivado**: ahí van también documentos de identidad de los negocios.
2. **Manage R2 API Tokens → Create**, permiso *Object Read & Write*, limitado a ese bucket.
3. Copia el ID de cuenta, el *Access Key ID*, el *Secret Access Key* y el nombre del bucket a las cuatro variables.

Los archivos que ya hubiera en el almacenamiento anterior (volumen `minio_data`) **no se copian solos**. No borres ese volumen hasta comprobar que las fotos se ven.

Guarda con **Save**.

---

## 3. Desplegar

Pulsa **Deploy** (no basta con reiniciar: los dominios se fijan al construir). Los servicios `migrate` y `bootstrap` corren solos y terminan: es normal verlos detenidos con código `0`.

```bash
curl -i https://aquiya.api.wayri.site/health/ready
```

Debe responder **200**. Luego abre:

- https://aquiya.wayri.site
- https://aquiya.vendedor.wayri.site/ingresar
- https://aquiya.admin.wayri.site

Las direcciones anteriores (`dondeki…`) dejan de responder.

---

## 4. Restaurar tus datos (Wayri, Temu y Quesos niepos)

Hazlo solo cuando el paso 3 responda bien, y solo si todavía no lo hiciste.

> Esto **reemplaza toda la base de producción**, incluidas las cuentas que existan allí. El script guarda antes una copia en `antes/`.

El paquete conserva el nombre anterior (`dondeki-produccion`). Tiene datos personales y contraseñas cifradas: no lo compartas ni lo subas a GitHub.

Desde tu PC, cambiando `USUARIO` por tu usuario SSH:

```powershell
scp D:\FREELANCE\marketplace\backups\dondeki-produccion.tar.gz USUARIO@45.232.148.245:~/
```

En el servidor:

```bash
tar -xzf dondeki-produccion.tar.gz
cd dondeki-produccion
docker compose ls
```

Copia de la lista el nombre del proyecto y úsalo aquí:

```bash
bash restaurar.sh NOMBRE_DEL_PROYECTO
```

Escribe `SI` cuando lo pida. Al final debe decir `192 archivos subidos` y `Listo.` Cuando compruebes que todo está bien, borra el paquete del servidor:

```bash
cd ~ && rm -rf dondeki-produccion dondeki-produccion.tar.gz
```

---

## 5. Después de restaurar

- **Tu acceso:** el correo y la contraseña que usas en tu PC. Si es una contraseña débil, cámbiala.
- **Administración:** el primer ingreso pide configurar la verificación en dos pasos.
- **Otros usuarios:** entran con «Olvidé mi contraseña».
- **Catálogo:** se verá vacío hasta que publiques los productos; se importaron como borrador.
- `BOOTSTRAP_ADMIN_EMAIL` debe ser tu correo: con otro, el siguiente despliegue crea un segundo super administrador.

---

## 6. Correo con Resend

Sin `RESEND_API_KEY` el `worker` no arranca.

**Opción rápida:** si ya tienes un dominio verificado en Resend (el que usa tu `.env` local), pon ese mismo remitente en `RESEND_FROM_EMAIL`.

**Con la dirección de la marca** (`no-reply@aquiya.wayri.site`):

1. Resend → **Domains → Add Domain** → `aquiya.wayri.site`.
2. Si Resend muestra **Auto configure** (GoDaddy), úsalo: crea los registros solo. Si no, créalos a mano copiando tipo, nombre y valor tal como los muestra (hoy son un `TXT` para DKIM y registros `CNAME` para el envío). Copia cada valor completo: en pantalla aparece recortado con `[…]`.

   En Cloudflare, con **DNS only**.
3. Pulsa **Verify** (puede tardar de minutos a horas).
4. **API Keys → Create API Key**, permiso *Sending access*. Va en `RESEND_API_KEY`.

El plan gratuito de Resend limita la cantidad de dominios.

---

## 7. Acceso con Google

En [Google Cloud Console](https://console.cloud.google.com), crea o elige un proyecto y abre **Google Auth Platform**.

1. **Branding:** nombre `AquíYa`, correo de asistencia, página principal `https://aquiya.wayri.site` y dominio autorizado `wayri.site`.
2. **Audience:** *External*. En *Testing* solo entran los usuarios de prueba que agregues; para todos, **Publish app**.
3. **Clients → Create client → Web application.** En *Authorized redirect URIs*:

   ```text
   https://aquiya.wayri.site/api/v1/auth/google/callback
   https://aquiya.vendedor.wayri.site/api/v1/auth/google/callback
   ```

4. Copia el ID y el secreto en Dokploy, cambia `OIDC_PROVIDER=google` y vuelve a desplegar.

**Logo:** `docs/brand/aquiya/google/aquiya-google-120.png` (120 × 120). Google solo muestra nombre y logo después de **verificar la marca**, y eso exige una página de privacidad en `aquiya.wayri.site` (la tienda **todavía no la tiene**) y verificar `wayri.site` en Search Console. El acceso con Google funciona sin subir el logo.

---

## Redirecciones

Van en el compose: no hay que crearlas en Dokploy ni en el DNS.

| Desde | Va a |
|---|---|
| `http://` de los cuatro dominios | el mismo en `https://` |
| «Ingresar» y «Registro» de vendedor en la tienda | `aquiya.vendedor.wayri.site` |
| `/api/v1/*` en tienda, vendedor y admin | la API, por la red interna |

---

## Si algo falla

En Dokploy abre **Logs** y elige el contenedor.

| Síntoma | Dónde mirar |
|---|---|
| «No pudimos conectar con el servidor» | Log de `api`. Suele ser una variable que falta: el mensaje dice cuál |
| No llegan los correos | Log de `worker`; revisa `RESEND_API_KEY` y `RESEND_FROM_EMAIL` |
| Error de contraseña en Postgres | Cambiaste `POSTGRES_PASSWORD` después del primer despliegue: vuelve a la anterior |
| Certificado inválido o dominio que no abre | DNS (paso 1), nube gris en Cloudflare, y que **Domains** esté vacía |
| «Vender» lleva a otro dominio | Corrige `SELLER_DOMAIN` y vuelve a desplegar |
| Google dice `redirect_uri_mismatch` | La URI del paso 7 no coincide letra por letra |

Los backups periódicos de producción son aparte: `infra/scripts/backup.sh`.
