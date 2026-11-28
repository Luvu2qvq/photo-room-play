import * as THREE from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { dustMaterial, featherScene, photoMaterial, portalMaterial } from './effects.js';
import { sound } from './sound.js';
import { cutMemory } from './story-effects.js';
import { applyEnvironment, environmentMaterial } from './environment.js';

const $ = (id) => document.getElementById(id);
const storyMode = document.body.classList.contains('story-mode');
const canvas = $('view');
const input = $('file');
const panel = $('status');
const upload = $('upload');
const splatBase = document.querySelector('meta[name="photo-room-splat-base"]')?.content.trim();
const generationBase = document.querySelector('meta[name="photo-room-api-base"]')?.content.trim()
  || (splatBase ? '' : './');

function hostedUrl(path, base) {
  const root = new URL(base.endsWith('/') ? base : base + '/', document.baseURI);
  return new URL(path.replace(/^\/+/, ''), root).href;
}
const enter = $('enter');
const back = $('back');
const clock = new THREE.Clock();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const keys = new Set();
const clamp = THREE.MathUtils.clamp;
const start = new THREE.Vector3(0, 1.65, 1.15);
const frameZ = -5.78;
const frameY = 1.74;
const view = new THREE.PerspectiveCamera(52, 1, .04, 1200);
view.rotation.order = 'YXZ';
view.position.copy(start);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (error) {
  panel.textContent = '无法启动 3D 渲染。请在开启硬件加速的 Edge 或 Chrome 中打开。';
  $('upload').disabled = true;
  throw error;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
renderer.outputColorSpace = THREE.SRGBColorSpace;

const room = new THREE.Scene();
room.background = new THREE.Color(0x151510);
room.fog = new THREE.Fog(0x151510, 11, 26);
const world = new THREE.Scene();
// Spark widens the pixel filter and compensates splat opacity for the enlarged footprint.
world.add(new SparkRenderer({ renderer, blurAmount: .42 }));

const roomTexture = new THREE.WebGLRenderTarget(1, 1);
const screen = new THREE.Scene();
const composite = portalMaterial(roomTexture.texture);
const screenQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), composite);
screenQuad.frustumCulled = false;
screen.add(screenQuad);
const screenCamera = new THREE.Camera();
const background = new THREE.Scene();
const environment = environmentMaterial();
const environmentQuad = new THREE.Mesh(screenQuad.geometry, environment);
environmentQuad.frustumCulled = false;
background.add(environmentQuad);
const backgroundButtons = [...$('background').querySelectorAll('[data-mode]')];
const environmentDescription = $('environment-description');
let environmentReady = false;
let backgroundMode = 'adaptive';
try { if (localStorage.getItem('photo-room-background') === 'black') backgroundMode = 'black'; } catch {}

function setBackground(mode) {
  backgroundMode = mode;
  environment.uniforms.adaptive.value = mode === 'adaptive' && environmentReady;
  environmentDescription.hidden = mode !== 'adaptive' || !environmentReady;
  for (const button of backgroundButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  }
  try { localStorage.setItem('photo-room-background', mode); } catch {}
}

setBackground(backgroundMode);
for (const button of backgroundButtons) button.onclick = () => setBackground(button.dataset.mode);

function composeEnvironment(composition) {
  const weather = composition.weather === 'inside' ? '' : composition.weather === 'cloudy' ? '飘云' : '天空';
  const relief = { mountains: '远山', trees: '林线', city: '城市轮廓' }[composition.relief];
  const ground = { lake: '湖面', river: '河道', sea: '海面', snow: '雪地', road: '公路', sand: '沙地', earth: '地表', indoor: '室内' }[composition.ground];
  const warm = applyEnvironment(environment, composition, photoImage, active);
  environmentDescription.textContent = [weather, relief, ground, warm ? '暖光' : ''].filter(Boolean).join(' · ');
  environmentReady = true;
  setBackground(backgroundMode);
}

const sourceCamera = new THREE.PerspectiveCamera();
const frameProjection = new THREE.Vector3();

function box(width, height, depth, x, y, z, material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  room.add(mesh);
  return mesh;
}

function surface(kind) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 512;
  const ctx = tile.getContext('2d');
  let seed = 73;
  function next() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  ctx.fillStyle = kind === 'wood' ? '#6a5142' : '#a39e8e';
  ctx.fillRect(0, 0, 512, 512);
  if (kind === 'wood') {
    for (let plank = 0; plank < 8; plank++) {
      ctx.fillStyle = `rgba(${next() > .5 ? '44,25,13' : '208,161,110'},${next() * .3})`;
      ctx.fillRect(plank * 64, 0, 64, 512);
      ctx.fillStyle = '#3d2d25';
      ctx.fillRect(plank * 64, 0, 1, 512);
      ctx.fillRect(plank * 64, (plank * 197) % 512, 64, 1);
    }
  }
  for (let i = 0; i < 16000; i++) {
    ctx.fillStyle = next() > .5 ? '#fff1ce09' : '#251a1415';
    ctx.fillRect(next() * 512, next() * 512, 1, kind === 'wood' ? 2 + next() * 18 : 2);
  }
  const texture = new THREE.CanvasTexture(tile);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(kind === 'wood' ? 2 : 3, kind === 'wood' ? 3 : 2);
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}

