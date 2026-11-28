import { sound } from './sound.js';

const music = document.getElementById('story-bgm');

export function startCredits(section) {
  const scroll = section.querySelector('#credits-scroll');
  const toggle = section.querySelector('#credits-toggle');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame;
  let playing = false;
  let finished = false;
  let soundtrack = 0;

  function pause(ending = false) {
    if (!playing) return;
    playing = false;
    finished = ending;
    cancelAnimationFrame(frame);
    toggle.textContent = ending ? '重播片尾' : '继续播放';
    const version = ++soundtrack;
    sound.musicTo(0, ending ? 2100 : 360).then(() => {
      if (version === soundtrack) music.pause();
    });
  }

  function play(restart = false, initialHold = 0) {
    if (restart) {
      scroll.scrollTop = 0;
      music.currentTime = 0;
    }
    playing = true;
    finished = false;
    toggle.textContent = '暂停片尾';
    ++soundtrack;
    music.play().catch(() => {});
    sound.musicTo(.83, 1700);

    let position = scroll.scrollTop;
    let previous = performance.now() + initialHold;
    function update(now) {
      if (now >= previous) {
        const limit = scroll.scrollHeight - scroll.clientHeight;
        const speed = Math.max(24, scroll.clientHeight / 22);
        position = Math.min(limit, position + speed * Math.min(now - previous, 60) / 1000);
        scroll.scrollTop = position;
        previous = now;
        if (position >= limit - .5) {
          scroll.scrollTop = limit;
          pause(true);
          return;
        }
      }
      frame = requestAnimationFrame(update);
    }
    frame = requestAnimationFrame(update);
  }

  function takeOverScroll() {
    if (!playing) return;
    playing = false;
    cancelAnimationFrame(frame);
    toggle.textContent = '继续自动滚动';
  }

  function togglePlayback() {
    if (playing) pause();
    else play(finished || scroll.scrollTop >= scroll.scrollHeight - scroll.clientHeight - 1);
  }

  toggle.addEventListener('click', togglePlayback);
  for (const event of ['wheel', 'touchstart', 'pointerdown']) {
    scroll.addEventListener(event, takeOverScroll, { passive: true });
  }
  scroll.addEventListener('focusin', (event) => {
    if (event.target instanceof HTMLAnchorElement) takeOverScroll();
  });
  section.addEventListener('keydown', (event) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) {
      event.stopPropagation();
      takeOverScroll();
    }
    if (event.code !== 'Space' || event.repeat || event.target.closest?.('a, button')) return;
    event.preventDefault();
    togglePlayback();
  });

  if (reducedMotion) toggle.textContent = '播放片尾';
  else play(true, 1150);
}