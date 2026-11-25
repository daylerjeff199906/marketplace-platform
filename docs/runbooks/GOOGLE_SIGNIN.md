# Runbook — Activar «Continuar con Google» (credenciales reales)

> Estado: el código está listo y probado con un Google **simulado** (`OIDC_PROVIDER=fake`, solo desarrollo). Con credenciales reales solo hay que seguir esta guía; **no hay que tocar código**. La integración real contra Google no se ha probado hasta que se ejecute el paso 6.

## Qué necesito tener a mano
- Una cuenta de Google que administrará el proyecto de Google Cloud.
- Los dominios finales de la tienda y del panel del vendedor (para producción). Para probar en local sirven las direcciones `127.0.0.1`.

## 1. Crear el proyecto y la pantalla de consentimiento
1. Entra a <https://console.cloud.google.com/> y crea un proyecto (p. ej. «Marketplace»).
2. **APIs y servicios → Pantalla de consentimiento de OAuth**: tipo **Externo**, nombre de la app, correo de soporte y de contacto.
3. Alcances: solo los básicos `openid`, `email` y `profile` (no se piden alcances sensibles, así que no requiere verificación de Google).
4. Mientras la app esté en «Pruebas», agrega como **usuarios de prueba** los correos con los que probarás. Para abrirla a cualquiera, **publica la app** (pasa a «En producción»).

## 2. Crear el cliente OAuth
1. **Credenciales → Crear credenciales → ID de cliente de OAuth → Aplicación web**.
2. **URI de redireccionamiento autorizados** (deben coincidir exactamente, con `https` en producción):

| Entorno | URI |
|---|---|
| Local, tienda | `http://127.0.0.1:3410/api/v1/auth/google/callback` |
| Local, vendedor | `http://127.0.0.1:3411/api/v1/auth/google/callback` |
| Producción, tienda | `https://<dominio-tienda>/api/v1/auth/google/callback` |
| Producción, vendedor | `https://<dominio-vendedor>/api/v1/auth/google/callback` |

3. Copia el **ID de cliente** y el **secreto**.

## 3. Configurar el servidor (nunca en git)
En el `.env` local (o en el gestor de secretos del servidor):

```env
OIDC_PROVIDER=google
GOOGLE_CLIENT_ID=<id>.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=<secreto>
```

- En producción `compose.prod.yml` ya lee `OIDC_PROVIDER`, `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`.
- La API **no arranca** con `OIDC_PROVIDER=google` si falta el ID o el secreto, y **no arranca** en producción con `OIDC_PROVIDER=fake`.
- `STOREFRONT_URL` y `SELLER_URL` deben ser las URL públicas reales: de ahí se arma la URI de retorno.

## 4. Aplicar
```powershell
pnpm stack:up      # reconstruye y reinicia con la nueva configuración
```

## 5. Verificar la configuración (sin iniciar sesión)
```powershell
curl http://127.0.0.1:4410/api/v1/public/config
```
Debe responder `"googleSignIn":true`. El botón «Continuar con Google» aparece en Ingresar y Crear cuenta de la tienda y del vendedor.

## 6. Prueba real (la que valida la integración)
1. Abre la tienda → Ingresar → **Continuar con Google** y entra con un usuario de prueba.
2. Comprueba que vuelves a la tienda con la sesión abierta (`/api/v1/me` devuelve `googleLinked: true`).
3. Repite desde el panel del vendedor (`/registro`) y verifica que aterrizas en el asistente de alta.
4. Prueba con un correo que ya tenía cuenta con contraseña: debe vincularse y la contraseña original seguir funcionando.
5. Cancela en la pantalla de Google: debe volver a Ingresar con el aviso «No pudimos completar el ingreso con Google».

## Seguridad (ya implementada, para que sepas qué esperar)
- Flujo de código con PKCE; el canje y la validación del `id_token` (firma, emisor, audiencia, vencimiento y nonce) ocurren en el servidor.
- Solo se acepta un correo marcado por Google como verificado.
- No se guardan tokens de Google, solo el identificador, el correo y el nombre.
- El backoffice (admin) **no** usa Google: sigue con contraseña (y MFA en la Ola 3).

## Problemas frecuentes
| Síntoma | Causa probable |
|---|---|
| Google muestra «redirect_uri_mismatch» | La URI registrada no coincide letra por letra (puerto, `http`/`https`, barra final). |
| Google muestra «acceso bloqueado» | La app está en «Pruebas» y el correo no es usuario de prueba. |
| Vuelve a Ingresar con «Google no confirmó tu correo» | La cuenta de Google no tiene el correo verificado. |
| No aparece el botón | `OIDC_PROVIDER` sigue en `none`, o la API no se reinició con la nueva configuración. |