function frameHalo() {
  const paint = document.createElement('canvas');
  paint.width = paint.height = 192;
  const ctx = paint.getContext('2d');
  ctx.filter = 'blur(14px)';
  ctx.fillStyle = '#efb878';
  ctx.fillRect(27, 30, 138, 132);
  const texture = new THREE.CanvasTexture(paint);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const wallMap = surface('plaster');
const plaster = new THREE.MeshStandardMaterial({ map: wallMap, color: 0x747267, roughness: .96 });
const displayWall = new THREE.MeshStandardMaterial({ map: wallMap, color: 0x85806e, roughness: .9 });
const floor = new THREE.MeshStandardMaterial({ map: surface('wood'), color: 0xaa9885, roughness: .76 });
const dark = new THREE.MeshStandardMaterial({ color: 0x292721, roughness: .75 });
const brass = new THREE.MeshStandardMaterial({
  color: 0xa48052, metalness: .53, roughness: .36, emissive: 0xeabb82, emissiveIntensity: .09,
});
const accent = new THREE.MeshBasicMaterial({ color: 0xa07d53 });
box(10.2, .16, 12.2, 0, -.085, 0, floor);
box(10.2, .16, 12.2, 0, 3.8, 0, dark);
box(10.2, 3.8, .18, 0, 1.9, -6, plaster);
box(10.2, 3.8, .18, 0, 1.9, 6, plaster);
box(.18, 3.8, 12, -5.05, 1.9, 0, plaster);
box(.18, 3.8, 12, 5.05, 1.9, 0, plaster);
box(5.95, 3.48, .095, 0, 1.8, -5.84, displayWall);
for (const side of [-1, 1]) {
  box(.06, .13, 11.8, side * 4.94, .07, 0, dark);
  box(.025, 3.48, .025, side * 2.985, 1.8, -5.79, dark);
  box(.018, .64, .019, side * 2.985, 2.91, -5.77, accent);
  const fill = new THREE.PointLight(0xffddaf, 9, 11, 2);
  fill.position.set(side * 3.7, 2.85, -3.95);
  room.add(fill);
}
box(9.8, .1, .06, 0, .05, -5.88, dark);
box(2.25, .14, .62, -2.8, .52, -.8, dark);
box(.12, .48, .45, -3.65, .24, -.8, dark);
box(.12, .48, .45, -1.95, .24, -.8, dark);
room.add(new THREE.HemisphereLight(0xfff4df, 0x827767, .76));
box(5.7, .055, .15, 0, 3.67, -4.54, dark);
const spotlight = new THREE.SpotLight(0xffe6cc, 54, 10, .81, .78, 2);
spotlight.position.set(0, 3.59, -3.48);
spotlight.target.position.set(0, frameY + .15, frameZ);
room.add(spotlight, spotlight.target);

const halo = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({
  map: frameHalo(), transparent: true, depthWrite: false, opacity: .14,
  blending: THREE.AdditiveBlending,
}));
halo.position.set(0, frameY, -5.786);
room.add(halo);

const frame = new THREE.Group();
frame.position.set(0, frameY, frameZ);
room.add(frame);
const dissolve = { value: 0 };
const photo = new THREE.Mesh(new THREE.PlaneGeometry(), photoMaterial(dissolve));
photo.position.z = .05;
frame.add(photo);
const edges = Array.from({ length: 4 }, () => {
  const edge = new THREE.Mesh(new THREE.BoxGeometry(), brass);
  frame.add(edge);
  return edge;
});
const ray = new THREE.Raycaster();
const frameTargets = [photo, ...edges];
const pointer = new THREE.Vector2();
const centerAim = new THREE.Vector2();
let pointerOnCanvas = false;
let frameHighlight = 0;
let photoWidth = 3.3;
let photoHeight = 2.1;
let photoImage;
let active;
let state = 'room';
let operation = 0;
let roomPose;
let animation;
let burst;
let dragDepth = 0;
let draggingView = false;
let lookMoved = false;
let ready = false;
let returningToRoom = false;
let openingTransition;
let walkDistance = 0;
let leftStep = false;
let storyScene;
let storyPickup;
let storyLineElement;
const storyLinePosition = new THREE.Vector3();
const storyLineProjection = new THREE.Vector3();

