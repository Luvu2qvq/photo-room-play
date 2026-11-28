import * as THREE from 'three';
import { dyno } from '@sparkjsdev/spark';

export function photoMaterial(progress) {
  const material = new THREE.MeshBasicMaterial({ color: 0x5f4b39, transparent: true, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.dissolve = progress;
    shader.vertexShader = `varying vec2 vPhotoUv;\n${shader.vertexShader}`.replace(
      '#include <uv_vertex>', '#include <uv_vertex>\nvPhotoUv = uv;',
    );
    shader.fragmentShader = `
      varying vec2 vPhotoUv;
      uniform float dissolve;
      ${shader.fragmentShader}
    `.replace('#include <alphatest_fragment>', `
      if (dissolve > 0.0) {
        vec2 border = min(vPhotoUv, 1.0 - vPhotoUv);
        vec2 grain = floor(vPhotoUv * vec2(235.0, 181.0));
        float ragged = fract(sin(dot(grain, vec2(41.53, 67.19))) * 43758.54);
        float edge = min(border.x, border.y) + .088 * (ragged - .5);
        float front = mix(-.045, .55, dissolve);
        float remaining = smoothstep(front - .008, front + .055, edge);
        diffuseColor.a *= remaining;
        if (diffuseColor.a < .01) discard;
      }
      #include <alphatest_fragment>
    `);
  };
  return material;
}

export function dustMaterial(pixelRatio) {
  return new THREE.ShaderMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    uniforms: { pixelRatio: { value: pixelRatio } },
    vertexShader: `
      uniform float pixelRatio;
      attribute float aOpacity;
      attribute float aRadius;
      varying vec3 vTint;
      varying float vOpacity;

      void main() {
        vTint = color;
        vOpacity = aOpacity;
        vec4 point = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * point;
        gl_PointSize = clamp(aRadius / max(.35, -point.z) * pixelRatio, 1.0, 12.0);
      }
    `,
    fragmentShader: `
      varying vec3 vTint;
      varying float vOpacity;

      void main() {
        float radius = length(gl_PointCoord - .5) * 2.0;
        float weight = 1.0 - smoothstep(.15, .99, radius);
        if (weight * vOpacity < .01) discard;
        gl_FragColor = vec4(vTint, weight * vOpacity);
        #include <colorspace_fragment>
      }
    `,
  });
}

export function portalMaterial(roomTexture) {
  return new THREE.ShaderMaterial({
    uniforms: {
      roomTexture: { value: roomTexture },
      opening: { value: 0 },
      center: { value: new THREE.Vector2(.5, .5) },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 screenUv;
      void main() {
        screenUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D roomTexture;
      uniform float opening;
      uniform vec2 center;
      varying vec2 screenUv;

      float grain(vec2 cell) {
        return fract(sin(dot(cell, vec2(43.71, 97.31))) * 48153.19);
      }

      float noise(vec2 p) {
        vec2 cell = floor(p);
        vec2 f = smoothstep(0.0, 1.0, fract(p));
        return mix(mix(grain(cell), grain(cell + vec2(1.0, 0.0)), f.x),
                   mix(grain(cell + vec2(0.0, 1.0)), grain(cell + 1.0), f.x), f.y);
      }

      void main() {
        vec2 offset = (screenUv - center) * vec2(1.0, .86);
        float edge = length(offset) + .10 * (noise(screenUv * 10.0) - .5)
          + .072 * (grain(floor(screenUv * vec2(386.0, 241.0))) - .5);
        float front = mix(-.105, 1.02, opening);
        float roomAlpha = smoothstep(front - .048, front + .078, edge);
        vec3 color = texture2D(roomTexture, screenUv).rgb;
        gl_FragColor = vec4(color, roomAlpha);
        #include <colorspace_fragment>
      }
    `,
  });
}

export function featherScene({ width, height, focal }) {
  const type = { gsplat: dyno.Gsplat };
  const projection = dyno.dynoConst('vec2', new THREE.Vector2(2 * focal / width, 2 * focal / height));
  return dyno.dynoBlock(type, type, ({ gsplat }) => new dyno.Dyno({
    inTypes: { ...type, projection: 'vec2' },
    outTypes: type,
    inputs: { gsplat, projection },
    statements: ({ inputs, outputs }) => [
      `${outputs.gsplat} = ${inputs.gsplat};`,
      '{',
      `  vec3 center = ${inputs.gsplat}.center;`,
      `  vec2 uv = center.xy * ${inputs.projection} / max(center.z, .001);`,
      `  float grain = fract(sin(float(${inputs.gsplat}.index % 4093) * 29.173) * 9439.57);`,
      '  float edge = max(abs(uv.x), abs(uv.y));',
      `  vec3 scales = ${inputs.gsplat}.scales;`,
      '  float span = max(scales.x,max(scales.y,scales.z));',
      `  float rimCap = max(center.z,.001) * .020 / max(${inputs.projection}.x,${inputs.projection}.y);`,
      '  float shrink = mix(1.0,min(1.0,rimCap / max(span,.0001)),smoothstep(.78,.97,edge));',
      '  float feather = 1.0 - smoothstep(.87, 1.015, edge + .036 * (grain - .5));',
      '  float dust = smoothstep(.93, 1.04, edge) * (1.0 - smoothstep(1.06, 1.15, edge)) * step(.975, grain);',
      `  ${outputs.gsplat}.rgba.a *= max(feather, dust * .42);`,
      `  ${outputs.gsplat}.center.xy *= 1.0 + dust * .026;`,
      `  ${outputs.gsplat}.scales *= shrink * (1.0 - dust * .48);`,
      '  float top = smoothstep(.83, .98, -uv.y);',
      '  float sides = smoothstep(.83, .98, abs(uv.x)) * (1.0 - smoothstep(.62, .86, uv.y));',
      '  float forwardRim = max(top, sides);',
      '  if (dust > 0.0 && forwardRim > 0.0) {',
      `    float spread = fract(sin(float(${inputs.gsplat}.index % 8191) * 15.371) * 7563.15);`,
      `    float lift = fract(sin(float(${inputs.gsplat}.index % 12289) * 21.713) * 3351.73);`,
      '    vec2 outward = normalize(vec2(sign(uv.x) * sides, -top));',
      '    vec2 tangent = vec2(-outward.y, outward.x);',
      '    float towardViewer = mix(.16, .63, lift) * forwardRim;',
      `    ${outputs.gsplat}.center *= 1.0 - towardViewer;`,
      '    vec2 spreadUv = outward * (spread - .64) * .13 + tangent * (lift - .5) * .12;',
      `    ${outputs.gsplat}.center.xy += spreadUv * ${outputs.gsplat}.center.z * forwardRim / ${inputs.projection};`,
      `    ${outputs.gsplat}.scales *= mix(1.0, .50, towardViewer);`,
      '  }',
      '}',
    ],
  }).outputs);
}
