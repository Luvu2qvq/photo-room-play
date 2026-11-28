import { startCredits } from './credits.js';
import { sound } from './sound.js';
import { createEnding } from './story-ending.js';
import { parkStops } from './park-story.js';
import { cutMemory, transitionPhoto } from './story-effects.js';

const $ = (id) => document.getElementById(id);
const album = $('story-album');
const loading = $('story-loading');
const loadBar = $('story-load-bar');
const loadState = $('story-load-state');
const loadAmount = $('story-load-amount');
const loadActions = $('story-load-actions');
const loadRetry = $('story-load-retry');
const loadBack = $('story-load-back');
const found = $('story-found');
const sceneUI = $('story-scene-ui');
const thought = $('story-thought');
const pickup = $('story-pickup');
const dialogue = $('story-dialogue');
const subtitle = document.getElementById('story-subtitle');
const controls = $('story-controls');
const credits = document.getElementById('story-credits');
const end = $('story-end');
const flash = $('story-flash');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const sceneOrder = ['street', 'home', ...parkStops.map(({ scene }) => scene), 'final-car', 'final-home', 'final-morning'];
const streetThoughts = [
  { after: 0, text: '这条街……我以前是不是每天都走？' },
  { after: .22, text: '那家五金店还在。我记得放学经过这儿，卷帘门总是拉下来了。' },
  { after: .47, text: '再往前走几步……是不是就到家了？' },
];
const lines = [
  { text: '家里菜都凉了，怎么这么晚才回家？', at: [.30, .37, 3.8], duration: 3900, noise: 0 },
  { text: '放学晚了嘛。', duration: 2350 },
  { text: '我还没认出她是谁，这句话怎么就说出口了？', duration: 3750, thought: true },
  { text: '行了行了，快来吃饭吧。', at: [.72, .31, 3.5], duration: 3150, noise: 1 },
  { text: '周末带你去公园。', at: [.54, .47, 4.2], duration: 4050, noise: 2 },
];