function setFrame(aspect) {
  photoWidth = Math.min(3.7, 2.45 * aspect);
  photoHeight = photoWidth / aspect;
  photo.scale.set(photoWidth, photoHeight, 1);
  halo.scale.set(photoWidth + .96, photoHeight + .86, 1);
  const rail = .065;
  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? -1 : 1;
    const horizontal = i < 2;
    const edge = edges[i];
    edge.scale.set(horizontal ? photoWidth + 2 * rail : rail, horizontal ? rail : photoHeight, .105);
    edge.position.set(horizontal ? 0 : side * (photoWidth + rail) / 2,
      horizontal ? side * (photoHeight + rail) / 2 : 0, .026);
  }
}
setFrame(1.55);

async function setPhoto(url, token) {
  const image = new Image();
  image.src = url;
  await image.decode();
  if (operation !== token) return;
  photoImage = image;
  const texture = new THREE.Texture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  photo.material.map?.dispose();
  photo.material.map = texture;
  photo.material.color.setHex(0xffffff);
  photo.material.needsUpdate = true;
  setFrame(image.width / image.height);
}

async function jsonResponse(request) {
  const response = await request;
  const json = await response.json();
  if (!response.ok) throw new Error(json.error || '请求失败');
  return json;
}

async function prepareSplat(metadata, fileBytes) {
  const mesh = new SplatMesh({
    ...(fileBytes ? { fileBytes, fileName: metadata.url } : { url: metadata.url }),
    raycastable: false,
    extSplats: true,
    objectModifiers: [featherScene(metadata)],
  });
  try {
    await mesh.initialized;
    if (!mesh.numSplats) throw new Error('场景没有可渲染的高斯点');
    return { metadata, mesh };
  } catch (error) {
    mesh.dispose();
    throw error;
  }
}

function activateSplat({ metadata, mesh }, token) {
  if (operation !== token) {
    mesh.dispose();
    return false;
  }
  if (active) {
    world.remove(active.mesh);
    active.mesh.dispose();
  }
  mesh.rotation.x = Math.PI;
  world.add(mesh);
  const navigation = metadata.navigation;
  const limits = navigation.limits;
  active = {
    ...metadata,
    mesh,
    navigation: {
      ...navigation,
      left: limits?.left ?? navigation.side * 1.5,
      right: limits?.right ?? navigation.side * 1.5,
      forward: limits?.forward ?? navigation.forward * 1.5,
      back: limits?.back ?? navigation.back * 1.5,
      speed: navigation.forward / 3.3,
    },
  };
  composeEnvironment(metadata.composition ?? { weather: 'clear', relief: 'open', ground: 'earth' });
  if (!metadata.composition) environmentDescription.textContent = '重启本地服务以启用识别';
  ready = true;
  enter.disabled = false;
  panel.textContent = matchMedia('(pointer: coarse)').matches ? '点按画框进入' : '点击画框，或按 E 进入';
  return true;
}

async function loadSplat(metadata, token) {
  if (operation !== token) return;
  panel.textContent = '正在载入 3D 场景…';
  if (!metadata.composition && new URL(metadata.url, document.baseURI).pathname.endsWith('/sample.ply')) {
    const { composition } = await jsonResponse(fetch('./sample.json', { cache: 'no-store' }));
    metadata = { ...metadata, composition };
  }
  if (operation !== token) return;
  activateSplat(await prepareSplat(metadata), token);
}

let nextStoryScene;

async function prepareStoryScene(name, { signal, report }) {
  report({ phase: 'connecting' });
  const metadata = await jsonResponse(fetch('./story/' + name + '.json', { signal }));
  if (splatBase) metadata.url = hostedUrl(metadata.url, splatBase);
  const response = await fetch(metadata.url, { signal });
  if (!response.ok) throw new Error('场景下载失败');
  const contentLength = response.headers.get('content-encoding') ? 0 : Number(response.headers.get('content-length'));
  const total = Number(metadata.byteLength) || contentLength || 0;
  report({ phase: 'downloading', received: 0, total });
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  let lastReport = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      const now = performance.now();
      if (now - lastReport >= 100) {
        report({ phase: 'downloading', received, total });
        lastReport = now;
      }
    }
  } finally {
    reader.releaseLock();
  }
  report({ phase: 'preparing', received, total });
  const bytes = await new Blob(chunks).arrayBuffer();
  signal?.throwIfAborted();
  const prepared = await prepareSplat(metadata, bytes);
  report({ phase: 'ready' });
  return prepared;
}

export function preloadStoryScene(name) {
  if (nextStoryScene?.name === name) return;
  if (nextStoryScene) {
    nextStoryScene.controller.abort();
    nextStoryScene.result.then(({ mesh }) => mesh.dispose(), () => {});
  }
  const controller = new AbortController();
  const queued = { name, controller };
  queued.result = prepareStoryScene(name, {
    signal: controller.signal,
    report(progress) {
      queued.progress = progress;
      queued.listener?.(progress);
    },
  });
  queued.result.catch(() => {});
  nextStoryScene = queued;
}

