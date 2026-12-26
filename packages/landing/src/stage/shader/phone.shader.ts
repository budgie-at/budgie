import { STUDIO_SHADER } from './studio.shader';

export const PHONE_VERTEX = `
out vec3 vNormal;
out vec3 vWorld;
out vec2 vUv;
out float vBack;
out float vMelt;
out vec2 vAcross;

uniform vec4 uSqueeze;

void main() {
    float open = smoothstep(-1.1, 0.12, position.y);
    float narrow = mix(1.0, mix(0.22, 1.0, pow(open, 2.3)), uSqueeze.x);
    float thick = mix(1.0, mix(2.2, 1.0, pow(open, 0.7)), uSqueeze.x);
    float dome = mix(1.0, sqrt(max(0.0, 1.0 - pow(clamp((position.y - 0.3) / 0.78, 0.0, 1.0), 2.4))), smoothstep(0.3, 1.3, uSqueeze.z));
    vec3 place = vec3(position.x * narrow * dome, position.y, (position.z + 0.037) * thick * dome - 0.037);
    place.x += uSqueeze.y * open * (1.0 - open) * 4.0;
    vAcross = vec2(position.x / 0.52, position.y);
    vMelt = smoothstep(uSqueeze.z + 0.34, uSqueeze.z - 0.34, position.y);
    vec4 world = modelMatrix * vec4(place, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vWorld = world.xyz;
    vUv = uv;
    vBack = -normal.z;
    gl_Position = projectionMatrix * viewMatrix * world;
}
` as const;

const MELT = `
in float vMelt;
in vec2 vAcross;
uniform float uTime;
uniform vec4 uSqueeze;

vec3 bounce(float reach) {
    return vec3(1.0, 0.52, 0.12) * uSqueeze.w * exp(-(vAcross.y + 1.06) * reach);
}

vec3 melt(vec3 color, vec3 n, vec3 v, vec2 pixel) {
    float wave = sin(vAcross.x * 7.0 + uTime * 0.9) * 0.05 + sin(vAcross.x * 17.0 - uTime * 1.3) * 0.022;
    float height = vMelt + wave * step(0.001, vMelt);
    float flow = sin(height * 15.0 - uTime * 2.1 + vAcross.x * 2.4);
    vec3 round = normalize(n + vec3(vAcross.x * 2.5 + flow * 0.12, mix(0.62, 0.2, smoothstep(0.3, 0.9, height)) + flow * 0.2, 0.0));
    vec3 r = reflect(v, round);
    vec3 gold = (studio(r, 0.045) * 0.7 + studio(normalize(mix(r, round, 0.3)), 0.46) * 0.55) * vec3(1.0, 0.54, 0.13) + vec3(1.0, 0.42, 0.08) * 0.05;
    float heat = exp(-abs(height - 0.3) * 11.0) * smoothstep(0.0, 0.05, vMelt);
    color *= 1.0 - 0.94 * smoothstep(0.02, 0.22, height);
    return mix(color, develop(gold, pixel), smoothstep(0.29, 0.32, height)) + vec3(1.0, 0.62, 0.22) * heat * 0.55;
}
` as const;

export const PHONE_BODY_FRAGMENT = `
in vec3 vNormal;
in vec3 vWorld;
in vec2 vUv;
in float vBack;
out vec4 outColor;
${STUDIO_SHADER}
${MELT}

float ring(vec2 center, float radius, float width) {
    float gap = abs(length(vUv - center) - radius) - width;
    return smoothstep(0.004, -0.004, gap) * step(0.9, vBack);
}

void main() {
    if (vMelt > 0.0 && vBack < -0.99) {
        discard;
    }
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vWorld - cameraPosition);
    float edge = pow(1.0 - abs(dot(n, v)), 5.0);
    vec2 lens = vec2(0.3, 0.9);
    float glass = max(max(ring(lens, 0.0, 0.078), ring(lens - vec2(0.0, 0.21), 0.0, 0.078)), ring(lens - vec2(0.19, 0.105), 0.0, 0.078));
    float rim = max(max(ring(lens, 0.084, 0.008), ring(lens - vec2(0.0, 0.21), 0.084, 0.008)), ring(lens - vec2(0.19, 0.105), 0.084, 0.008));
    float coin = ring(vec2(0.0), 0.15, 0.052);
    float side = 1.0 - abs(vBack);
    vec3 tint = mix(mix(vec3(0.2, 0.19, 0.2), vec3(1.0, 0.86, 0.72), side), vec3(0.6), max(edge * 0.1, rim));
    tint = mix(tint, vec3(1.0, 0.66, 0.22) * 1.6, coin);
    vec3 color = (studio(reflect(v, n), 0.3) * 0.85 + bounce(1.6) * 1.2) * tint * (1.0 - 0.85 * glass) + mix(uRim, uKey, 0.45) * edge * 0.6 + vec3(1.0, 0.6, 0.16) * coin * 0.32 + vec3(0.12) * rim;
    outColor = vec4(melt(develop(color, gl_FragCoord.xy), n, v, gl_FragCoord.xy), 1.0);
}
` as const;

export const PHONE_SCREEN_FRAGMENT = `
in vec3 vNormal;
in vec3 vWorld;
in vec2 vUv;
out vec4 outColor;
${STUDIO_SHADER}
${MELT}
uniform sampler2D uScreen;
uniform sampler2D uNext;
uniform float uSwap;

void main() {
    vec2 at = vec2(vUv.x, 1.0 - vUv.y);
    float line = uSwap * 1.04 - 0.02;
    float wipe = smoothstep(line - 0.004, line + 0.004, vUv.y);
    vec4 pixel = mix(texture(uNext, at), texture(uScreen, at), wipe);
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vWorld - cameraPosition);
    float edge = 0.04 + 0.2 * pow(1.0 - abs(dot(n, v)), 5.0);
    float sheen = smoothstep(0.5, 0.0, abs(vAcross.x * 0.55 + vAcross.y * 0.42 - 0.62)) * 0.055;
    vec3 shine = develop(studio(reflect(v, n), 0.05) * edge * 0.6 + uKey * sheen * sheen * 6.0 + bounce(9.0) * 0.1, gl_FragCoord.xy);
    float glow = exp(-abs(vUv.y - line) * 46.0) * step(0.001, uSwap) * step(uSwap, 0.999);
    vec3 lit = pow(pixel.rgb, vec3(0.84));
    vec3 color = lit + shine * (1.0 - lit) + vec3(1.0, 0.68, 0.3) * glow * 0.8;
    outColor = vec4(melt(color, n, v, gl_FragCoord.xy), smoothstep(0.1, 0.9, pixel.a));
}
` as const;
