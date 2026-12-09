# Activación de las dos cuentas de Woodstock (7.5.0, desarrollo)

No publicar como sustituto de Woodstock 7.4.0 hasta completar el aislamiento del reproductor, el cierre de sesión y la migración explícita de recuerdos.

1. En WoodstockMemory, Authentication > Users, invitar a los dos titulares con sus correos reales; verificar cada correo y vincular sus UUID a los slots 1 y 2 de public.woodstock_accounts. No habilitar registro público. No reutilizar contraseñas ni enviarlas por chat.
2. Configurar un proveedor SMTP propio y comprobar la entrega de correo a ambos titulares. En la plantilla **Reset Password**, incluir el código de un solo uso `{{ .Token }}` (seis dígitos). Configurar vencimiento corto y límites de envío. El formulario usa verify con tipo recovery, no acepta un token de acceso como código.
3. Configurar en el servidor, mediante variables de entorno (nunca en HTML):
   - WOODSTOCK_ACCOUNT_URL: URL de WoodstockMemory.
   - WOODSTOCK_ACCOUNT_PUBLIC_KEY: clave publishable (o anon legado). Nunca service_role ni secret.
   - WOODSTOCK_ACCOUNT_ORIGIN: origen HTTPS exacto de la página, sin barra final.
   - WOODSTOCK_MEMORY_STORE_KEY: secreto existente del servidor para el directorio privado. El correo ya no se obtiene de variables fijas, sino del directorio vinculado a auth.users y actualizado solo tras confirmación.
4. La ruta /woodstock-account-preview.html solo habilita los controles reales cuando /api/woodstock-account/status informa enabled. Se usa cookie opaca HttpOnly, Secure, SameSite=Strict y sesión de servidor de máximo una hora, sin refresh token. Un reinicio del servidor obliga a entrar de nuevo. Las fotos reales se ven y editan tras iniciar sesión; las tarjetas sin autenticar usan avatares genéricos, para no exponer perfiles privados.
5. Probar contraseña incorrecta, acceso independiente, recuperación y código caducado, cierre de sesión, dos pestañas y edición propia. Las pruebas del repositorio simulan el proveedor; no sustituyen las pruebas de entrega y autenticación reales.
6. Pendiente: integrar sesión con biblioteca compartida y reemplazar todas las rutas y claves locales de memoria global por datos individuales; migrar recuerdos antiguos únicamente tras confirmar su titular; bloquear acceso antiguo a memorias cuando se active multiusuario; probar reproductor real completo. No conectar ambas cuentas al flujo anterior mientras esto esté pendiente.

WhatsApp requiere otro proveedor de mensajería y verificación de números; no está habilitado.

## Cambio de credenciales

Mantener Secure Email Change activado (confirmación del correo anterior y nuevo), configurar la plantilla Change Email Address con `{{ .Token }}` y comprobar ambos códigos por separado. El cambio requiere la contraseña actual. El identificador UUID permanece intacto. La plantilla Reset Password también debe incluir `{{ .Token }}`. No activar el acceso hasta probar SMTP y ambas verificaciones reales. Las pruebas simuladas no comprueban la entrega ni la configuración real del proveedor. Revisar protección de contraseñas filtradas, que el asesor de seguridad reportó desactivada.

## Primera integración R2

La vista de cuenta autenticada puede consultar y reproducir los archivos comunes por /api/woodstock-account/library/tracks y /api/woodstock-account/library/stream/:id?slot=N. No necesita la contraseña antigua de la biblioteca, no crea cookies de streaming antiguas y revalida identidad en cada petición, incluida la lectura parcial de audio. Las rutas Connect, memoria global, escritura, eliminación y metadatos quedan fuera de la lista de rutas permitidas. La vista es deliberadamente de solo lectura; la integración completa con woodstock.html, las favoritas y preferencias privadas, el aislamiento de IndexedDB y la migración de memoria siguen pendientes. Los accesos históricos del reproductor estable siguen intactos; no afirmar que la memoria antigua sea privada por usuario hasta retirar esos accesos tras la migración.
