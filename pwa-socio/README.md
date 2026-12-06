# GymSync Socio — PWA

App instalable del socio. Sin build: HTML + CSS + JS servidos como estáticos.

## Funcionalidad

- **Login con PIN** (`POST /auth/login-pin`) y opción de demo sin backend.
- **Desbloqueo biométrico** con WebAuthn (huella / Face ID del dispositivo).
- **Pase de acceso con QR** generado en el cliente (`gymsync://access?user_id=…&gym_id=…`).
- **Rutinas** asignadas y **tienda** con pedidos y token de pickup.
- **Offline**: service worker para el shell y caché de datos en `localStorage`.

## Correr en local

```bash
npx --yes http-server . -p 4201 -c-1
```

Abrir `http://localhost:4201`. Para probar la biometría, `localhost` cuenta como origen seguro.

La URL de la API se arma sola con el host desde el que se abre la PWA, puerto 3000
(`http://localhost:3000/api/v1` en la PC, `http://192.168.x.x:3000/api/v1` desde el
celular). Se puede sobrescribir desde **Perfil → Preferencias**.

### Abrir desde el celular

1. Servir la PWA en toda la red: `npx --yes http-server . -p 4201 -c-1 -a 0.0.0.0`
2. Averiguar la IP de la PC (`ipconfig`): por ejemplo `192.168.0.101`.
3. En el celular, conectado al mismo Wi-Fi, abrir `http://192.168.0.101:4201`.
4. Permitir los puertos 4201 y 3000 en el Firewall de Windows si no carga.

Nota: por HTTP plano el service worker (instalación/offline) no se registra, porque
el navegador exige HTTPS salvo en `localhost`. La app funciona igual, sin offline.
