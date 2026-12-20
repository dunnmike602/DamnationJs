// Remove camera translation from the dome so it follows exterior and cockpit
// cameras even when those cameras are repositioned late in the frame.
export const SKY_VERTEX = `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = clip.xyww;
  }
`;

export const SKY_FRAGMENT = `
  varying vec3 vDir;
  uniform vec3 zenithColor, upperColor, horizonColor, groundColor, afterglowColor;
  uniform vec3 sunColor, moonColor, sunDirection, moonDirection;
  uniform vec3 dustHighColor, dustLowColor;
  uniform vec3 auroraViolet, auroraMagenta, auroraBlue, auroraTurquoise;
  uniform float sunRadius, sunHalo, sunGlow, moonRadius, moonHalo, moonGlow, moonPhase;
  uniform float starGlow, starDensity, starRotation, twilight;
  uniform float dustDensity, dustTime, auroraGlow, auroraTime, filamentIntensity;

  const float TAU = 6.28318530718;

  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 w = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), w.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), w.x), w.y);
  }

  float stars(float azimuth, float height, float aa) {
    vec2 grid = vec2((azimuth / TAU + starRotation) * 192.0, height * 45.0);
    vec2 cell = floor(grid);
    cell.x = mod(cell.x, 192.0);
    float seed = hash(cell);
    vec2 center = 0.26 + 0.48 * vec2(hash(cell + 17.1), hash(cell - 46.7));
    float strength = hash(cell + 89.2);
    float radius = mix(0.032, 0.11, strength * strength);
    float dist = length(fract(grid) - center);
    float spot = 1.0 - smoothstep(max(0.0, radius - aa), radius + aa, dist);
    return step(1.0 - starDensity, seed) * spot * mix(0.11, 0.95, strength * strength)
      * smoothstep(0.035, 0.24, height) * (1.0 - smoothstep(0.91, 1.0, height));
  }

  // Two planar dust strata. Their projections and wind rates differ, so gaps
  // in one layer can reveal dust or a celestial body behind the other.
  vec3 dust(vec3 dir, float sunward, vec3 color) {
    vec2 pale = dir.xz * (2.5 / (0.32 + max(0.0, dir.y)))
      + vec2(0.028, -0.011) * dustTime;
    pale = vec2(pale.x + pale.y * 0.53, pale.y * 1.8);
    float fine = noise(pale * 4.12 + 11.2);
    float wisps = 0.62 * noise(pale) + 0.25 * noise(pale * 1.97 - 7.3) + 0.13 * fine;
    vec2 dark = dir.xz * (1.55 / (0.23 + max(0.0, dir.y)))
      + vec2(0.053, 0.014) * dustTime;
    dark = vec2(dark.x - dark.y * 0.36, dark.y * 1.44);
    float banks = 0.76 * noise(dark + 18.6) + 0.24 * noise(dark * 2.62 - 9.2);
    float above = smoothstep(-0.02, 0.12, dir.y);
    float lowSky = 1.0 - smoothstep(0.10, 0.84, dir.y);
    float highCover = smoothstep(0.32, 0.7, wisps) * above * (0.45 + 0.27 * lowSky);
    float lowCover = smoothstep(0.40, 0.68, banks + 0.065 * lowSky)
      * above * mix(0.37, 0.94, lowSky);
    vec3 highTint = dustHighColor * (0.57 + wisps * 0.60) + afterglowColor * sunward * 0.22;
    vec3 lowTint = dustLowColor * (0.43 + fine * 0.27) + afterglowColor * sunward * 0.10;
    color = mix(color, highTint, min(0.9, highCover * dustDensity));
    return mix(color, lowTint, min(0.96, lowCover * dustDensity));
  }

  vec3 ribbon(float angle, float height, float phase, float altitude) {
    float t = auroraTime * 0.19;
    float wave = 0.10 * sin(angle * 2.0 + phase + t * 0.35)
      + 0.043 * sin(angle * 5.0 - t + phase) + 0.015 * sin(angle * 11.0 + t + phase);
    float edge = altitude + wave;
    float across = height - edge;
    float fold = sin(angle * 21.0 + 1.7 * sin(angle * 6.0 + t) + phase - t * 0.85);
    float ray = 0.54 + 0.30 * fold + 0.16 * sin(angle * 65.0 + fold * 1.9 + t);
    float curtainHeight = 0.12 + 0.18 * ray + 0.05 * sin(angle * 7.0 + t * 0.5);
    float curtain = smoothstep(-0.032, 0.018, across)
      * (1.0 - smoothstep(0.005, curtainHeight, across));
    float arc = (1.0 - smoothstep(0.003, 0.038, abs(across))) * (0.35 + 0.65 * ray);
    float filamentOffset = 0.055 + 0.027 * sin(angle * 9.0 - t + phase);
    float filament = (1.0 - smoothstep(0.001, 0.009, abs(across + filamentOffset)))
      * smoothstep(0.0, 0.8, sin(angle * 8.0 + phase - t));
    float visibility = smoothstep(-0.64, 0.62, cos(angle + phase))
      * (0.56 + 0.44 * sin(angle * 3.0 - t * 0.62 + phase));
    float cool = smoothstep(-0.3, 0.92, sin(angle * 3.0 + phase + t * 0.36));
    vec3 bottom = mix(auroraViolet, auroraTurquoise, cool * cool);
    vec3 top = mix(auroraMagenta, auroraBlue, cool);
    vec3 glow = mix(bottom, top, smoothstep(0.0, 0.22, across));
    return visibility * (glow * curtain * (0.17 + 0.55 * ray)
      + bottom * arc * 0.45 + top * filament * filamentIntensity);
  }

  void main() {
    vec3 dir = normalize(vDir);
    float height = dir.y;
    float azimuth = atan(dir.z, dir.x);
    float aa = clamp(length(fwidth(dir)) * 28.0, 0.026, 0.13);
    vec3 color = mix(groundColor, horizonColor, smoothstep(-0.27, 0.0, height));
    color = mix(color, upperColor, smoothstep(0.005, 0.47, height));
    color = mix(color, zenithColor, smoothstep(0.24, 0.99, height));
    float sunward = pow(max(0.0, dot(dir, sunDirection)), 5.0) * twilight;
    color += afterglowColor * sunward * (1.0 - smoothstep(-0.025, 0.21, abs(height))) * 0.49;

    // Soft, finite discs and scattering halos sit behind both dust strata.
    float sunDist = distance(dir, sunDirection);
    float sunDisc = 1.0 - smoothstep(sunRadius * 0.82, sunRadius, sunDist);
    float sunMist = exp(-sunDist / sunHalo);
    color += sunColor * sunGlow * (sunDisc * 0.92 + sunMist * 0.63);
    float moonDist = distance(dir, moonDirection);
    float moonDisc = 1.0 - smoothstep(moonRadius * 0.93, moonRadius, moonDist);
    float moonMist = exp(-moonDist / moonHalo);
    color += moonColor * moonGlow * moonMist * 0.25;
    color += vec3(0.64, 0.61, 0.79) * starGlow * (1.0 - moonDisc)
      * stars(azimuth, height, aa);
    if (moonDisc > 0.0) {
      vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), moonDirection));
      vec2 uv = vec2(dot(dir, right), dot(dir, cross(moonDirection, right))) / moonRadius;
      vec3 normal = vec3(uv, sqrt(max(0.0, 1.0 - dot(uv, uv))));
      vec3 litDirection = normalize(vec3(-1.0, 0.36, moonPhase * 2.0 - 1.0));
      float phase = smoothstep(-0.075, 0.22, dot(normal, litDirection));
      float marks = mix(0.65, 1.0, noise(uv * 4.3 + 5.7));
      color = mix(color, moonColor * (0.095 + 0.95 * phase) * marks, moonDisc * moonGlow);
    }

    if (height > 0.08 && auroraGlow > 0.001) {
      vec3 curtains = ribbon(azimuth, height, 0.85, 0.44)
        + 0.52 * ribbon(azimuth, height, -2.05, 0.57);
      // Faint isolated motes drift with the curtains; no point lights or geometry.
      float drift = sin(auroraTime * 0.12 + azimuth * 3.0);
      float motes = stars(azimuth + 0.004 * drift, height + 0.009 * drift, aa)
        * smoothstep(0.32, 0.53, height) * (1.0 - smoothstep(0.62, 0.8, height));
      color += auroraGlow * (curtains + auroraViolet * motes * 0.12);
    }

    color = dust(dir, sunward, color);
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
