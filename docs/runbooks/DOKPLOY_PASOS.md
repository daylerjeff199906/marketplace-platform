# Poner dondeki en producción con Dokploy, paso a paso

| Dirección | Qué es |
|---|---|
| `https://dondeki.wayri.site` | Tienda pública |
| `https://negocios.dondeki.wayri.site` | Panel del vendedor |
| `https://admin.dondeki.wayri.site` | Administración |
| `https://api.dondeki.wayri.site` | API (solo webhooks, Google y `/health`) |

Servidor: `45.232.148.245`. Sigue los pasos en orden.

---

## 0. Subir las correcciones a GitHub (en tu PC)

Dokploy construye desde GitHub (`daylerjeff199906/marketplace-platform`, rama `main`). Si las correcciones no están subidas, desplegar no cambia nada.

```powershell
git -C D:\FREELANCE\marketplace add .dockerignore apps docs infra packages
```

```powershell
git -C D:\FREELANCE\marketplace commit -m "Corregir el arranque de producción en modo vitrina y el despliegue en Dokploy"
```

```powershell
git -C D:\FREELANCE\marketplace push origin main
```

Si tienes activado el despliegue automático en Dokploy, el `push` ya inicia un despliegue. Haz antes los pasos 1 y 2 para no desplegar dos veces.

---

## 1. DNS

En el proveedor del dominio `wayri.site`, crea estos registros:

| Tipo | Nombre | Valor |
|---|---|---|
| A | `negocios.dondeki` | `45.232.148.245` |
| A | `admin.dondeki` | `45.232.148.245` |

`dondeki` y `api.dondeki` ya existen. Comprueba los nuevos antes de desplegar, o no se emitirá el certificado HTTPS:

```powershell
nslookup negocios.dondeki.wayri.site 1.1.1.1
```

```powershell
nslookup admin.dondeki.wayri.site 1.1.1.1
```

---

## 2. Configurar el servicio en Dokploy

### 2.1 General

Ya tienes el servicio creado. Revisa que tenga:

- Tipo: **Compose**
- Repositorio: `daylerjeff199906/marketplace-platform`, rama `main`
- **Compose Path**: `./infra/compose.dokploy.yml`

### 2.2 Domains

Déjala **vacía**. Las rutas ya están declaradas en el compose. Si añades dominios ahí, Traefik recibe rutas duplicadas y deja de enrutar.

### 2.3 Environment

> **Importante:** si ya desplegaste antes, **no cambies** `POSTGRES_PASSWORD`, `TOKEN_ENCRYPTION_KEY`, `S3_ACCESS_KEY` ni `S3_SECRET_KEY`. La base y los archivos ya creados dejarían de abrir. Solo corrige los dominios y añade lo que falte.

```env
STOREFRONT_DOMAIN=dondeki.wayri.site
SELLER_DOMAIN=negocios.dondeki.wayri.site
ADMIN_DOMAIN=admin.dondeki.wayri.site
API_DOMAIN=api.dondeki.wayri.site

APP_NAME=dondeki

# Secretos (ver abajo cómo generarlos; conserva los que ya tengas)
POSTGRES_PASSWORD=
REDIS_PASSWORD=
S3_ACCESS_KEY=
S3_SECRET_KEY=
TOKEN_ENCRYPTION_KEY=

# Super administrador (usa tu correo real; contraseña de 12 caracteres o más)
BOOTSTRAP_ADMIN_EMAIL=
BOOTSTRAP_ADMIN_PASSWORD=

# Modo vitrina: catálogo y pedidos por WhatsApp, sin pagos en línea
SALES_MODE=catalog
PLATFORM_WHATSAPP=

# Correo
EMAIL_PROVIDER=resend
RESEND_API_KEY=
RESEND_FROM_EMAIL=
RESEND_FROM_NAME=dondeki
```

Para generar secretos **nuevos**, en la terminal del servidor:

```bash
openssl rand -hex 24      # contraseñas y claves S3 (una vez por cada una)
openssl rand -base64 32   # solo TOKEN_ENCRYPTION_KEY
```

Notas:

- `RESEND_API_KEY` es obligatoria: sin ella el `worker` (correos) no arranca.
- `RESEND_FROM_EMAIL` debe ser de un dominio verificado en Resend.
- `PLATFORM_WHATSAPP` es opcional: solo dígitos con código de país, por ejemplo `51999999999`.

