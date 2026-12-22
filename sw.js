// Guarda la app y el modelo para que funcione dentro del invernadero, donde casi nunca hay señal.
// Al compilar se agrega al final la huella de la versión: así el navegador nota que hay una app nueva.
const CACHE = 'rosedal-1'
// Algunos servidores responden «Vary: Origin». Sin esto, el navegador no reconoce la copia y la app abre en blanco.
const IGUAL = { ignoreVary: true }
const completa = (ruta) => new URL(ruta, self.registration.scope).href
const leerLista = async () => (await fetch('archivos.json', { cache: 'no-cache' })).json()

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const { app, motor } = await leerLista()
    const cache = await caches.open(CACHE)
    await cache.addAll(['./', 'app.webmanifest', 'icono.svg', 'archivos.json', ...app])
    // Quien ya guardó la IA necesita también el motor de la versión nueva.
    const guardados = (await cache.keys()).map((k) => k.url)
    if (guardados.some((u) => u.endsWith('.wasm'))) {
      for (const m of motor) if (!guardados.includes(completa(m))) await cache.add(m)
    }
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const c of await caches.keys()) if (c.startsWith('rosedal-') && c !== CACHE) await caches.delete(c)
    // Quita las piezas de versiones anteriores. El modelo se queda: se reemplaza solo cuando baja uno nuevo.
    const cache = await caches.open(CACHE)
    const { app, motor } = await (await cache.match('archivos.json', IGUAL)).json()
    const vigentes = new Set([...app, ...motor].map(completa))
    for (const k of await cache.keys()) if (k.url.includes('/assets/') && !vigentes.has(k.url)) await cache.delete(k)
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

/** Guarda una respuesta recién bajada. La ficha y su modelo se cambian juntos: si la señal se corta a medias, sigue sirviendo el par anterior. */
async function guardar(cache, pedido, r) {
  const { pathname } = new URL(pedido.url)
  if (pathname.endsWith('/modelo/ficha.json')) {
    const { archivo, archivo16 } = await r.clone().json()
    const hay = await Promise.all([archivo, archivo16].map((a) => cache.match(new URL(a, pedido.url), IGUAL)))
    if (!hay.some(Boolean)) return
  }
  await cache.put(pedido, r)
  if (pathname.endsWith('.onnx')) {
    await cache.add(new Request(new URL('ficha.json', pedido.url), { cache: 'no-cache' }))
    // Una versión nueva de la IA reemplaza a la anterior: cada una pesa cerca de 30 MB.
    for (const k of await cache.keys()) if (k.url.endsWith('.onnx') && k.url !== pedido.url) await cache.delete(k)
  }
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
      if (r.status === 200) e.waitUntil(guardar(cache, e.request, r.clone()).catch(() => {}))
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
// 15f0496ecd60