export async function openStoryScene(name, image, callbacks) {
  const token = ++operation;
  const queued = nextStoryScene?.name === name ? nextStoryScene : null;
  const report = callbacks.onLoadProgress ?? (() => {});
  if (queued) {
    nextStoryScene = undefined;
    queued.listener = report;
    report(queued.progress);
  }
  const load = () => prepareStoryScene(name, { report });
  const prepared = queued ? await queued.result.catch(load) : await load();
  photoImage = image;
  if (!activateSplat(prepared, token)) return;

  removeStoryPickup();
  exitPhoto();
  walkDistance = 0;
  roomPose = { position: view.position.clone(), rotation: view.rotation.clone() };
  storyScene = { name, ...callbacks, near: false };
  if (callbacks.walkTime) active.navigation.speed = active.navigation.forward / callbacks.walkTime;
  if (callbacks.tablePhoto) placeTablePhoto();
  if (name === 'street') {
    active.navigation.speed = active.navigation.forward / 28;
    placeStoryPickup();
  }
  keys.clear();
  state = 'inside';
  const z = -(callbacks.startForward ?? 0) * active.navigation.forward;
  const slope = active.navigation.ground?.depthSlope ?? 0;
  view.position.set(0, slope * z, z);
  view.rotation.set(0, 0, 0, 'YXZ');
  setInside(true);
}

export function setTablePhotoVisible(visible) {
  if (storyScene?.tablePhoto && storyPickup) storyPickup.visible = visible;
}

export function revealStoryPickup() {
  if (!storyPickup) return;
  storyPickup.visible = true;
  storyPickup.scale.setScalar(reducedMotion.matches ? 1 : .86);
  storyPickup.userData.revealAt = performance.now();
}

export function placeStoryLine(element, [u, v, depth]) {
  storyLineElement = element;
  setSourcePosition(storyLinePosition, u, v, depth);
  updateStoryLine();
}

function setSourcePosition(position, u, v, depth) {
  position.set(
    (u - .5) * active.width * depth / active.focal,
    (.5 - v) * active.height * depth / active.focal,
    -depth,
  );
}