function pause(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

export function startStory(loadRenderer, showRoomAlbum = () => {}) {
  function showOnly(section) {
    for (const screen of [album, loading, sceneUI, found, end, credits, $('ending-note'), $('ending-revisit')]) {
      screen.hidden = screen !== section;
    }
    showRoomAlbum(section === album);
  }

  $('story-ui').hidden = false;
  let phase = 'album';
  let completed = false;
  let parkCompleted = false;
  let albumShake = [];
  let opening;
  let discovered = false;
  let flashAnimation;
  let textAnimation;
  let subtitleTimer;
  let subtitleAnimation;
  let nextStreetThought = 0;
  let stopTone = () => {};
  let tone = '';

  function sceneTone(kind = '') {
    if (kind === tone) return;
    stopTone();
    tone = kind;
    stopTone = kind ? sound.ambience(kind, kind === 'clock' ? .44 : .82) : () => {};
  }
  async function openSceneAndQueueNext(name, image, callbacks) {
    opening = await loadRenderer();
    await opening.openStoryScene(name, image, callbacks);
    const next = sceneOrder[sceneOrder.indexOf(name) + 1];
    if (next) opening.preloadStoryScene(next);
  }

  const ending = createEnding({
    async openScene(name, callbacks) {
      const image = new Image();
      image.src = './story/' + name + '.jpg';
      await image.decode();
      await openSceneAndQueueNext(name, image, callbacks);
      dialogue.hidden = true;
      pickup.hidden = true;
    },
    showOnly,
    showSubtitle,
    clearSubtitle,
    setTablePhotoVisible(visible) {
      opening?.setTablePhotoVisible(visible);
    },
    cut: cutMemory,
    pulse,
    sound,
    finish() {
      phase = 'credits';
      opening?.resetStoryScene();
      document.getElementById('app').hidden = true;
      document.getElementById('story-leave').hidden = true;
      showOnly(credits);
      document.getElementById('credits-title').focus({ preventScroll: true });
      startCredits(credits);
    },
    failed(error) {
      opening?.resetStoryScene();
      phase = 'album';
      showOnly(album);
      thought.textContent = '最后的回忆暂时无法打开。' + (error?.message || '请再试一次。');
    },
  });

  function paintLoad({ phase = 'connecting', received = 0, total = 0 } = {}) {
    const downloading = phase === 'downloading';
    const preparing = phase === 'preparing' || phase === 'ready';
    const percent = downloading && total > 0 ? Math.min(99, Math.floor(received / total * 100)) : 0;
    const state = downloading ? '正在下载场景…' : preparing ? '正在生成画面…' : '正在连接场景资源…';
    if (loadState.textContent !== state) loadState.textContent = state;
    loadAmount.textContent = downloading ? (total ? percent + '%' : (received / 1e6).toFixed(1) + ' MB') : '';
    if (downloading && total) loadBar.value = percent;
    else loadBar.removeAttribute('value');
  }

  function showLoading() {
    loadBar.hidden = false;
    loadActions.hidden = true;
    paintLoad();
    showOnly(loading);
  }

  async function open(name, image, retry = false) {
    if (phase !== (name === 'street' ? 'album' : 'found')) return;
    phase = 'loading';
    sound.enable();
    try {
      const prepare = async () => {
        showLoading();
        await openSceneAndQueueNext(name, image, {
          onLoadProgress: paintLoad,
          canMove: () => ['street', 'home', 'dialogue'].includes(phase),
          onNearPhoto: nearPhoto,
          onStreetProgress: streetProgress,
        });
        dialogue.hidden = true;
        controls.hidden = true;
        pickup.hidden = true;
        showOnly(sceneUI);
      };
      if (retry) await prepare();
      else await transitionPhoto(image, prepare);
      phase = name;
      sceneTone(name === 'street' ? 'street' : 'clock');
      controls.hidden = false;
      if (name === 'street') streetProgress(0);
      else playDialogue();
    } catch {
      const returnPhase = name === 'street' ? 'album' : 'found';
      loadBar.hidden = true;
      loadAmount.textContent = '';
      loadState.textContent = '场景暂时无法打开，请检查网络后重试。';
      loadActions.hidden = false;
      showOnly(loading);
      loadRetry.onclick = () => {
        phase = returnPhase;
        open(name, image, true);
      };
      loadBack.onclick = () => {
        phase = returnPhase;
        showOnly(phase === 'album' ? album : found);
        $('story-' + name).focus({ preventScroll: true });
      };
      loadRetry.focus({ preventScroll: true });
    }
  }

  function pulse(color, duration, opacity, focus = false) {
    flashAnimation?.cancel();
    flash.style.backgroundColor = color;
    flash.classList.toggle('glimpse', focus);
    const peak = reduced.matches ? Math.min(.28, opacity) : opacity;
    flashAnimation = flash.animate([
      { opacity: 0 }, { opacity: peak, offset: .22 }, { opacity: peak * .83, offset: .40 }, { opacity: 0 },
    ], duration);
    return flashAnimation.finished.catch(() => {});
  }

  function clearSubtitle() {
    clearTimeout(subtitleTimer);
    subtitleAnimation?.cancel();
    subtitle.hidden = true;
  }

  function showSubtitle(text, isThought, duration) {
    clearSubtitle();
    subtitle.dataset.thought = String(isThought);
    subtitle.hidden = false;
    subtitle.textContent = text;
    if (!reduced.matches) {
      subtitleAnimation = subtitle.animate([
        { opacity: 0 }, { opacity: 1, offset: .075 },
        { opacity: 1, offset: .91 }, { opacity: 0 },
      ], duration);
    }
    subtitleTimer = setTimeout(clearSubtitle, duration);
  }

  function streetProgress(progress) {
    const line = streetThoughts[nextStreetThought];
    if (phase !== 'street' || !line || progress < line.after) return;
    nextStreetThought++;
    showSubtitle(line.text, true, 4650);
  }

  async function nearPhoto(near) {
    if (phase !== 'street') return;
    if (!near || discovered) {
      pickup.hidden = !near;
      return;
    }
    phase = 'glimpse';
    clearSubtitle();
    sound.cue('glimpse');
    sound.duckMusic(550, .73);
    const afterFlash = pulse('#eee8dd', 490, .68, true);
    await pause(140);
    opening.revealStoryPickup();
    await afterFlash;
    discovered = true;
    phase = 'street';
    pickup.hidden = false;
  }

  function collect() {
    if (phase !== 'street' || pickup.hidden) return;
    phase = 'found';
    sound.cue('paper');
    opening.removeStoryPickup();
    $('story-found-status').textContent = '';
    showOnly(found);
    $('story-home').focus();
  }

  function showLine(line) {
    if (!line.at) {
      dialogue.hidden = true;
      showSubtitle(line.text, Boolean(line.thought), line.duration);
      return;
    }
    clearSubtitle();
    opening.placeStoryLine(dialogue, line.at);
    dialogue.textContent = line.text;
    dialogue.hidden = false;
    if (line.noise !== undefined) {
      sound.voice(line.noise, (line.at[0] - .5) * 1.6);
      sound.duckMusic(1200, .60);
    }
    textAnimation?.cancel();
    textAnimation = dialogue.animate([
      { opacity: 0, filter: 'blur(3px)' },
      { opacity: 1, filter: 'blur(0)', offset: .15 },
      { opacity: 1, filter: 'blur(0)', offset: .82 },
      { opacity: 0, filter: 'blur(3px)' },
    ], { duration: line.duration, fill: 'forwards' });
  }

  function finishChapter(chapter, title, message) {
    dialogue.hidden = true;
    clearSubtitle();
    phase = 'end';
    sceneTone();
    sound.cue('done', .62);
    $('story-end-chapter').textContent = chapter;
    $('story-end-title').textContent = title;
    $('story-end-message').textContent = message;
    showOnly(end);
    $('story-return').focus();
  }

  async function playDialogue() {
    await pause(1200);
    if (phase !== 'home') return;
    phase = 'dialogue';
    controls.hidden = true;
    for (const line of lines) {
      showLine(line);
      await pause(line.duration);
    }
    completed = true;
    finishChapter('第一章', '回家', '第一章结束');
  }

  async function loadParkStop(index, image) {
    const stop = parkStops[index];
    let nextLine = 0;
    await openSceneAndQueueNext(stop.scene, image, {
      canMove: () => phase === 'park',
      onLoadProgress: index === 0 ? paintLoad : undefined,
      walkTime: stop.walkTime,
      onStoryProgress(progress, centered) {
        if (phase !== 'park') return;
        const line = stop.lines[nextLine];
        if (line && progress >= line.after) {
          nextLine++;
          showLine(line);
        }
        if (progress >= .82 && (index < parkStops.length - 1 || centered)) {
          if (index < parkStops.length - 1) openParkStop(index + 1);
          else takeParkPhoto();
        }
      },
    });
    dialogue.hidden = true;
    clearSubtitle();
    controls.hidden = true;
    pickup.hidden = true;
    showOnly(sceneUI);
  }

  async function openParkStop(index) {
    phase = 'park-cut';
    try {
      if (index === 0) {
        const image = $('story-park').querySelector('img');
        await transitionPhoto(image, async () => {
          showLoading();
          await loadParkStop(index, image);
        });
      } else {
        dialogue.hidden = true;
        clearSubtitle();
        sound.cue('jump');
        sound.duckMusic(850, .47);
        await cutMemory(async () => {
          const image = new Image();
          image.src = './story/' + parkStops[index].scene + '.jpg';
          await image.decode();
          await loadParkStop(index, image);
        }, '', 'jump');
      }
      controls.hidden = false;
      phase = 'park';
      sceneTone('park');
    } catch (error) {
      dialogue.hidden = true;
      clearSubtitle();
      opening?.resetStoryScene();
      phase = 'album';
      showOnly(album);
      thought.textContent = '公园的回忆暂时无法打开。' + (error?.message || '请再试一次。');
    }
  }

  async function takeParkPhoto() {
    phase = 'shutter';
    controls.hidden = true;
    showLine({ text: '好，就站这儿。', at: [.40, .44, 4.6], noise: 0, duration: 2800 });
    await pause(2850);
    dialogue.hidden = true;
    sound.shutter();
    sound.duckMusic(1100, .53);
    await pulse('#fff6de', 360, reduced.matches ? .24 : .94);
    parkCompleted = true;
    finishChapter('第二章', '走到你们身边', '这回，我也在里面。');
  }
  function redirectToFinalChapter() {
    if (phase !== 'album' || !parkCompleted) return false;
    thought.textContent = '请选择第三张黑色照片，进入终章。';
    if (!reduced.matches) {
      for (const animation of albumShake) animation.cancel();
      albumShake = [album, $('menu-room')].filter((layer) => !layer.hidden).map((layer) =>
        layer.animate([
          { transform: 'translateX(0)' },
          { transform: 'translateX(-5px)' },
          { transform: 'translateX(4px)' },
          { transform: 'translateX(0)' },
        ], { duration: 210, easing: 'ease-out' }),
      );
      navigator.vibrate?.(45);
    }
    return true;
  }

  for (const name of ['street', 'home']) {
    const card = $('story-' + name);
    card.onclick = () => {
      if (name === 'street' && redirectToFinalChapter()) return;
      open(name, card.querySelector('img'));
    };
  }
  $('story-park').onclick = () => {
    if (phase !== 'album' || redirectToFinalChapter()) return;
    if (!completed) {
      sound.cue('paper', .55);
      thought.textContent = '他们……是……';
      return;
    }
    sound.enable();
    openParkStop(0);
  };
  $('story-black').onclick = () => {
    thought.textContent = '';
    if (phase !== 'album') return;
    if (parkCompleted) {
      phase = 'finale';
      ending.enter();
      return;
    }
    sound.cue('blocked');
    sound.duckMusic(520, .50);
    pulse('#852525', 550, .78);
    if (!reduced.matches) {
      album.animate([
        { transform: 'translate(0)' }, { transform: 'translate(-7px, 3px)' },
        { transform: 'translate(6px, -2px)' }, { transform: 'translate(-3px, 1px)' },
        { transform: 'translate(0)' },
      ], 250);
      navigator.vibrate?.(75);
    }
  };
  pickup.onclick = collect;
  window.addEventListener('keydown', (event) => {
    if (phase === 'credits' && (event.code === 'Enter' || event.code === 'Escape')
        && !event.repeat && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey
        && !event.target.closest?.('a, button')) {
      event.preventDefault();
      location.href = './';
      return;
    }
    if (event.code === 'KeyE' && !event.repeat && !pickup.hidden) collect();
  });
  $('story-return').onclick = () => {
    sound.cue('page', .54);
    opening.resetStoryScene();
    discovered = false;
    nextStreetThought = 0;
    clearSubtitle();
    phase = 'album';
    $('album-chapter').textContent = parkCompleted ? '终章' : '第二章';
    $('album-title').textContent = parkCompleted ? '把照片留在桌上' : '走到你们身边';
    $('story-park').setAttribute('aria-label', parkCompleted ? '查看公园小路照片' : '走进公园小路');
    if (parkCompleted) $('story-street').setAttribute('aria-label', '查看老街照片');
    thought.textContent = parkCompleted ? '这回，我也在里面。' : '「周末带你去公园。」';
    showOnly(album);
    $(parkCompleted ? 'story-black' : 'story-park').focus();
  };
  showOnly(album);
}