Guarda con **Save**.

---

## 3. Desplegar

Pulsa **Deploy** y espera. La primera construcción puede tardar bastante (cuatro aplicaciones).

Los servicios `migrate` y `bootstrap` corren solos y terminan: es normal verlos detenidos con código `0`.

### Comprobar

```bash
curl -i https://api.dondeki.wayri.site/health/ready
```

Debe responder **200**. Luego abre:

- https://dondeki.wayri.site — ya no debe decir «No pudimos conectar con el servidor».
- https://negocios.dondeki.wayri.site/ingresar
- https://admin.dondeki.wayri.site

---

## 4. Restaurar tus datos (Wayri, Temu y Quesos niepos)

Hazlo solo cuando el paso 3 responda bien.

> Esto **reemplaza toda la base de producción**, incluidas las cuentas que existan allí. El script guarda antes una copia en `antes/`.

El paquete tiene datos personales y contraseñas cifradas. No lo compartas ni lo subas a GitHub.

### 4.1 Copiarlo al servidor (desde tu PC)

Cambia `USUARIO` por tu usuario SSH:

```powershell
scp D:\FREELANCE\marketplace\backups\dondeki-produccion.tar.gz USUARIO@45.232.148.245:~/
```

### 4.2 Restaurar (en el servidor)

```bash
tar -xzf dondeki-produccion.tar.gz
cd dondeki-produccion
docker compose ls
```

En la lista, copia el nombre del proyecto de dondeki y úsalo aquí:

```bash
bash restaurar.sh NOMBRE_DEL_PROYECTO
```

Escribe `SI` cuando lo pida. Al final debe decir `192 archivos subidos` y `Listo.`

### 4.3 Borrar el paquete del servidor

Cuando hayas comprobado que todo está bien:

```bash
cd ~ && rm -rf dondeki-produccion dondeki-produccion.tar.gz
```

Esto también borra la copia previa de `antes/`. Si quieres conservarla, cópiala primero a otro sitio.

---

## 5. Después de restaurar

- **Tu acceso:** el correo y la contraseña que usas en tu PC. Si es una contraseña débil, cámbiala.
- **Administración:** el primer ingreso pide configurar la verificación en dos pasos.
- **Otros usuarios:** entran con «Olvidé mi contraseña».
- **Catálogo:** se verá vacío hasta que publiques los productos; se importaron como borrador.
- **Categorías:** en el siguiente despliegue se añaden las categorías iniciales junto a las tuyas. Puedes desactivar desde Administración las que sobren.
- `BOOTSTRAP_ADMIN_EMAIL` debe ser tu correo: si pones otro, el siguiente despliegue crea un segundo super administrador.

---

## URLs y redirecciones

Las redirecciones van en el compose: no hay que crearlas en Dokploy ni en el DNS.

| Desde | Va a |
|---|---|
| `http://` de los cuatro dominios | el mismo en `https://` |
| «Ingresar» y «Registro» de vendedor en la tienda | `negocios.dondeki.wayri.site` |
| `/api/v1/*` en tienda, vendedor y admin | la API, por la red interna |

Solo si activas el acceso con Google (`OIDC_PROVIDER=google`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), registra estos URI de redirección en Google Cloud:

```text
https://dondeki.wayri.site/api/v1/auth/google/callback
https://negocios.dondeki.wayri.site/api/v1/auth/google/callback
```

---

## Si algo falla

En Dokploy abre **Logs** y elige el contenedor.

| Síntoma | Dónde mirar |
|---|---|
| «No pudimos conectar con el servidor» | Log de `api`. Suele ser una variable que falta: el mensaje dice cuál |
| No llegan los correos | Log de `worker`; revisa `RESEND_API_KEY` y `RESEND_FROM_EMAIL` |
| Error de contraseña en Postgres | Cambiaste `POSTGRES_PASSWORD` después del primer despliegue: vuelve a la anterior |
| Certificado inválido o dominio que no abre | DNS (paso 1), y que **Domains** esté vacía |
| «Vender» lleva a otro dominio | Corrige `SELLER_DOMAIN` y vuelve a desplegar (se fija al construir) |

Los backups periódicos de producción son aparte: `infra/scripts/backup.sh`.
