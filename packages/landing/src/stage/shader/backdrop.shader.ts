import { STUDIO_SHADER } from './studio.shader';

export const BACKDROP_VERTEX = `
out vec2 vPoint;

void main() {
    vPoint = position.xy;
    gl_Position = vec4(position.xy, 1.0, 1.0);
}
` as const;

export const BACKDROP_FRAGMENT = `
in vec2 vPoint;
out vec4 outColor;
${STUDIO_SHADER}
uniform vec3 uInk;
uniform vec3 uGlow;
uniform vec3 uHaze;
uniform vec3 uFocus;
uniform float uAspect;
uniform float uTime;
uniform float uSmoke;

float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
    vec2 p = vec2(vPoint.x * uAspect, vPoint.y);
    vec2 c = p - vec2(uFocus.x * uAspect, uFocus.y);
    float far = length(c) / uFocus.z;
    float drift = noise(p * 1.3 + vec2(uTime * 0.05, -uTime * 0.08));
    float veil = noise(p * 2.4 + vec2(drift * 2.2, -uTime * 0.11) + 7.0);
    vec3 color = uInk;
    color += uGlow * exp(-far * far * 1.5) * 0.5;
    color += uHaze * exp(-pow(length(c * vec2(0.55, 1.0) + vec2(0.35, -0.5)) / uFocus.z, 2.0) * 0.9) * 0.22;
    float plume = exp(-pow((c.x - 0.12 - (drift - 0.5) * 1.1) / (0.16 + 0.42 * max(c.y + 0.25, 0.0)), 2.0)) * smoothstep(-0.1, 0.6, c.y);
    color += (uGlow * 0.8 + uHaze * 0.5) * plume * veil * veil * uSmoke;
    color *= 0.85 + 0.45 * veil * drift;
    color *= 1.0 - 0.35 * smoothstep(0.5, 1.5, length(vPoint));
    outColor = vec4(develop(color, gl_FragCoord.xy), 1.0);
}
` as const;
