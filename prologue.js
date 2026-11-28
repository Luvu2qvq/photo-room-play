import { sound } from './sound.js';

export function startPrologue(onFinish) {
  const screen = document.getElementById('story-prologue');
  const next = document.getElementById('prologue-next');
  const music = document.getElementById('story-bgm');
  const pages = [...screen.querySelectorAll('.prologue-page')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let index = 0;
  let visible = false;
  music.src = './story/bgm.mp3';
  sound.musicTo(0);
  screen.hidden = false;

  async function showPage() {
    visible = false;
    next.hidden = true;
    const page = pages[index];
    page.hidden = false;
    page.focus({ preventScroll: true });
    screen.scrollTop = 0;
    if (!reduced) {
      await page.animate(
        [{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: 620, easing: 'ease-out' },
      ).finished;
    }
    visible = true;
    next.hidden = false;
    if (!reduced) next.animate([{ opacity: 0 }, { opacity: 1 }], 230);
  }

  function advance() {
    if (!visible) return;
    sound.enable().then(() => sound.cue('page', .78));
    if (music.paused) music.play().then(() => sound.musicTo(1, 1300)).catch(() => {});
    pages[index].hidden = true;
    index++;
    if (index < pages.length) {
      showPage();
      return;
    }
    screen.hidden = true;
    window.removeEventListener('keydown', keydown);
    onFinish();
  }

  function keydown(event) {
    if (!visible || event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    if (['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(event.key)) return;
    if (event.target instanceof HTMLAnchorElement && event.key === 'Enter') return;
    event.preventDefault();
    advance();
  }

  next.onclick = advance;
  window.addEventListener('keydown', keydown);
  showPage();
}