function updateStoryLine() {
  if (!storyLineElement || storyLineElement.hidden) return;
  view.updateMatrixWorld();
  storyLineProjection.copy(storyLinePosition).project(view);
  const x = (1 + storyLineProjection.x) * innerWidth / 2;
  const y = (1 - storyLineProjection.y) * innerHeight / 2;
  const scale = clamp(storyLinePosition.length() / view.position.distanceTo(storyLinePosition), .78, 1.35);
  storyLineElement.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`;
}

function placeStoryPickup() {
  const { ground, forward } = active.navigation;
  const depth = forward + Math.max((ground?.height ?? forward * .15) * 2.7, forward * .4);
  const size = Math.max(depth * .025, forward * .05);
  const print = makeStoryPrint('./story/home.jpg', size);
  print.rotation.set(-Math.PI / 2 + .45, 0, -.17);
  print.position.set(0, -(ground?.height ?? forward * .32) - depth * (ground?.depthSlope ?? 0) + .025, -depth);
  print.visible = false;
  world.add(print);
  storyPickup = print;
}

function placeTablePhoto() {
  const print = makeStoryPrint('./story/park-path.jpg', .19);
  setSourcePosition(print.position, .502, .425, 3.62);
  print.rotation.set(-1.02, .04, -.08);
  world.add(print);
  storyPickup = print;
}

function makeStoryPrint(url, size) {
  const texture = new THREE.TextureLoader().load(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  const print = new THREE.Group();
  const paper = new THREE.Mesh(
    new THREE.PlaneGeometry(size * 1.6, size * 1.18),
    new THREE.MeshBasicMaterial({ color: 0xf6e7ca, transparent: true, depthTest: false }),
  );
  const picture = new THREE.Mesh(
    new THREE.PlaneGeometry(size * 1.4, size * .94),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false }),
  );
  paper.renderOrder = 10;
  picture.renderOrder = 11;
  picture.position.set(0, .025 * size, .001);
  print.add(paper, picture);
  return print;
}

export function removeStoryPickup() {
  keys.clear();
  if (!storyPickup) return;
  world.remove(storyPickup);
  for (const { geometry, material } of storyPickup.children) {
    geometry.dispose();
    material.map?.dispose();
    material.dispose();
  }
  storyPickup = null;
}

export function resetStoryScene() {
  removeStoryPickup();
  storyScene = null;
  storyLineElement = null;
  exitPhoto();
  if (active) {
    world.remove(active.mesh);
    active.mesh.dispose();
    active = null;
  }
  ready = false;
}

function updateStoryPickup() {
  if (!storyPickup || storyScene?.name !== 'street') return;
  if (storyPickup.visible && !reducedMotion.matches) {
    const t = Math.min(1, (performance.now() - storyPickup.userData.revealAt) / 415);
    storyPickup.scale.setScalar(1 - .14 * (1 - t) ** 2 + .075 * Math.sin(Math.PI * t));
  }
  const { forward, left, right } = active.navigation;
  const progress = -view.position.z / forward;
  storyScene.onStreetProgress(progress);
  const near = progress >= .7 && Math.abs(view.position.x) <= Math.max(left, right) * .7;
  if (near !== storyScene.near) {
    storyScene.near = near;
    storyScene.onNearPhoto(near);
  }
}

async function waitForJob(id, token) {
  for (;;) {
    if (operation !== token) return;
    const job = await jsonResponse(fetch(hostedUrl(`api/job/${id}`, generationBase)));
    if (job.state === 'ready') {
      return loadSplat({ ...job.scene, url: hostedUrl(job.scene.url, generationBase) }, token);
    }
    if (job.state === 'error') throw new Error(job.error);
    if (operation === token) panel.textContent = job.state === 'queued' ? '等待上一张处理完成…' : '正在生成高斯泼溅…';
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
}

async function uploadFile(file) {
  if (storyMode || !generationBase || !file || state !== 'room') return;
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type) || file.size > 32 * 1024 * 1024) {
    panel.textContent = '请选择 32 MB 以内的 JPG、PNG、WebP 或 AVIF。';
    return;
  }
  if (document.pointerLockElement) document.exitPointerLock();
  const token = ++operation;
  enter.disabled = true;
  ready = false;
  $('photo-name').textContent = file.name.replace(/\.[^.]+$/, '');
  panel.textContent = '正在读入照片…';
  const url = URL.createObjectURL(file);
  try {
    await setPhoto(url, token);
    if (token !== operation) return;
    const job = await jsonResponse(fetch(hostedUrl('api/generate', generationBase), { method: 'POST', body: file }));
    await waitForJob(job.id, token);
  } catch (error) {
    if (token === operation) panel.textContent = error.message || '生成失败，可以重新上传。';
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function loadSample() {
  const token = operation;
  try {
    await setPhoto('./sample.jpg', token);
    if (operation !== token) return;
    if (splatBase) {
      const metadata = await jsonResponse(fetch('./sample.json'));
      return await loadSplat({ ...metadata, url: hostedUrl('sample.ply', splatBase) }, token);
    }
    const job = await jsonResponse(fetch(hostedUrl('api/sample', generationBase), { method: 'POST' }));
    await waitForJob(job.id, token);
  } catch (error) {
    if (operation === token) panel.textContent = error.message || '示例加载失败';
  }
}

function particles() {
  const source = document.createElement('canvas');
  const aspect = photoWidth / photoHeight;
  source.width = Math.max(18, Math.round(Math.min(160, 160 * aspect)));
  source.height = Math.max(18, Math.round(Math.min(160, 160 / aspect)));
  const ctx = source.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(photoImage, 0, 0, source.width, source.height);
  const colors = ctx.getImageData(0, 0, source.width, source.height).data;
  const from = [];
  const travel = [];
  const tinted = [];
  const starts = [];
  const lives = [];
  const radii = [];
  const color = new THREE.Color();
  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      if (Math.random() < .36) continue;
      const index = 4 * (y * source.width + x);
      const u = (x + Math.random()) / source.width - .5;
      const v = .5 - (y + Math.random()) / source.height;
      const edgeDistance = .5 - Math.max(Math.abs(u), Math.abs(v));
      from.push(u * photoWidth, frameY + v * photoHeight, frameZ + .09);
      travel.push(u * (1.0 + Math.random() * 2.7), v * (1.1 + Math.random() * 1.65) + .26, .24 + Math.random() * 1.9);
      starts.push(.056 + edgeDistance * 1.34 + Math.random() * .12);
      lives.push(.18 + Math.random() * .34);
      radii.push(8 + 22 * Math.random() ** 2);
      color.setRGB(colors[index] / 255, colors[index + 1] / 255, colors[index + 2] / 255, THREE.SRGBColorSpace);
      tinted.push(color.r, color.g, color.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(from, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(tinted, 3));
  geometry.setAttribute('aRadius', new THREE.Float32BufferAttribute(radii, 1));
  geometry.setAttribute('aOpacity', new THREE.BufferAttribute(new Float32Array(starts.length), 1));
  const points = new THREE.Points(geometry, dustMaterial(renderer.getPixelRatio()));
  points.frustumCulled = false;
  points.renderOrder = 1;
  room.add(points);
  return { points, from, travel, starts, lives };
}

function lockPointer() {
  if (document.pointerLockElement === canvas) return;
  try {
    canvas.requestPointerLock()?.catch(() => {});
  } catch {
    // Dragging the view remains available if the browser blocks pointer lock.
  }
}

function setInside(on) {
  document.body.classList.toggle('inside', on);
  back.hidden = !on;
  const movement = active?.navigation.ground ? '沿地面移动' : '小范围观景';
  $('help').innerHTML = on
    ? `<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> ${movement} <i></i> 鼠标环顾`
    : '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移动 <i></i> 拖动鼠标环顾';
  resize();
}

function aimingAtFrame(coords) {
  view.updateMatrixWorld();
  frame.updateMatrixWorld(true);
  ray.setFromCamera(coords, view);
  return ray.intersectObjects(frameTargets, false).length > 0;
}

function updateFrameHighlight(dt) {
  const locked = document.pointerLockElement === canvas;
  const pointed = ready && !draggingView && (locked || pointerOnCanvas)
    && aimingAtFrame(locked ? centerAim : pointer);
  const focused = pointed || enter.matches(':focus-visible');
  canvas.classList.toggle('frame-target', pointed && !locked);
  frameHighlight = reducedMotion.matches ? Number(focused)
    : THREE.MathUtils.damp(frameHighlight, Number(focused), 14, dt);
  frame.position.z = frameZ + (reducedMotion.matches ? 0 : .073 * frameHighlight);
  brass.emissiveIntensity = .09 + .34 * frameHighlight;
  halo.material.opacity = .14 + .42 * frameHighlight;
}

function enterPhoto() {
  if (storyMode || !ready || state !== 'room') return;
  frameHighlight = 0;
  frame.position.z = frameZ;
  brass.emissiveIntensity = .09;
  halo.material.opacity = .14;
  canvas.classList.remove('frame-target');
  sound.enable().then(() => sound.cue('dissolve', .77));
  lockPointer();
  roomPose = { position: view.position.clone(), rotation: view.rotation.clone() };
  walkDistance = 0;
  if (reducedMotion.matches) {
    state = 'opening';
    keys.clear();
    setInside(true);
    openingTransition = cutMemory(finishUnfold, '', 'glide').finally(() => { openingTransition = null; });
    return;
  }
  const fittedDistance = Math.max(photoHeight, photoWidth / view.aspect)
    / (1.62 * Math.tan(THREE.MathUtils.degToRad(view.fov / 2)));
  targetCamera.position.z = frameZ + Math.max(.62, Math.min(fittedDistance, view.position.z - frameZ));
  targetCamera.lookAt(0, frameY, frameZ);
  animation = { elapsed: 0, start: view.position.clone(), rotation: view.quaternion.clone() };
  composite.uniforms.opening.value = 0;
  burst = particles();
  keys.clear();
  state = 'unfolding';
  setInside(true);
}

function exitPhoto() {
  if (state === 'room') return;
  if (burst) {
    room.remove(burst.points);
    burst.points.geometry.dispose();
    burst.points.material.dispose();
    burst = null;
  }
  animation = null;
  dissolve.value = 0;
  view.position.copy(roomPose.position);
  view.rotation.copy(roomPose.rotation);
  keys.clear();
  state = 'room';
  setInside(false);
}

async function returnToRoom() {
  if (returningToRoom || state === 'room') return;
  returningToRoom = true;
  keys.clear();
  try {
    await openingTransition;
    sound.cue('put', .56);
    await cutMemory(() => {
      exitPhoto();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    }, '', 'glide');
  } finally {
    returningToRoom = false;
  }
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  const scale = Math.min(1.4, renderer.getPixelRatio());
  roomTexture.setSize(Math.round(innerWidth * scale), Math.round(innerHeight * scale));
  if (active) {
    // Extend the viewing cone into the margin while keeping the photo's pixel scale.
    const fit = Math.min(innerWidth / active.width, innerHeight / active.height);
    sourceCamera.aspect = innerWidth / innerHeight;
    sourceCamera.near = active.navigation.near;
    sourceCamera.far = active.navigation.far;
    sourceCamera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(innerHeight / (2 * active.focal * fit)));
    sourceCamera.updateProjectionMatrix();
  }
  const inside = state === 'inside';
  view.aspect = inside ? sourceCamera.aspect : innerWidth / innerHeight;
  view.near = inside ? sourceCamera.near : .04;
  view.far = inside ? sourceCamera.far : 1200;
  view.fov = inside ? sourceCamera.fov : Math.max(52, THREE.MathUtils.radToDeg(2 * Math.atan(.32 / view.aspect)));
  view.updateProjectionMatrix();
}

function turn(event) {
  if (returningToRoom || state === 'opening' || (storyMode && !storyScene?.canMove()) || state === 'unfolding' || (!draggingView && document.pointerLockElement !== canvas)) return;
  lookMoved ||= Math.abs(event.movementX) + Math.abs(event.movementY) > 2;
  if (state === 'inside') {
    const ground = active.navigation.ground;
    const yawLimit = storyMode ? .29 : ground ? .205 : .085;
    const pitchLimit = storyMode ? .26 : ground ? .14 : .058;
    view.rotation.y = clamp(view.rotation.y - event.movementX * .00165, -yawLimit, yawLimit);
    view.rotation.x = clamp(view.rotation.x - event.movementY * .00165, -pitchLimit, pitchLimit);
    return;
  }
  view.rotation.y -= event.movementX * .0022;
  view.rotation.x = clamp(view.rotation.x - event.movementY * .0022, -1.38, 1.38);
}

function advance(dt) {
  const right = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
  const front = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
  if (!right && !front) return;
  const navigation = state === 'inside' ? active.navigation : null;
  const speed = navigation ? navigation.speed : 2.8;
  const distance = dt * speed / Math.hypot(right, front);
  const angle = view.rotation.y;
  const previousX = view.position.x;
  const previousZ = view.position.z;
  const x = previousX + (right * Math.cos(angle) - front * Math.sin(angle)) * distance;
  const z = previousZ + (-right * Math.sin(angle) - front * Math.cos(angle)) * distance;
  if (navigation) {
    view.position.z = clamp(z, -navigation.forward, navigation.back);
    const progress = Math.max(0, -view.position.z / navigation.forward);
    const sideFactor = Math.sqrt(1 - .36 * progress * progress);
    view.position.x = clamp(x, -navigation.left * sideFactor, navigation.right * sideFactor);
    const ground = navigation.ground;
    if (ground) view.position.y = -ground.sideSlope * view.position.x + ground.depthSlope * view.position.z;
  } else {
    const nearBench = x > -4.15 && x < -1.45 && z > -1.3 && z < -.29;
    if (!nearBench) view.position.set(clamp(x, -4.65, 4.65), 1.62, clamp(z, -5.32, 5.5));
  }
  const stride = speed * .55;
  if (navigation && !navigation.ground && !storyScene) return;
  walkDistance += Math.hypot(view.position.x - previousX, view.position.z - previousZ);
  if (walkDistance < stride) return;
  walkDistance %= stride;
  leftStep = !leftStep;
  const outside = storyScene?.name === 'street' || storyScene?.name.startsWith('park-');
  sound.cue(outside ? 'outsideStep' : 'insideStep', storyScene ? .72 : .49, leftStep ? -.14 : .14);
}

const targetCamera = new THREE.PerspectiveCamera();
targetCamera.position.set(0, frameY, frameZ + 2);

function unfold(dt) {
  animation.elapsed += dt;
  const t = Math.min(1, animation.elapsed / 2.32);
  const step = clamp((t - .06) / .77, 0, 1);
  const eased = step ** 3 * (step * (step * 6 - 15) + 10);
  view.position.lerpVectors(animation.start, targetCamera.position, eased);
  view.quaternion.slerpQuaternions(animation.rotation, targetCamera.quaternion, eased);
  dissolve.value = clamp((t - .045) / .95, 0, 1);
  const { points, from, travel, starts, lives } = burst;
  const { position, aOpacity } = points.geometry.attributes;
  for (let i = 0; i < starts.length; i++) {
    const age = clamp((t - starts[i]) / lives[i], 0, 1);
    const drift = age * (1.8 - .8 * age);
    const offset = i * 3;
    const swirl = Math.sin(Math.PI * age) * .34;
    position.array[offset] = from[offset] + travel[offset] * drift - (from[offset + 1] - frameY) * swirl;
    position.array[offset + 1] = from[offset + 1] + travel[offset + 1] * drift + from[offset] * swirl;
    position.array[offset + 2] = from[offset + 2] + travel[offset + 2] * drift;
    aOpacity.array[i] = Math.min(1, 10 * age) * (1 - age) ** 1.6;
  }
  position.needsUpdate = aOpacity.needsUpdate = true;
  const opening = clamp((t - .32) / .68, 0, 1);
  composite.uniforms.opening.value = opening * opening * (3 - 2 * opening);
  if (t < 1) return;
  room.remove(points);
  points.geometry.dispose();
  points.material.dispose();
  burst = null;
  finishUnfold();
}

function finishUnfold() {
  sound.cue('gather', .72);
  state = 'inside';
  view.position.set(0, 0, 0);
  view.rotation.set(0, 0, 0, 'YXZ');
  resize();
  animation = null;
}

function renderPhoto(camera) {
  renderer.setViewport(0, 0, innerWidth, innerHeight);
  camera.updateMatrixWorld();
  environment.uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);
  environment.uniforms.cameraWorld.value.copy(camera.matrixWorld);
  renderer.render(background, screenCamera);
  renderer.autoClear = false;
  renderer.render(world, camera);
  renderer.autoClear = true;
}

function renderPortal() {
  renderer.setRenderTarget(roomTexture);
  renderer.render(room, view);
  renderer.setRenderTarget(null);
  renderPhoto(sourceCamera);

  frameProjection.set(0, frameY, frameZ).project(view);
  composite.uniforms.center.value.set(clamp(frameProjection.x, -.7, .7) * .5 + .5,
    clamp(frameProjection.y, -.7, .7) * .5 + .5);
  renderer.setViewport(0, 0, innerWidth, innerHeight);
  renderer.autoClear = false;
  renderer.render(screen, screenCamera);
  renderer.autoClear = true;
}

renderer.setAnimationLoop(() => {
  const elapsed = clock.getDelta();
  if (app.hidden) return;
  const dt = Math.min(elapsed, .1);
  environment.uniforms.time.value += dt;
  if (!returningToRoom && state === 'unfolding') unfold(Math.min(elapsed, .22));
  else if (!returningToRoom && state !== 'opening' && (!storyMode || storyScene?.canMove())) advance(dt);
  if (state === 'inside') {
    updateStoryPickup();
    if (storyScene?.onStoryProgress) {
      const { forward, left, right } = active.navigation;
      const centered = Math.abs(view.position.x) <= Math.min(left, right) * .58;
      storyScene.onStoryProgress(-view.position.z / forward, centered);
    }
    updateStoryLine();
    renderPhoto(view);
  }
  else if (state === 'unfolding' && composite.uniforms.opening.value > 0) renderPortal();
  else {
    if (!storyMode && state === 'room') updateFrameHighlight(dt);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
    renderer.render(room, view);
  }
});

addEventListener('resize', resize);
addEventListener('keydown', (event) => {
  if (!storyMode && event.code === 'Escape' && state !== 'room') {
    returnToRoom();
    return;
  }
  if (event.target instanceof HTMLButtonElement && ['Space', 'Enter'].includes(event.code)) return;
  if (event.code === 'KeyE' && !event.repeat && !storyMode) enterPhoto();
  if (event.code === 'KeyB' && !event.repeat && state !== 'room') {
    setBackground(backgroundMode === 'adaptive' ? 'black' : 'adaptive');
  }
  if (/^(Key[WASD]|Arrow(Up|Down|Left|Right))$/.test(event.code)) {
    event.preventDefault();
    if (!storyMode && !event.repeat) sound.enable();
    if (!returningToRoom && (!storyMode || storyScene?.canMove())) keys.add(event.code);
  }
});
addEventListener('keyup', (event) => keys.delete(event.code));
addEventListener('blur', () => { keys.clear(); draggingView = false; });
document.addEventListener('pointerlockchange', () => {
  document.body.classList.toggle('locked', document.pointerLockElement === canvas);
  if (document.pointerLockElement !== canvas) {
    keys.clear();
    if (!storyMode && state !== 'room') returnToRoom();
  }
});
addEventListener('mousemove', turn);
function trackPointer(event) {
  pointer.set(2 * event.clientX / innerWidth - 1, 1 - 2 * event.clientY / innerHeight);
}
canvas.addEventListener('pointermove', (event) => {
  pointerOnCanvas = event.pointerType !== 'touch';
  trackPointer(event);
});
canvas.addEventListener('pointerleave', () => { pointerOnCanvas = false; });
canvas.addEventListener('mousedown', () => { draggingView = true; lookMoved = false; });
addEventListener('mouseup', () => { draggingView = false; });
canvas.addEventListener('click', (event) => {
  if (storyMode || lookMoved) return;
  trackPointer(event);
  const locked = document.pointerLockElement === canvas;
  if (ready && state === 'room' && aimingAtFrame(locked ? centerAim : pointer)) enterPhoto();
  else lockPointer();
});
if (!generationBase && !storyMode) {
  upload.disabled = true;
  upload.title = '当前是静态展示版，自选照片需接入生成服务';
}
upload.onclick = () => input.click();
input.onchange = () => { uploadFile(input.files[0]); input.value = ''; };
enter.onclick = enterPhoto;
back.onclick = returnToRoom;
addEventListener('dragenter', (event) => {
  if (storyMode || !generationBase || state !== 'room' || !event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  dragDepth++;
  $('drop').hidden = false;
});
addEventListener('dragover', (event) => event.preventDefault());
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('drop').hidden = true; } });
addEventListener('drop', (event) => {
  event.preventDefault();
  dragDepth = 0;
  $('drop').hidden = true;
  uploadFile(event.dataTransfer.files[0]);
});

resize();
if (!storyMode) loadSample();
