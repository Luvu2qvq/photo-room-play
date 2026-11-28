// The home screen and the renderer share the first-scene download.
const configuredBase = document.querySelector('meta[name="photo-room-splat-base"]')?.content.trim();
let earlyStreet;

export function hostedUrl(path, base) {
  const root = new URL(base.endsWith('/') ? base : base + '/', document.baseURI);
  return new URL(path.replace(/^\/+/, ''), root).href;
}

async function streetCache(name, metadata) {
  if (name !== 'street' || !configuredBase || !metadata.contentHash || !globalThis.caches) return {};
  try {
    const url = new URL(metadata.url, document.baseURI);
    url.searchParams.set('photo-room-content', metadata.contentHash);
    return { cache: await caches.open('photo-room-first-scene-v1'), key: url.href };
  } catch {
    return {};
  }
}

async function downloadScene(name, { signal, report, priority = 'auto' }) {
  report({ phase: 'connecting' });
  const info = await fetch('./story/' + name + '.json', { signal });
  if (!info.ok) throw new Error('场景信息暂时无法获取');
  const metadata = await info.json();
  if (configuredBase) metadata.url = hostedUrl(metadata.url, configuredBase);
  const expected = Number(metadata.byteLength) || 0;
  const { cache, key } = await streetCache(name, metadata);
  if (cache) {
    const saved = await cache.match(key).catch(() => undefined);
    if (saved) {
      const blob = await saved.blob();
      signal?.throwIfAborted();
      if (!expected || blob.size === expected) return { metadata, blob };
      cache.delete(key).catch(() => {});
    }
  }

  const response = await fetch(metadata.url, { signal, priority });
  if (!response.ok) throw new Error('场景下载失败');
  const contentLength = response.headers.get('content-encoding') ? 0 : Number(response.headers.get('content-length'));
  const total = expected || contentLength || 0;
  report({ phase: 'downloading', received: 0, total });
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  let progressTimer;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      progressTimer ??= setTimeout(() => {
        progressTimer = undefined;
        report({ phase: 'downloading', received, total });
      }, 100);
    }
  } finally {
    clearTimeout(progressTimer);
    reader.releaseLock();
  }
  signal?.throwIfAborted();
  if (expected && expected !== received) throw new Error('场景下载不完整');
  const blob = new Blob(chunks);
  if (cache) {
    cache.put(key, new Response(blob))
      .then(async () => {
        for (const entry of await cache.keys()) {
          if (entry.url !== key) await cache.delete(entry);
        }
      })
      .catch(() => {});
  }
  return { metadata, blob };
}

export function warmStreetDownload() {
  if (earlyStreet || !configuredBase || navigator.connection?.saveData) return;
  const controller = new AbortController();
  const staged = { controller };
  staged.result = downloadScene('street', {
    signal: controller.signal,
    priority: 'low',
    report(progress) {
      staged.progress = progress;
      staged.listener?.(progress);
    },
  });
  staged.result.catch(() => {});
  earlyStreet = staged;
}

export async function takeStoryDownload(name, options) {
  if (name !== 'street' || !earlyStreet) return downloadScene(name, options);
  const staged = earlyStreet;
  earlyStreet = undefined;
  staged.listener = options.report;
  options.report(staged.progress);
  const abort = () => staged.controller.abort();
  if (options.signal?.aborted) abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  try {
    return await staged.result;
  } finally {
    options.signal?.removeEventListener('abort', abort);
    staged.listener = undefined;
  }
}
