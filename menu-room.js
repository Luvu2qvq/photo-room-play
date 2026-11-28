import * as THREE from 'three';

const table = { x: 2.02, z: -.86, top: .89 };
const albumFocus = new THREE.Vector3(table.x, table.top, table.z + .22);
const homeEye = new THREE.Vector3(-.1, 1.77, 6.35);
const homeFocus = new THREE.Vector3(.10, 1.02, -1.72);
const shots = [
  { id: 'story-street', x: -.92, angle: -.105, source: './story/street.jpg' },
  { id: 'story-park', x: 0, angle: .03, source: './story/park-path.jpg' },
  { id: 'story-black', x: .91, angle: .14 },
];

function beveledBox(w, h, d, radius) {
  const geometry = new THREE.BoxGeometry(2, 2, 2, 3, 3, 3);
  const positions = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  const half = [w / 2, h / 2, d / 2];
  for (let i = 0; i < positions.count; i++) {
    const values = [positions.getX(i), positions.getY(i), positions.getZ(i)];
    const direction = values.map(v => Math.abs(v) > .9 ? Math.sign(v) : 0);
    const length = Math.hypot(...direction);
    const coordinates = values.map((v, axis) =>
      Math.sign(v) * (half[axis] - radius) + radius * direction[axis] / length,
    );
    positions.setXYZ(i, ...coordinates);
    normals.setXYZ(i, ...direction.map(v => v / length));
  }
  return geometry;
}

