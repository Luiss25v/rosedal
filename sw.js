// Guarda la app y el modelo para que funcione dentro del invernadero, donde casi nunca hay señal.
// Al compilar se agrega al final la huella de la versión: así el navegador nota que hay una app nueva.
const CACHE = 'rosedal-1'
// Algunos servidores responden «Vary: Origin». Sin esto, el navegador no reconoce la copia y la app abre en blanco.
const IGUAL = { ignoreVary: true }
const completa = (ruta) => new URL(ruta, self.registration.scope).href
const leerLista = async () => (await fetch('archivos.json', { cache: 'no-cache' })).json()

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const { app, motor, modelo } = await leerLista()
    const cache = await caches.open(CACHE)
    const guardados = (await cache.keys()).map((k) => k.url)
    // Quien ya tenía la IA guardada recibe la nueva junto con la app: si no, se quedaría sin IA dentro del invernadero.
    const de16 = (u) => u.includes('/rosas-16-')
    const nuevos = modelo.filter((f) => guardados.some((u) => u.endsWith('.onnx') && de16(u) === de16(f)))
    for (const f of nuevos.length ? [...motor, ...nuevos] : []) if (!guardados.includes(completa(f))) await cache.add(f)
    // La página entra al final y todo junto: si la señal se corta antes, la versión anterior sigue completa.
    await cache.addAll(['./', 'app.webmanifest', 'icono.svg', 'archivos.json', ...app].map((f) => new Request(f, { cache: 'no-cache' })))
  })())
})
// La versión nueva toma el control cuando ya no queda ninguna ventana con la anterior: ninguna pierde sus piezas a medio uso.
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const c of await caches.keys()) if (c.startsWith('rosedal-') && c !== CACHE) await caches.delete(c)
    const cache = await caches.open(CACHE)
    const { app, motor, modelo } = await (await cache.match('archivos.json', IGUAL)).json()
    const vigentes = new Set([...app, ...motor, ...modelo].map(completa))
    for (const k of await cache.keys()) if (/\/(assets|modelo)\//.test(k.url) && !vigentes.has(k.url)) await cache.delete(k)
    await self.clients.claim()
  })())
})

/**
 * Aísla la página para que el navegador deje usar varios núcleos: sin tarjeta gráfica, la IA depende de ellos.
 * GitHub Pages no permite configurar estos encabezados, así que se agregan aquí.
 */
function aislar(pedido, r) {
  if (!['document', 'worker'].includes(pedido.destination) || r.type === 'opaqueredirect' || !r.status) return r
  const headers = new Headers(r.headers)
  headers.set('Cross-Origin-Opener-Policy', 'same-origin')
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers })
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || e.request.headers.has('range')) return
  // Los archivos con huella en el nombre nunca cambian: primero la copia. Lo demás: primero la red.
  const fijo = url.pathname.includes('/assets/') || url.pathname.endsWith('.onnx')
  const responder = async () => {
    const cache = await caches.open(CACHE)
    const copia = await cache.match(e.request, IGUAL)
    if (fijo && copia) return copia
    try {
      const r = await fetch(e.request)
      // La copia se guarda aparte: la descarga se ve avanzar y un fallo al guardar no impide usar la app.
      // La página no se guarda aquí sino al instalar, junto con todas sus piezas.
      if (r.status === 200 && e.request.mode !== 'navigate') e.waitUntil(cache.put(e.request, r.clone()).catch(() => {}))
      return r
    } catch (error) {
      if (copia) return copia
      if (e.request.mode === 'navigate') {
        const inicio = await cache.match(new URL('./', self.registration.scope), IGUAL)
        if (inicio) return inicio
      }
      throw error
    }
  }
  e.respondWith(responder().then((r) => aislar(e.request, r)))
})
// 39bc3150e0af
