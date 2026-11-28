import { sound } from './sound.js';

const mode = new URLSearchParams(location.search).get('mode');
const menu = document.querySelector('#mode-menu');
const canvas = document.querySelector('#menu-room');
const app = document.querySelector('#app');

if (mode === 'memory') {
  document.body.classList.add('memory-mode');
  app.hidden = false;
  await import('./app.js');
} else {
  const roomReady = import('./menu-room.js')
    .then(({ createMenuRoom }) => createMenuRoom(canvas))
    .catch(() => null);

  const loadRenderer = () => import('./app.js');

  function warmFirstScene() {
    document.body.classList.add('story-mode');
    loadRenderer().then(({ preloadStoryScene }) => preloadStoryScene('street')).catch(() => {});
  }

  async function beginStory() {
    menu.hidden = true;
    const [{ startPrologue }, { startStory }, room] = await Promise.all([
      import('./prologue.js'), import('./story.js'), roomReady,
    ]);
    room?.hide();
    startPrologue(() => {
      app.hidden = false;
      startStory(loadRenderer, (show) => {
        document.body.classList.toggle('room-album', Boolean(room && show));
        if (show) room?.showAlbum();
        else room?.hide();
      });
    });
  }

  if (mode === 'story') {
    warmFirstScene();
    await beginStory();
  } else {
    menu.hidden = false;
    const start = document.querySelector('#menu-start');
    let entering = false;
    roomReady.then((room) => room?.showHome());
    const warm = () => {
      if (entering || !document.querySelector('meta[name="photo-room-splat-base"]')) return;
      import('./scene-download.js').then(({ warmStreetDownload }) => {
        if (!entering) warmStreetDownload();
      }).catch(() => {});
    };
    if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 800 });
    else setTimeout(warm, 350);
    start.addEventListener('click', async (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      if (entering) return;
      entering = true;
      warmFirstScene();
      sound.enable().then(() => sound.cue('start'));
      start.setAttribute('aria-disabled', 'true');
      menu.classList.add('menu-leaving');
      const room = await roomReady;
      if (room) {
        await room.pushToTable();
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
          await new Promise((resolve) => setTimeout(resolve, 420));
        }
      }
      history.pushState(null, '', start.href);
      window.addEventListener('popstate', () => location.reload(), { once: true });
      await beginStory();
    });
  }
}