function grainTexture(kind) {
  const size = 512;
  const surface = document.createElement('canvas');
  surface.width = surface.height = size;
  const ctx = surface.getContext('2d');
  const pixels = ctx.createImageData(size, size);
  const wood = kind === 'wood';
  const cloth = kind === 'linen';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const noise = Math.random() - .5;
      const wave = y + 4 * Math.sin(x / 50 + y / 47) + 2 * Math.sin(x / 31 + y / 90);
      const figure = wood
        ? 7 * Math.sin(wave * .17) + 4 * Math.sin(wave * .76) + 2 * Math.sin(wave * 2.1)
        : (cloth ? 8 * Math.sin(x * 2.4) * Math.cos(y * 2.4) : 3 * Math.sin(x / 15 + y / 31));
      const tone = 178 + figure + noise * (wood ? 15 : 24);
      const pos = (y * size + x) * 4;
      pixels.data[pos] = pixels.data[pos + 1] = pixels.data[pos + 2] = tone;
      pixels.data[pos + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const map = new THREE.CanvasTexture(surface);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

function lampGlow() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const color = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  color.addColorStop(0, 'rgba(255,196,111,.52)');
  color.addColorStop(.2, 'rgba(255,156,62,.17)');
  color.addColorStop(.53, 'rgba(255,147,52,.04)');
  color.addColorStop(1, 'rgba(255,146,51,0)');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function printGlow() {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 144;
  const ctx = canvas.getContext('2d');
  ctx.filter = 'blur(13px)';
  ctx.fillStyle = '#ffc384';
  ctx.fillRect(34, 30, 124, 84);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function createMenuRoom(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101014);
  scene.fog = new THREE.FogExp2(0x101014, .047);
  const camera = new THREE.PerspectiveCamera(41, 1, .035, 40);
  const focus = homeFocus.clone();
  const framedHomeFocus = homeFocus.clone();
  let homeFov = 41;
  const albumEye = new THREE.Vector3();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const wood = grainTexture('wood');
  const plaster = grainTexture('plaster');
  const linen = grainTexture('linen');
  const material = (color, roughness = .75, map = null) => new THREE.MeshStandardMaterial({ color, roughness, map });
  const walnut = material(0x613c24, .66, wood);
  const woodEdge = material(0x493020, .63, wood);
  const walls = material(0x74695d, .95, plaster);
  const baseboard = material(0x38352e, .89, wood);
  const brass = new THREE.MeshStandardMaterial({ color: 0x8d6739, metalness: .62, roughness: .36 });
  const darkBrass = new THREE.MeshStandardMaterial({ color: 0x514331, metalness: .55, roughness: .52 });


  function mesh(geometry, surface, x, y, z, shadow = true) {
    const object = new THREE.Mesh(geometry, surface);
    object.position.set(x, y, z);
    object.castShadow = shadow;
    object.receiveShadow = true;
    scene.add(object);
    return object;
  }

  function box(w, h, d, surface, x, y, z, radius = 0) {
    const geo = radius ? beveledBox(w, h, d, radius) : new THREE.BoxGeometry(w, h, d);
    return mesh(geo, surface, x, y, z);
  }

  box(17, 8.5, .12, walls, 0, 4.25, -3.85);
  box(.12, 8.5, 13, walls, 5.8, 4.25, 1.85);
  box(.12, 8.5, 13, walls, -5.8, 4.25, 1.85);
  box(17, .18, .07, baseboard, 0, .09, -3.76);
  box(.07, .18, 13, baseboard, 5.71, .09, 1.85);
  const floors = [0x554536, 0x4d4237, 0x554a3e, 0x61503d, 0x4c3c31].map(color => material(color, .84, wood));
  const plankGeometry = new THREE.BoxGeometry(3.291, .07, .367);
  const transform = new THREE.Matrix4();
  for (const [index, surface] of floors.entries()) {
    const planks = new THREE.InstancedMesh(plankGeometry, surface, 34);
    let count = 0;
    for (let row = 0; row < 34; row++) {
      for (let col = 0; col < 5; col++) {
        if ((row * 19 + col * 7) % floors.length !== index) continue;
        const x = (col - 2) * 3.3 + (row % 3) * .72;
        planks.setMatrixAt(count++, transform.makeTranslation(x, -.042, row * .373 - 3.94));
      }
    }
    planks.receiveShadow = true;
    scene.add(planks);
  }
  const { x, z, top } = table;
  box(3.3, .11, 1.69, walnut, x, top - .055, z, .027);
  for (const side of [-1, 1]) {
    box(3.03, .14, .055, woodEdge, x, top - .163, z + .68 * side, .009);
    box(.065, .14, 1.37, woodEdge, x + 1.47 * side, top - .163, z, .007);
    for (const end of [-1, 1]) {
      mesh(new THREE.CylinderGeometry(.07, .046, .78, 4, 1), walnut,
        x + 1.46 * side, .39, z + .685 * end).rotation.y = Math.PI / 4;
    }
  }

  const chairX = 3.05;
  const chairZ = -2.05;
  box(.56, .075, .51, woodEdge, chairX, .46, chairZ, .03);
  for (const side of [-1, 1]) {
    box(.054, .46, .052, woodEdge, chairX + side * .237, .23, chairZ + .198, .008);
    box(.058, 1.04, .061, woodEdge, chairX + side * .237, .52, chairZ - .203, .008);
  }
  box(.57, .105, .075, woodEdge, chairX, 1.03, chairZ - .203, .018);
  for (const offset of [-.145, 0, .145]) {
    box(.055, .37, .033, woodEdge, chairX + offset, .766, chairZ - .203, .006);
  }

  const lampX = x + .99;
  const lampZ = z - .47;
  mesh(new THREE.CylinderGeometry(.16, .183, .045, 40), darkBrass, lampX, top + .025, lampZ);
  const profile = [[.13, .047], [.105, .07], [.074, .14], [.037, .23], [.038, .34], [.052, .398]];
  mesh(new THREE.LatheGeometry(profile.map(([radius, height]) => new THREE.Vector2(radius, height)), 36),
    brass, lampX, top, lampZ);
  mesh(new THREE.CylinderGeometry(.021, .027, .12, 24), darkBrass, lampX, top + .425, lampZ);
  const shade = new THREE.MeshStandardMaterial({
    color: 0xecc17c, map: linen, roughness: .97, emissive: 0xe79d48,
    emissiveMap: linen, emissiveIntensity: .88, side: THREE.DoubleSide,
  });
  mesh(new THREE.CylinderGeometry(.225, .345, .34, 48, 1, true), shade, lampX, top + .636, lampZ, false);
  for (const [radius, height] of [[.225, .806], [.345, .466]]) {
    mesh(new THREE.TorusGeometry(radius, .009, 8, 48), brass, lampX, top + height, lampZ, false).rotation.x = Math.PI / 2;
  }
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: lampGlow(), transparent: true, opacity: .39, blending: THREE.AdditiveBlending,
    depthWrite: false, toneMapped: false,
  }));
  glow.scale.set(1.47, 1.47, 1);
  glow.position.set(lampX, top + .59, lampZ + .34);
  scene.add(glow);

  const key = new THREE.SpotLight(0xffce87, 10, 8, 1.0, .7, 2);
  key.position.set(lampX - .04, top + .45, lampZ);
  key.target.position.set(x + .24, top, z + .29);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -.00025;
  key.shadow.normalBias = .012;
  scene.add(key, key.target);
  const fill = new THREE.PointLight(0xffb571, 7.5, 6, 2);
  fill.position.set(lampX, top + .73, lampZ);
  const bounce = new THREE.PointLight(0xffc489, 2.65, 5.5, 2);
  bounce.position.set(x + .3, 1.34, z + .54);
  const cool = new THREE.DirectionalLight(0xa6b6cf, .7);
  cool.position.set(1.5, 2.5, 4);
  scene.add(fill, bounce, cool, new THREE.HemisphereLight(0xbfcde4, 0x5f4636, .22));

  const loader = new THREE.TextureLoader();
  const photoWidth = .79;
  const photoHeight = .55;
  const restingHeight = top + .007;
  const hoverAvailable = matchMedia('(any-hover: hover)');
  const glowTexture = printGlow();
  const glowGeometry = new THREE.PlaneGeometry(1.24, .90);
  const prints = shots.map((shot, index) => {
    const paper = new THREE.MeshStandardMaterial({
      color: 0xe8dac3, roughness: .82, emissive: 0xffb965, emissiveIntensity: 0,
    });
    const print = box(photoWidth, .008, photoHeight, paper, x + shot.x, restingHeight,
      z + .26 + (index === 1 ? -.037 : .015), .003);
    print.rotation.y = shot.angle;
    const imageMaterial = new THREE.MeshPhysicalMaterial({
      color: shot.source ? 0xe4dacf : 0x09080a, roughness: 1, specularIntensity: 0,
    });
    if (shot.source) {
      const map = loader.load(shot.source);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 6;
      imageMaterial.map = map;
      imageMaterial.emissiveMap = map;
      imageMaterial.emissive.setHex(0xffd6ab);
      imageMaterial.emissiveIntensity = 0;
    }
    const face = new THREE.Mesh(new THREE.PlaneGeometry(.715, .444), imageMaterial);
    face.rotation.x = -Math.PI / 2;
    face.position.set(0, .005, -.016);
    face.receiveShadow = true;
    print.add(face);
    const halo = new THREE.Mesh(glowGeometry, new THREE.MeshBasicMaterial({
      map: glowTexture, transparent: true, depthWrite: false, opacity: 0,
      blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    }));
    halo.position.set(print.position.x, top + .002, print.position.z);
    halo.rotation.set(-Math.PI / 2, 0, shot.angle);
    halo.visible = false;
    scene.add(halo);

    return { print, paper, imageMaterial, halo, button: document.getElementById(shot.id), emphasis: 0 };
  });

  const corner = new THREE.Vector3();
  let view = 'home';
  let animation;
  let lastFrame;

  function updatePrints(dt) {
    const interactive = view === 'album' && !canvas.hidden && document.body.classList.contains('room-album');
    const reduceMotion = reduced.matches;
    let selected;
    if (interactive) {
      if (hoverAvailable.matches) selected = prints.find(({ button }) => button.matches(':enabled:hover'));
      selected ??= prints.find(({ button }) => button.matches(':enabled:is(:focus-visible, :active)'));
    }

    for (const photo of prints) {
      const { print, paper, imageMaterial, halo } = photo;
      const target = photo === selected ? 1 : 0;
      const eased = reduceMotion ? target : THREE.MathUtils.damp(photo.emphasis, target, 15, dt);
      const emphasis = Math.abs(eased - target) < .002 ? target : eased;
      const lift = reduceMotion ? 0 : emphasis;
      const height = restingHeight + .105 * lift;
      if (photo.emphasis === emphasis && print.position.y === height) continue;
      photo.emphasis = emphasis;
      print.position.y = height;
      print.rotation.x = -.065 * lift;
      print.scale.setScalar(1 + .034 * lift);
      paper.emissiveIntensity = .38 * emphasis;
      if (imageMaterial.map) imageMaterial.emissiveIntensity = .26 * emphasis;
      halo.visible = emphasis > .002;
      halo.material.opacity = .55 * emphasis;
    }
  }

  function projectButtons() {
    camera.updateMatrixWorld();
    for (const { print, button } of prints) {
      let minX = 1, maxX = -1, minY = 1, maxY = -1;
      print.updateMatrixWorld(true);
      for (const edgeX of [-1, 1]) {
        for (const edgeZ of [-1, 1]) {
          corner.set(edgeX * photoWidth / 2, .005, edgeZ * photoHeight / 2);
          print.localToWorld(corner);
          corner.project(camera);
          minX = Math.min(minX, corner.x);
          maxX = Math.max(maxX, corner.x);
          minY = Math.min(minY, corner.y);
          maxY = Math.max(maxY, corner.y);
        }
      }
      button.style.left = (minX + 1) * 50 + '%';
      button.style.top = (1 - maxY) * 50 + '%';
      button.style.width = (maxX - minX) * 50 + '%';
      button.style.height = (maxY - minY) * 50 + '%';
    }
  }

  function moveCamera(eye, target) {
    camera.position.copy(eye);
    focus.copy(target);
    camera.lookAt(focus);
  }

  function resize() {
    const aspect = innerWidth / innerHeight;
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = aspect;
    homeFov = aspect < 1 ? THREE.MathUtils.lerp(58, 41, Math.max(0, (aspect - .45) / .55)) : 41;
    framedHomeFocus.copy(homeFocus);
    if (aspect < 1) framedHomeFocus.x = THREE.MathUtils.lerp(x - .12, homeFocus.x, Math.max(0, (aspect - .45) / .55));
    camera.fov = view === 'album' ? 41 : homeFov;
    camera.updateProjectionMatrix();
    const height = Math.max(2.35, 1.48 / (Math.tan(THREE.MathUtils.degToRad(20.5)) * aspect) * 1.24);    
    albumEye.set(x, top + height, z + .53);
    if (view === 'album') {

      moveCamera(albumEye, albumFocus);
      projectButtons();
    } else if (!animation) moveCamera(homeEye, framedHomeFocus);
  }

  function render(ms) {
    const t = ms * .001;
    const dt = Math.min(.05, t - (lastFrame ?? t));
    lastFrame = t;
    updatePrints(dt);
    const flicker = reduced.matches ? 1 : 1 + .034 * Math.sin(t * 2.8)
      + .022 * Math.sin(t * 7.2 + Math.sin(t * 1.5)) + .012 * Math.sin(t * 11.4);
    key.intensity = 10 * flicker;
    fill.intensity = 7.5 * flicker;
    shade.emissiveIntensity = .88 * flicker;
    glow.material.opacity = .39 * flicker;
    if (animation) {
      animation.start ??= ms;
      const progress = Math.min(1, (ms - animation.start) / 2200);
      const smooth = progress ** 3 * (progress * (progress * 6 - 15) + 10);

      camera.fov = THREE.MathUtils.lerp(homeFov, 41, smooth);
      camera.updateProjectionMatrix();
      camera.position.lerpVectors(homeEye, albumEye, smooth);
      camera.position.y += Math.sin(Math.PI * smooth) * .23;
      camera.position.x -= Math.sin(Math.PI * smooth) * .24;
      focus.lerpVectors(framedHomeFocus, albumFocus, smooth);
      camera.lookAt(focus);
      if (progress === 1) {
        const { done } = animation;
        animation = null;
        view = 'album';
        projectButtons();
        done();
      }
    }
    renderer.render(scene, camera);
  }

  function show(next) {
    view = next;
    canvas.hidden = false;
    resize();

    renderer.setAnimationLoop(render);
  }

  moveCamera(homeEye, homeFocus);
  addEventListener('resize', resize);
  return {
    showHome() { show('home'); },
    showAlbum() { show('album'); },
    hide() {
      canvas.hidden = true;
      updatePrints(1);
      lastFrame = undefined;
      renderer.setAnimationLoop(null);
    },
    pushToTable() {
      if (reduced.matches) {
        show('album');
        return Promise.resolve();
      }
      return new Promise((done) => {
        animation = { done };
      });
    },
  };
}