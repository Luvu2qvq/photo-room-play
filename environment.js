import * as THREE from 'three';

const materials = { earth: 0, lake: 1, snow: 2, sea: 4, road: 10, sand: 11, indoor: 8, river: 9 };

export function environmentMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      inverseProjection: { value: new THREE.Matrix4() },
      cameraWorld: { value: new THREE.Matrix4() },
      scale: { value: 1 }, eye: { value: 1.6 },
      terrain: { value: 0 }, hour: { value: 0 }, paved: { value: 0 }, horizonDrop: { value: 0 },
      relief: { value: 0 }, cloudCover: { value: 0 }, time: { value: 0 },
      ridge: { value: new Float32Array(9) }, horizontalFocal: { value: .65 },
      verticalFocal: { value: .9 }, ridgeCeiling: { value: .5 },
      skyPalette: { value: new Float32Array(27) }, groundPalette: { value: new Float32Array(27) },
      ridgePalette: { value: new Float32Array(9) },
      hasSnowLight: { value: false }, snowLightPosition: { value: new THREE.Vector2() },
      snowLightAxis: { value: new THREE.Vector2(1, 0) }, snowLightRadius: { value: new THREE.Vector2(1, 1) },
      snowLightColor: { value: new THREE.Color() },
      sky: { value: new THREE.Color() }, land: { value: new THREE.Color() },
      roomBounds: { value: new THREE.Vector3(7, 3.2, 10) },
      adaptive: { value: false },
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 screenUv;
      void main() { screenUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: `
      uniform mat4 inverseProjection, cameraWorld;
      uniform float scale, eye, paved, horizonDrop;
      uniform int terrain, hour;
      uniform int relief;
      uniform float cloudCover, time, ridge[9], horizontalFocal, verticalFocal, ridgeCeiling;
      uniform vec3 skyPalette[9], groundPalette[9], ridgePalette[3];
      uniform bool hasSnowLight;
      uniform vec2 snowLightPosition, snowLightAxis, snowLightRadius;
      uniform vec3 snowLightColor;
      uniform vec3 sky, land;
      uniform vec3 roomBounds;
      uniform bool adaptive;
      varying vec2 screenUv;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + 1.0), f.x), f.y);
      }
      float fbm(vec2 p) { return noise(p) * .57 + noise(p * 2.18) * .28 + noise(p * 4.39) * .15; }

      vec3 band(vec3 left, vec3 middle, vec3 right, float x) {
        float side = clamp((x - .10) / .80 * 2.0, 0.0, 2.0);
        return mix(left, middle, min(side, 1.0)) + (right - middle) * max(0.0, side - 1.0);
      }

      vec3 layerTone(vec3 palette[9], float x, float y) {
        float row = clamp(y, 0.0, 2.0);
        vec3 first = band(palette[0], palette[1], palette[2], x);
        vec3 second = band(palette[3], palette[4], palette[5], x);
        vec3 third = band(palette[6], palette[7], palette[8], x);
        return mix(first, second, min(row, 1.0)) + (third - second) * max(0.0, row - 1.0);
      }

      float skyline(float bearing) {
        float coordinate = .5 + bearing * horizontalFocal;
        float column = clamp(coordinate * 8.0, 0.0, 8.0);
        float value = ridge[0];
        for (int i=0; i<8; i++) {
          value += (ridge[i+1] - ridge[i]) * clamp(column - float(i), 0.0, 1.0);
        }
        return mix(value, value * .56 + .04, smoothstep(0.0,.6,max(abs(coordinate - .5) - .5,0.0)));
      }

      vec2 ridgeBand(int layer) {
        if (layer == 0) return vec2(26.0, 10.0);
        if (layer == 1) return vec2(55.0, 19.0);
        return vec2(110.0, 31.0);
      }

      float reliefHeight(vec2 p, vec2 bandDepth, float layer) {
        float bearing = p.x / bandDepth.x;
        float rolling = noise(vec2(bearing * (4.0 + layer), layer * 9.7));
        float spur = noise(vec2(bearing * 13.0, layer * 5.7 + .7));
        float spine = -bandDepth.x + bandDepth.y * (rolling - .5) * .56;
        float across = (p.y - spine) / bandDepth.y;
        float width = 1.0 - smoothstep(.03, .81, abs(across) * (across > 0.0 ? 1.0 : .90));
        float profile = skyline(bearing + (2.0 - layer) * .065);
        float edge = smoothstep(.15, .85, abs(bearing * horizontalFocal));
        float prominence = mix(.23, .85, layer * .5) + edge * (2.0 - layer) * .105;
        float variation = relief == 1 ? .087 : .030;
        float height = profile * prominence + (rolling - .5) * variation + (spur - .5) * variation * .43;
        if (relief == 1) {
          vec2 folds = vec2(p.x * .19 + p.y * .12, p.y * .22);
          float erosion = noise(folds + rolling * .51);
          height += (erosion - .54) * mix(.046, .021, layer * .5)
            + (noise(folds * 2.4 + vec2(0.0, layer)) - .5) * .011;
        } else if (relief == 2) {
          height += .009 + noise(vec2(p.x * .63, layer * 8.0)) * .018;
        } else if (relief == 3) {
          height = profile * prominence * .53 + floor(spur * 5.0) * .007 + .012;
        }
        return max(.0, height * bandDepth.x) * width;
      }

      vec2 traceRidge(vec3 ray, vec3 origin, float groundDistance, int index) {
        vec2 bandDepth = ridgeBand(index);
        float layer = float(index);
        float eyeY = eye + origin.y;
        float nearZ = -bandDepth.x + bandDepth.y;
        float farZ = -bandDepth.x - bandDepth.y;
        float start = max(0.0, (nearZ - origin.z) / ray.z);
        float end = min(groundDistance, (farZ - origin.z) / ray.z);
        float ceiling = (ridgeCeiling * (mix(.23, .85, layer * .5) + (2.0 - layer) * .105) + .09) * bandDepth.x;
        if (start >= end || min(eyeY + ray.y * start, eyeY + ray.y * end) > ceiling) return vec2(groundDistance, 0.0);
        float previous = start;
        float clear = eyeY + previous * ray.y - reliefHeight(origin.xz + ray.xz * previous, bandDepth, layer);
        float closest = clear;
        float closestTravel = start;
        float hit = groundDistance;
        float softRim = bandDepth.x * (.005 + layer * .0016);
        for (int stepIndex=1; stepIndex<=7; stepIndex++) {
          float t = mix(start, end, float(stepIndex) / 7.0);
          float height = reliefHeight(origin.xz + ray.xz * t, bandDepth, layer);
          float above = eyeY + t * ray.y - height;
          if (above < 0.0 && hit >= groundDistance) {
            hit = mix(previous, t, clamp(clear / max(.001, clear - above), 0.0, 1.0));
          }
          if (height > .10 && above < closest) {
            closest = above;
            closestTravel = t;
          }
          if (closest < -softRim) return vec2(hit, 1.0);
          previous = t;
          clear = above;
        }
        float opacity = 1.0 - smoothstep(-softRim, softRim, closest);
        return vec2(min(hit, closestTravel), opacity);
      }

      vec3 atmosphere(vec3 surface, vec3 lowSky, float distance) {
        float density = hour == 0 ? mix(.0030, .0053, cloudCover) : .0034;
        return mix(surface, lowSky, 1.0 - exp(-max(0.0, distance) * density));
      }

      vec3 ridgeSurface(vec2 p, float altitude, int index, vec3 lowSky, float travel) {
        vec2 bandDepth = ridgeBand(index);
        float layer = float(index);
        float along = .5 + p.x * horizontalFocal / bandDepth.x;
        vec3 hillside = band(ridgePalette[0], ridgePalette[1], ridgePalette[2], along);
        if (terrain == 2 && hour > 0) {
          vec3 luminance = vec3(.2126,.7152,.0722);
          float ceiling = max(.001, dot(lowSky,luminance) * .42);
          hillside *= min(1.0, ceiling / max(.001, dot(hillside,luminance)));
          hillside = mix(hillside, lowSky * .24, .14);
        }
        vec2 offset = vec2(.75 + layer * .23, 0.0);
        vec3 normal = normalize(vec3(
          reliefHeight(p - offset, bandDepth, layer) - reliefHeight(p + offset, bandDepth, layer),
          offset.x * 2.0,
          reliefHeight(p - offset.yx, bandDepth, layer) - reliefHeight(p + offset.yx, bandDepth, layer)
        ));
        float slopeLight = dot(normal, normalize(vec3(-.62, .54, .57)));
        float textureScale = relief == 2 ? .72 : .33;
        float mottling = fbm(p * textureScale + vec2(altitude * .25, layer * 7.0));
        float strata = noise(vec2(p.x * .31 + p.y * .10, altitude * 1.9 + p.x * .19));
        float detail = 1.0 - smoothstep(32.0, 140.0, travel);
        float face = .69 + .44 * slopeLight + (mottling - .5) * .54 + (strata - .5) * detail * .36;
        float foothill = (1.0 - smoothstep(1.0, 7.0 + layer * 3.0, altitude)) * (1.0 - layer * .32);
        vec3 base = mix(hillside, hillside * vec3(.58, .88, .74), foothill * (terrain == 2 ? .09 : .70));
        return atmosphere(base * max(.39, face), lowSky, travel);
      }

      vec3 valleyMist(vec3 color, vec3 lowSky, vec3 origin, vec3 ray, float limit, bool water) {
        if (hour != 0 || cloudCover < .30 || !(water || relief == 1)) return color;
        for (int index=0; index<2; index++) {
          float layer = float(index);
          float t = (-59.0 + layer * 29.0 - origin.z) / ray.z;
          if (t <= 0.0 || t >= limit) continue;
          vec3 p = origin + ray * t;
          float wisps = fbm(vec2(p.x * .12 - time * .085, p.y * .58 + layer * 8.0));
          float center = mix(3.1, 1.05, layer);
          float stratum = (p.y + eye - center - (wisps - .5) * 1.9) / (1.20 - layer * .39);
          float density = exp(-stratum * stratum) * smoothstep(.26, .71, wisps) * cloudCover;
          color = mix(color, lowSky, density * (water ? .34 : .23));
        }
        return color;
      }

      vec3 outdoors(vec3 ray, vec3 origin, vec2 sourceUv) {
        float pixelHeight = fwidth(screenUv.y);
        vec3 zenith = layerTone(skyPalette, sourceUv.x, (sourceUv.y - .08) / .17);
        vec3 lowSky = layerTone(skyPalette, sourceUv.x, 2.0);
        vec3 color = zenith;
        vec2 cloudPoint = vec2(atan(ray.x,-ray.z) * 5.0, ray.y * 10.0) + origin.xz * .012 + vec2(-time * .078, time * .010);
        float puff = fbm(cloudPoint + vec2(noise(cloudPoint * .6) * .72, .0));
        float clouds = smoothstep(.61 - cloudCover * .19, .73 - cloudCover * .10, puff);
        clouds *= smoothstep(-.04,.13,ray.y) * smoothstep(.03,.46,cloudCover);
        vec3 vapour = hour == 0 ? mix(zenith, vec3(.91,.93,.95), .31) : zenith * 1.38 + vec3(.001,.004,.010);
        color = mix(color, vapour, clouds * .76);
        if (hour == 2) {
          vec2 stars = vec2(atan(ray.x, -ray.z) * 185.0, ray.y * 230.0);
          float spark = step(.996, hash(floor(stars))) * (1.0 - smoothstep(.02,.23,length(fract(stars)-.5)));
          color += spark * smoothstep(.10,.50,ray.y) * .34;
        }

        bool water = terrain == 1 || terrain == 4 || terrain == 9;
        float distanceToGround = ray.y < 0.0 ? max(.01, eye + origin.y) / -ray.y : 10000.0;
        if (ray.y < 0.0) {
          vec2 point = origin.xz + ray.xz * distanceToGround;
          vec3 localGround = layerTone(groundPalette, sourceUv.x, (sourceUv.y - .65) / .15);
          float blotch = fbm(point * (terrain == 11 ? .42 : .9));
          float grain = mix(noise(point * 7.0), .5, smoothstep(10.0, 46.0, distanceToGround));
          vec3 surface = localGround * (.80 + .28 * blotch + .13 * grain);
          if (terrain == 2) {
            float snowdrift = fbm(point * vec2(.45, 1.3) + vec2(blotch));
            if (hasSnowLight) {
              vec2 offset = point - snowLightPosition;
              vec2 crossAxis = vec2(-snowLightAxis.y, snowLightAxis.x);
              vec2 local = vec2(dot(offset, snowLightAxis), dot(offset, crossAxis)) / snowLightRadius;
              float light = exp(-.52 * dot(local, local));
              localGround = mix(localGround, snowLightColor, smoothstep(.065, .90, light));
            }
            surface = localGround * (.78 + snowdrift * .37 + grain * .13);
            surface += mix(zenith, localGround, .55) * pow(blotch, 2.0) * .07;
          }
          if (terrain == 11 || terrain == 6) {
            float ripple = sin(point.y * (terrain == 11 ? 2.2 : .7) + fbm(point * .33) * 7.0);
            surface *= .92 + .13 * ripple * (1.0 - smoothstep(5.0, 40.0, distanceToGround));
          }
          if (water) {
            float riverCenter = 3.0 * sin(point.y * .09) + 1.2 * sin(point.y * .16);
            float wet = terrain == 9 ? 1.0 - smoothstep(2.7, 3.25, abs(point.x - riverCenter))
              : terrain == 4 ? smoothstep(-.4, 1.1, -point.y + noise(point * .08) * 3.0) : smoothstep(-1.1, .4, -point.y);
            float wavePhase = point.y * 4.8 + point.x * .47 + time * 1.15 + noise(point * .42) * 4.0;
            float wave = sin(wavePhase);
            wave += .36 * sin(point.x * 2.9 + point.y * 6.1 - time * 1.5);
            float reflectionDepth = smoothstep(1.5, 47.0, distanceToGround);
            float footprint = distanceToGround * pixelHeight * (1.0 + .55 / max(.025, -ray.y));
            float resolved = 1.0 - smoothstep(.45, 2.5, footprint * 5.0);
            float gleam = pow(max(0.0, wave * .74), 5.0) * resolved * (1.0 - reflectionDepth * .82);
            vec3 reflection = mix(localGround * .86, lowSky, .08 + blotch * .09) + lowSky * gleam * (hour == 0 ? .47 : .25);
            surface = mix(surface, reflection, wet);
          }
          if (terrain == 10 || terrain == 7) {
            float roadCenter = 1.45 * sin(point.y * .048);
            float across = abs(point.x - roadCenter);
            float inside = 1.0 - smoothstep(2.65, 2.9, across);
            vec3 roadway = localGround * (.83 + grain * .26);
            float stripe = (1.0 - smoothstep(.045,.10,across)) * step(.5,fract(point.y * .19));
            roadway = mix(roadway, vec3(.49,.40,.20), stripe * paved * .72);
            surface = mix(surface, roadway, inside);
          }
          float groundVisible = 1.0 - smoothstep(40.0, 112.0, distanceToGround);
          color = mix(color, mix(surface, lowSky, (1.0 - exp(-distanceToGround * .010)) * (hour == 0 ? .44 : .23)), groundVisible);
        }
        if (ray.z >= -.08) return color;
        float visibleDistance = distanceToGround;
        if (relief != 0) {
          for (int index=2; index>=0; index--) {
            vec2 ridgeHit = traceRidge(ray, origin, distanceToGround, index);
            if (ridgeHit.y <= .001) continue;
            vec3 hit = origin + ray * ridgeHit.x;
            vec3 surface = ridgeSurface(hit.xz, hit.y + eye, index, lowSky, ridgeHit.x);
            color = mix(color, surface, ridgeHit.y);
            visibleDistance = mix(visibleDistance, ridgeHit.x, ridgeHit.y);
          }
        }
        return valleyMist(color, lowSky, origin, ray, visibleDistance, water);
      }

      vec3 interior(vec3 ray, vec3 origin) {
        vec3 distanceToWall = (roomBounds - sign(ray) * origin) / max(abs(ray), vec3(.0001));
        float distanceToSurface = min(distanceToWall.x, min(distanceToWall.y, distanceToWall.z));
        vec3 p = origin + ray * distanceToSurface;
        float floor = step(distanceToWall.y, distanceToSurface + .001) * step(ray.y, 0.0);
        float texture = floor > .5 ? noise(p.xz * vec2(7.0, .8)) : noise(p.xy * 2.8);
        return land * (.56 + .20 * texture + floor * .12) * (.76 + .24 * smoothstep(-2.0, 2.0, p.y)) + sky * .11;
      }

      void main() {
        vec3 color = vec3(0.0);
        if (adaptive) {
          vec4 view = inverseProjection * vec4(screenUv * 2.0 - 1.0, 1.0, 1.0);
          vec3 ray = normalize(mat3(cameraWorld) * view.xyz);
          vec2 sourceUv = .5 + vec2(ray.x * horizontalFocal, -ray.y * verticalFocal) / max(-ray.z, .12);
          ray = normalize(ray + vec3(0.0, horizonDrop, 0.0));
          vec3 origin = cameraWorld[3].xyz / scale;
          color = terrain == 8 ? interior(ray, origin) : outdoors(ray, origin, sourceUv);
        }
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

function readPhotoTone(image) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 24;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, 24, 24);
  const bytes = ctx.getImageData(0, 0, 24, 24).data;
  function average(from, to) {
    const values = [[], [], []];
    for (let y = from; y < to; y++) {
      for (let x = 4; x < 20; x++) {
        const index = (y * 24 + x) * 4;
        for (let i = 0; i < 3; i++) values[i].push(bytes[index + i]);
      }
    }
    const middle = values.map((channel) => channel.sort((a, b) => a - b)[Math.floor(channel.length / 2)] / 255);
    return new THREE.Color().setRGB(...middle, THREE.SRGBColorSpace);
  }
  return { sky: average(1, 7), ground: average(19, 24) };
}

function findVisibleSnowLight(image, focalX, focalY, surfaceLine) {
  const canvas = document.createElement('canvas');
  canvas.width = 72;
  canvas.height = 64;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const samples = [];
  const color = [0, 0, 0];
  const cool = [0, 0, 0];
  let coldCount = 0;
  let mass = 0;
  let right = 0;
  let left = 0;
  let near = 0;
  const position = new THREE.Vector2();
  for (let row = 43; row < 64; row++) {
    for (let column = 0; column < 72; column++) {
      const offset = (row * 72 + column) * 4;
      const [r, g, b] = [data[offset], data[offset + 1], data[offset + 2]].map((value) => value / 255);
      if (b > r + .075) {
        cool[0] += r; cool[1] += g; cool[2] += b;
        coldCount++;
      }
      if (r - b < .085 || r < .34 || r < g * .97) continue;
      const u = (column + .5) / 72;
      const v = (row + .5) / 64;
      const x = (u - .5) / focalX;
      const y = (.5 - v) / focalY;
      const down = -y - ((surfaceLine - .5) / focalY) * Math.hypot(1, x, y);
      const distance = 1.6 / Math.max(.08, down);
      const point = new THREE.Vector2(x * distance, -distance);
      const weight = (r - b - .06) ** 1.5;
      samples.push({ point, weight });
      position.addScaledVector(point, weight);
      color[0] += r * weight; color[1] += g * weight; color[2] += b * weight;
      mass += weight;
      if (u > .91) right++;
      if (u < .09) left++;
      if (v > .91) near++;
    }
  }
  if (samples.length < 56 || coldCount < 85) return null;
  position.divideScalar(mass);
  let xx = 0;
  let zz = 0;
  let xz = 0;
  for (const { point, weight } of samples) {
    const dx = point.x - position.x;
    const dz = point.y - position.y;
    xx += weight * dx * dx / mass;
    zz += weight * dz * dz / mass;
    xz += weight * dx * dz / mass;
  }
  const angle = .5 * Math.atan2(2 * xz, xx - zz);
  const split = Math.hypot(xx - zz, 2 * xz);
  const boost = right >= 7 || left >= 7 || near >= 7 ? 1.25 : 1;
  const radius = [split, -split].map((delta) => Math.min(8, Math.max(.24, 1.75 * Math.sqrt(Math.max(.018, (xx + zz + delta) * .5)) * boost)));
  position.x += ((right >= 7 ? .30 : 0) - (left >= 7 ? .30 : 0)) * Math.max(.4, Math.sqrt(xx));
  position.y += (near >= 7 ? .36 : 0) * Math.max(.4, Math.sqrt(zz));
  return { position: position.toArray(), axis: [Math.cos(angle), Math.sin(angle)], radius,
    color: color.map((channel) => channel / mass), cool: cool.map((channel) => channel / coldCount) };
}

export function applyEnvironment(material, composition, image, { navigation, width, height, focal }) {
  const tone = readPhotoTone(image);
  const { ground = 'earth', hour = 0, relief = 'open' } = composition;
  const type = materials[ground] ?? 0;
  const uniforms = material.uniforms;
  uniforms.terrain.value = type;
  uniforms.hour.value = hour;
  uniforms.paved.value = ground === 'road' ? 1 : 0;
  uniforms.relief.value = ({ mountains: 1, trees: 2, city: 3 })[relief] ?? 0;
  uniforms.cloudCover.value = composition.cloud ?? .28;
  const water = ['lake', 'river', 'sea'].includes(ground);
  const waterline = water ? composition.waterline ?? .60 : ground === 'snow' ? composition.snowline ?? .52 : .52;
  uniforms.horizonDrop.value = (waterline - .5) * height / focal;
  uniforms.horizontalFocal.value = focal / width;
  uniforms.verticalFocal.value = focal / height;
  const light = ground === 'snow' && hour > 0
    ? composition.snowLight ?? findVisibleSnowLight(image, focal / width, focal / height, waterline)
    : null;
  uniforms.hasSnowLight.value = ground === 'snow' && Boolean(light);
  if (light) {
    uniforms.snowLightPosition.value.fromArray(light.position);
    uniforms.snowLightAxis.value.fromArray(light.axis);
    uniforms.snowLightRadius.value.fromArray(light.radius);
    uniforms.snowLightColor.value.setRGB(...light.color, THREE.SRGBColorSpace);
  }
  const ridge = (composition.ridge ?? Array(9).fill(.43)).map((row) => Math.max(.025, (waterline - row) * height / focal));
  uniforms.ridge.value.set(ridge);
  uniforms.ridgeCeiling.value = Math.max(...ridge);
  uniforms.scale.value = Math.max(.5, navigation.ground?.height / 1.6 || navigation.forward * .18);
  if (composition.skyColor) tone.sky.setRGB(...composition.skyColor, THREE.SRGBColorSpace);
  if (composition.groundColor) tone.ground.setRGB(...composition.groundColor, THREE.SRGBColorSpace);
  uniforms.sky.value.copy(tone.sky);
  uniforms.land.value.copy(tone.ground);

  function setPalette(buffer, measured, fallback) {
    const color = new THREE.Color();
    for (let index = 0; index < buffer.length / 3; index++) {
      if (measured?.[index]) color.setRGB(...measured[index], THREE.SRGBColorSpace);
      else color.copy(fallback);
      color.toArray(buffer, index * 3);
    }
  }

  setPalette(uniforms.skyPalette.value, composition.skyPalette, tone.sky);
  const cool = light?.cool && new THREE.Color().setRGB(...light.cool, THREE.SRGBColorSpace);
  setPalette(uniforms.groundPalette.value, cool ? null : composition.groundPalette, cool || tone.ground);
  setPalette(uniforms.ridgePalette.value, composition.ridgePalette, tone.ground.clone().multiplyScalar(hour === 0 ? .69 : .24));
  return Boolean(light);
}
