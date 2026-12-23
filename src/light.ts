import * as THREE from 'three';

// How light behaves here, changed in three's own shaders before any of them is built:
// a flame has a size, so its shadows are sharp where things touch and soft further on;
// and walls give light back, from where the flame is now.

const chunk = THREE.ShaderChunk as Record<string, string>;

const disc = /* glsl */ `
  vec2 lpDisc(int i, int n, float phi){ float r = sqrt((float(i) + .5) / float(n)), a = float(i) * 2.39996323 + phi; return r * vec2(cos(a), sin(a)); }
  float lpNoise(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }`;

const flat = /* glsl */ `${disc}
  float getShadow(sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord){
    shadowCoord.xyz /= shadowCoord.w;
    shadowCoord.z += shadowBias;
    if (shadowCoord.x < 0. || shadowCoord.x > 1. || shadowCoord.y < 0. || shadowCoord.y > 1. || shadowCoord.z > 1.) return 1.;
    float phi = lpNoise(gl_FragCoord.xy) * 6.2831853, s = 0.;
    for (int i = 0; i < 9; i++) s += step(shadowCoord.z, texture2D(shadowMap, shadowCoord.xy + lpDisc(i, 9, phi) * 2.2 / shadowMapSize).r);
    return mix(1., s / 9., shadowIntensity); }`;

const round = /* glsl */ `
  float lpFar(samplerCube m, vec3 d, float n, float f){ vec3 a = abs(d); float z = n * f / (f - textureCube(m, d).r * (f - n)); return z * length(d) / max(max(a.x, a.y), a.z); }
  float getPointShadow(samplerCube shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float n, float f){
    vec3 l = shadowCoord.xyz; float far = length(l);
    if (far > f || far < n) return 1.;
    vec3 d = l / far, t = normalize(cross(d, abs(d.x) > abs(d.z) ? vec3(0., 1., 0.) : vec3(1., 0., 0.))), b = cross(d, t);
    float phi = lpNoise(gl_FragCoord.xy) * 6.2831853, edge = far * .988 - .006;
    #ifdef EYE
      // An eye always finds some light, even under its lid.
      edge -= .014; shadowIntensity *= .72;
    #endif
    #ifdef HAIR
      // One strand is thinner than the edge of any shadow: a few samples do.
      float few = 0.;
      for (int i = 0; i < 4; i++) { vec2 o = lpDisc(i, 4, phi) * .012; few += step(edge - far * .008, lpFar(shadowMap, d + t * o.x + b * o.y, n, f)); }
      return mix(1., few * .25, shadowIntensity);
    #else
    float sum = 0., hits = 0.;
    for (int i = 0; i < 10; i++) { vec2 o = lpDisc(i, 10, phi) * .05; float z = lpFar(shadowMap, d + t * o.x + b * o.y, n, f); if (z < edge) { sum += z; hits += 1.; } }
    if (hits < .5) return 1.;
    if (hits > 9.5) return 1. - shadowIntensity;
    float wide = clamp(.016 * (hits / sum - 1. / far), 1.3 / shadowMapSize.x, .07), s = 0.;
    for (int i = 0; i < 18; i++) { vec2 o = lpDisc(i, 18, phi + 1.7) * wide; s += step(edge - far * wide * .35, lpFar(shadowMap, d + t * o.x + b * o.y, n, f)); }
    return mix(1., s / 18., shadowIntensity);
    #endif
  }`;

/** Swaps one function of a shader, from its name to its closing bracket. */
const swap = (s: string, start: string, by: string): string => {
  const a = s.lastIndexOf(start);
  if (a < 0) throw new Error(`three's shader has changed: ${start}`);
  let i = s.indexOf('{', a), depth = 0;
  do { if (s[i] === '{') depth++; else if (s[i] === '}') depth--; i++; } while (depth);
  return s.slice(0, a) + by + s.slice(i);
};

chunk.shadowmap_pars_fragment = swap(
  swap(chunk.shadowmap_pars_fragment!, 'float getShadow( sampler2D shadowMap', flat),
  'float getPointShadow( samplerCube shadowMap', round);

// Each wall is seen as one patch of light, centred where the flame is nearest and as wide as the flame is far.
chunk.lights_fragment_maps += /* glsl */ `
#if defined( STANDARD ) && defined( RE_IndirectDiffuse ) && NUM_POINT_LIGHTS > 0
  { vec3 wp = cameraPosition - vViewPosition * mat3(viewMatrix), wn = normalize(geometryNormal * mat3(viewMatrix));
    bool barn = cameraPosition.x < -20.;
    vec3 lo = barn ? vec3(-43.1, 0., -5.) : vec3(-2.6, 0., -3.1), hi = barn ? vec3(-36.9, 3.1, 5.) : vec3(2.6, 2.45, 3.1);
    vec3 over = max(max(lo - wp, wp - hi), 0.);
    float inside = exp(-3. * (over.x + over.y + over.z));
    vec3 q = clamp(wp, lo, hi), back = vec3(0.);
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
      vec3 c = pointLights[i].color;
      if (c.r < .001) continue;
      #ifndef HAIR
      if (i > 1)
      #endif
      {
        // For hair, and from the weaker lights, the whole room is one soft light.
        vec3 away = cameraPosition + pointLights[i].position * mat3(viewMatrix) - wp;
        back += c * vec3(.34, .2, .12) * (.7 + .3 * wn.y) * .62 / (dot(away, away) * .6 + 1.4) + c * vec3(.014, .008, .005);
        continue;
      }
      vec3 p = clamp(cameraPosition + (pointLights[i].position) * mat3(viewMatrix), lo + .02, hi - .02);
      for (int k = 0; k < 6; k++) {
        vec3 axis = k < 2 ? vec3(1., 0., 0.) : k < 4 ? vec3(0., 1., 0.) : vec3(0., 0., 1.);
        bool low = k == 0 || k == 2 || k == 4;
        vec3 wall = low ? lo : hi, inward = low ? axis : -axis;
        vec3 on = mix(p, wall, axis);
        float h = max(.12, dot(abs(p - wall), axis));
        vec3 to = on + inward * .05 - q; float d2 = dot(to, to); to /= sqrt(d2 + 1e-4);
        float open = h / sqrt(d2 + h * h);
        float face = max(0., mix(dot(wn, to), .5 + .5 * dot(wn, -inward), .35 + .4 * open));
        float leave = mix(max(0., dot(-to, inward)), 1., .25);
        vec3 tint = k == 2 ? vec3(.26, .15, .085) : k == 3 ? vec3(.2, .13, .08) : vec3(.34, .2, .12);
        back += c * tint * face * leave / (d2 + h * h + .1);
      }
      back += c * vec3(.014, .008, .005);
    }
    irradiance += back * inside * BOUNCE; }
#endif`;
chunk.common = `#define BOUNCE 1.05\n${chunk.common}`;
