import { forgetPhoto } from './story-effects.js';

const $ = (id) => document.getElementById(id);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const table = $('ending-table');
const paper = $('ending-print');
const writing = $('ending-writing');
const note = $('ending-note');
const noteThought = $('ending-note-thought');
const noteAction = $('ending-note-action');
const revisit = $('ending-revisit');
const memoryThought = $('ending-memory-thought');
const cards = [...revisit.querySelectorAll('button')];
const controls = $('story-controls');
const music = $('story-bgm');

export function createEnding({ openScene, showOnly, showSubtitle, clearSubtitle, setTablePhotoVisible, cut, pulse, sound, finish, failed }) {
  let phase = 'idle';
  let stopAmbience = () => {};
  let lost = 0;


  function setAmbience(kind) {
    stopAmbience();
    stopAmbience = kind ? sound.ambience(kind) : () => {};
  }

  async function enter() {
    if (phase !== 'idle') return;
    phase = 'car';
    sound.enable();
    try {
      sound.cue('blocked');
      sound.duckMusic(730, .51);
      await pulse('#852525', 560, .8);
      await cut(async () => {
        await openScene('final-car', { canMove: () => false });
        showOnly($('story-scene-ui'));
        controls.hidden = true;
        setAmbience('rain');
        sound.musicTo(.52, 650);
      });
      await pause(2500);
      showSubtitle('我想起来了。那天，我是想再去公园走一趟。', true, 5300);
      await pause(5600);
      const headlight = pulse('#fff0cd', 540, .76);
      await pause(145);
      sound.cue('jump', .81);
      setAmbience(null);
      await headlight;
      clearSubtitle();
      await cut(async () => {
        setAmbience(null);
        await pause(1100);
        await openScene('final-home', {
          canMove: () => phase === 'walk',
          walkTime: 14,
          tablePhoto: true,
          onStoryProgress(progress) {
            if (phase !== 'walk') return;
            table.hidden = progress < .66;
          },
        });
        setAmbience('clock');
        controls.hidden = false;
      });
      phase = 'walk';
      showSubtitle('原来我已经到家了。', true, 4100);
    } catch (error) {
      setAmbience(null);
      sound.musicTo(1, 560);
      phase = 'idle';
      failed(error);
    }
  }

  function setTableAction(text) {
    table.firstChild.textContent = text + ' ';
  }

  function takePhoto() {
    if (phase === 'morning') {
      readInMorning();
      return;
    }
    if (phase !== 'walk' || table.hidden) return;
    phase = 'flip';
    sound.cue('paper');
    setTablePhotoVisible(false);
    table.hidden = true;
    clearSubtitle();
    showOnly(note);
    noteThought.textContent = '';
    noteAction.focus();
  }

  function setNoteAction(text) {
    noteAction.firstChild.textContent = text + ' ';
  }

  async function usePaper() {
    if (phase === 'put-back') {
      await putPaperBack();
      return;
    }
    if (phase === 'flip') {
      phase = 'write';
      sound.cue('paper', .84);
      paper.dataset.facing = 'back';
      noteThought.textContent = '明天要是看见这张，我还认得出他们吗？';
      setNoteAction('写下两行字');
      return;
    }
    if (phase !== 'write') return;
    phase = 'writing';
    noteAction.hidden = true;
    noteThought.textContent = '';
    writing.hidden = false;
    sound.cue('write');
    writing.classList.add('writing');
    await pause(2700);
    sound.cue('paper', .54);
    paper.dataset.facing = 'front';
    await pause(780);
    noteThought.textContent = '刚才在公园……我是不是忘了跟他们说一句话？';
    await pause(3700);
    setAmbience(null);
    sound.musicTo(.65, 1050);
    phase = 'revisit';
    showOnly(revisit);
    cards[0].focus({ preventScroll: true });
  }

  async function lose(card) {
    if (phase !== 'revisit' || card.classList.contains('memory-empty')) return;
    phase = 'fracture';
    cards.forEach((button) => { button.disabled = true; });
    memoryThought.textContent = '';
    const park = card.id === 'ending-park';
    try {
      await forgetPhoto(card.querySelector('img'), () => {
        card.classList.add('memory-empty');
        card.setAttribute('aria-label', park ? '公园照片已碎裂' : '老街照片已碎裂');
        if (park) sound.shutter(true);
      });
    } catch {
      card.classList.add('memory-empty');
      card.setAttribute('aria-label', park ? '公园照片已碎裂' : '老街照片已碎裂');
    }
    lost++;
    memoryThought.textContent = park ? '……' : '放学晚了嘛。';
    await pause(2900);
    if (lost < cards.length) {
      const remaining = cards.find((button) => !button.classList.contains('memory-empty'));
      memoryThought.textContent = '还有这张。';
      phase = 'revisit';
      remaining.disabled = false;
      remaining.focus({ preventScroll: true });
      return;
    }
    await returnToPaper();
  }

  async function returnToPaper() {
    phase = 'morning';
    await Promise.all([
      fadeMusic(),
      cut(async () => {
        await pause(1100);
        try {
          await openScene('final-morning', {
            canMove: () => false,
            startForward: .66,
            tablePhoto: true,
          });
        } catch {
          // Keep the already loaded room and paper available if the morning asset fails.
        }
        controls.hidden = true;
        paper.dataset.facing = 'front';
        writing.classList.remove('writing');
        noteThought.textContent = '';
        setTablePhotoVisible(true);
        note.dataset.morning = 'true';
        showOnly($('story-scene-ui'));
        setAmbience('clock');
      }, '第二天早上'),
    ]);
    setTableAction('翻看照片');
    table.hidden = false;
    table.focus({ preventScroll: true });
  }

  async function fadeMusic() {
    await sound.musicTo(0, 1550);
    music.pause();
  }

  async function readInMorning() {
    phase = 'remembering';
    setTablePhotoVisible(false);
    table.hidden = true;
    noteAction.hidden = true;
    showOnly(note);
    await pause(280);
    sound.cue('paper', .82);
    paper.dataset.facing = 'back';
    await pause(1150);
    noteThought.textContent = '这字……是我写的吧？';
    await pause(2400);
    phase = 'put-back';
    setNoteAction('把照片放回桌上');
    noteAction.hidden = false;
    noteAction.focus({ preventScroll: true });
  }

  async function putPaperBack() {
    phase = 'closing';
    noteAction.hidden = true;
    noteThought.textContent = '';
    paper.dataset.facing = 'front';
    await pause(760);
    sound.cue('put', .72);
    setTablePhotoVisible(true);
    showOnly($('story-scene-ui'));
    showSubtitle('就搁这儿。明早吃饭的时候，还能看见。', false, 4300);
    await pause(4850);
    await cut(async () => {
      clearSubtitle();
      await pause(1600);
      setAmbience(null);
      phase = 'ended';
      finish();
    });
  }
  table.onclick = takePhoto;
  noteAction.onclick = usePaper;
  cards.forEach((card) => { card.onclick = () => lose(card); });
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyE' || event.repeat) return;
    if (!table.hidden && (phase === 'walk' || phase === 'morning')) takePhoto();
    else if (phase === 'flip' || phase === 'write' || phase === 'put-back') usePaper();
  });
  return { enter };
}