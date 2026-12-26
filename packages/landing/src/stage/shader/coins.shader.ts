import { STUDIO_SHADER } from './studio.shader';

export const COINS_VERTEX = `
precision highp sampler2D;
uniform sampler2D uPlaces;
uniform sampler2D uTurns;
uniform mat4 uFromPose;
uniform mat4 uToPose;
uniform vec4 uFromSpin;
uniform vec4 uToSpin;
uniform vec2 uRows;
uniform vec4 uFlow;
uniform vec4 uPath;
uniform float uCount;
uniform vec4 uClear;
uniform vec2 uTint;
uniform vec3 uPointer;
uniform float uTime;
uniform float uMix;
uniform float uPuff;
uniform vec3 uPalette[5];
in float aKind;
out vec3 vNormal;
out vec3 vView;
out vec3 vColor;
out float vGlow;

const float PI = 3.14159265;
const float HOOP = 1.5;

vec4 spin(vec3 axis, float angle) {
    return vec4(axis * sin(angle * 0.5), cos(angle * 0.5));
}

vec3 turn(vec4 q, vec3 v) {
    return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

vec4 chain(vec4 a, vec4 b) {
    return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz));
}

vec4 ribbon(vec4 seed) {
    float s = fract(seed.x + uTime * 0.024);
    float curl = 9.0 * s + 0.6;
    float spread = 0.008 + 0.3 * s * s;
    vec3 center = vec3(0.26 - 1.22 * pow(s, 1.3), 0.64 + 0.18 * smoothstep(0.0, 0.14, s) + 0.12 * sin(s * 3.6) + 0.74 * s * s, -0.04) + vec3(0.0, sin(curl), cos(curl)) * (0.03 + 0.17 * s);
    vec3 loose = (seed.yzw - 0.5) * 2.0;
    float size = smoothstep(0.03, 0.2, s) * smoothstep(1.0, 0.6, s) * mix(0.03, 0.08, seed.w * seed.y);
    return vec4(center + loose * abs(loose) * spread, size * step(fract(seed.z * 17.0), uFlow.x));
}

vec4 funnel(vec4 seed) {
    float s = 1.0 - fract(seed.x + uTime * 0.05);
    float angle = 1.4 + 14.0 * pow(s, 0.7) + uTime * 0.2;
    float radius = 0.02 + 0.44 * pow(s, 1.4);
    vec3 center = vec3(0.26 + cos(angle) * radius, 0.62 + 0.92 * s, sin(angle) * radius);
    vec3 loose = (seed.yzw - 0.5) * 2.0;
    float size = smoothstep(0.0, 0.1, s) * smoothstep(1.0, 0.62, s) * mix(0.026, 0.066, seed.w * seed.y);
    return vec4(center + loose * abs(loose) * (0.01 + 0.07 * s), size * step(fract(seed.z * 17.0), uFlow.w));
}

vec3 bend(vec3 a, vec3 b, vec3 c, vec3 d, float t) {
    float s = 1.0 - t;
    return a * s * s * s + b * 3.0 * s * s * t + c * 3.0 * s * t * t + d * t * t * t;
}

vec4 stream(vec4 seed) {
    float s = fract(seed.x + uTime * 0.045);
    float along = min(s / 0.88, 1.0);
    float strand = floor(seed.y * 3.0);
    vec3 origin = strand < 0.5 ? vec3(-3.2, 1.35, -2.2) : strand < 1.5 ? vec3(3.4, 1.5, -1.6) : vec3(1.6, 1.9, -5.4);
    vec3 hoop = vec3(0.0, HOOP, 0.0);
    vec3 place = bend(origin, origin * vec3(0.45, 1.0, 0.1) + vec3(0.0, 0.0, 0.7), hoop + vec3(0.0, 0.62, 0.0), hoop, along);
    vec3 loose = (vec3(seed.z, seed.w, fract(seed.z * 13.0)) - 0.5) * 2.0;
    place += loose * mix(0.3, 0.035, smoothstep(0.1, 0.95, along));
    place.y -= max(s - 0.88, 0.0) * 4.0;
    float size = mix(0.03 + 0.07 * seed.w * seed.z, 0.03, smoothstep(0.3, 0.95, along)) * smoothstep(0.0, 0.06, s);
    return vec4(place, size * step(fract(seed.w * 23.0), 0.42));
}

vec4 placeOf(float row, vec4 seed, vec4 stored) {
    return row < 0.5 ? ribbon(seed) : row > 6.5 ? funnel(seed) : abs(row - 3.0) < 0.5 ? stream(seed) : stored;
}

void main() {
    int id = gl_InstanceID;
    vec4 seed = texelFetch(uPlaces, ivec2(id, 0), 0);
    vec4 from = texelFetch(uPlaces, ivec2(id, int(uRows.x)), 0);
    vec4 to = texelFetch(uPlaces, ivec2(id, int(uRows.y)), 0);
    vec4 fromTurn = texelFetch(uTurns, ivec2(id, int(uRows.x)), 0);
    vec4 toTurn = texelFetch(uTurns, ivec2(id, int(uRows.y)), 0);

    from = placeOf(uRows.x, seed, from);
    to = placeOf(uRows.y, seed, to);

    float whirls = step(uPath.w, 0.5);
    float order = float(id) / uCount;
    float turnOf = uPath.w < 1.5 ? seed.x : uPath.w < 2.5 ? clamp((to.y + 0.8) / 1.7, 0.0, 1.0) : uPath.w < 3.5 ? aKind * 0.2 : order;
    float span = whirls > 0.5 ? 0.5 : uPath.w < 1.5 ? 0.6 : uPath.w > 2.5 && uPath.w < 3.5 ? 0.42 : 0.36;
    float late = turnOf * (1.0 - span);
    float t = smoothstep(late, late + span, uMix);
    float air = sin(PI * t) * step(0.5, abs(uRows.x - uRows.y));
    vec3 a = (uFromPose * vec4(from.xyz, 1.0)).xyz;
    vec3 b = to.w > 0.0 ? (uToPose * vec4(to.xyz, 1.0)).xyz : to.xyz;
    vec3 place = bend(a, a + vec3(0.0, uPath.x, 0.0), b + vec3(0.0, uPath.y, 0.0) + normalize(b + 0.001) * uPath.z, b, t);
    float scatter = mix(0.02, 1.0, whirls);
    place = mix(place, mix(a, b, t), whirls);
    float whirl = whirls * air * (1.1 + seed.y * 1.4);
    place.xz = mat2(cos(whirl), -sin(whirl), sin(whirl), cos(whirl)) * place.xz;
    place.xz += normalize(place.xz + 0.001) * air * whirls * (0.45 + 0.7 * seed.z);
    place += (seed.yzw - 0.5) * air * scatter * vec3(0.7, 2.6, 0.7);

    vec2 aside = place.xy - uClear.xy;
    float core = length(aside) + 0.0001;
    float front = smoothstep(-0.5, 0.0, place.z);
    place.xy = uClear.xy + aside * mix(1.0, sqrt(core * core + uClear.w * uClear.w) / core, front);

    float size = (to.w > 0.0 ? mix(from.w, to.w, to.w < from.w ? smoothstep(0.0, 0.32, t) : t) : from.w * smoothstep(1.0, 0.86, t)) * (1.0 + air * 0.25 * whirls);
    vec2 glass = smoothstep(vec2(0.56, 1.07), vec2(0.5, 1.02), abs(place.xy - uClear.xy) / max(uClear.z, 0.001));
    size *= 1.0 - glass.x * glass.y * step(0.001, uClear.z) * smoothstep(-0.2, 0.0, place.z);
    float loose = mix(uFlow.y, uFlow.z, t);
    vec3 axis = normalize(seed.yzw - 0.5 + vec3(0.001));
    fromTurn = chain(uFromSpin, fromTurn);
    toTurn = chain(uToSpin, toTurn);
    vec4 pose = mix(fromTurn, toTurn * sign(dot(fromTurn, toTurn) + 0.0001), t);
    pose = chain(normalize(pose), spin(axis, air * mix(0.6, 9.0, whirls) + loose * (uTime * (0.5 + seed.z) + seed.x * 40.0)));

    vec4 clip = projectionMatrix * viewMatrix * vec4(place, 1.0);
    size *= mix(1.0, smoothstep(0.88, 0.66, clip.y / clip.w), step(uRows.x, 0.5) * (1.0 - t));
    vec2 away = clip.xy / clip.w - uPointer.xy;
    away.x *= projectionMatrix[1][1] / projectionMatrix[0][0];
    float near = uPointer.z * exp(-dot(away, away) * 16.0);
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec2 push = normalize(away + 0.0001) * near * 0.34;
    place += right * push.x + up * push.y + cross(right, up) * near * 0.3;
    pose = chain(pose, spin(axis, near * 3.0));

    float puff = uPuff * exp(-pow(seed.w * 1.4 - uPuff * 1.8, 2.0) * 9.0) * step(uRows.x, 0.5) * step(uMix, 0.01);
    place += normalize(vec3(seed.y - 0.5, 0.75, seed.z - 0.3)) * puff * 1.1;

    vec3 normalWorld = turn(pose, normal);
    vec3 world = place + turn(pose, position) * size;
    vec4 view = viewMatrix * vec4(world, 1.0);
    vNormal = normalWorld;
    vView = world - cameraPosition;

    float metal = fract(seed.y * 91.7);
    vec3 gold = mix(vec3(1.0, 0.5, 0.1), vec3(1.0, 0.68, 0.24), fract(seed.z * 37.0));
    gold = metal > 0.92 ? vec3(1.0, 0.72, 0.36) : gold;
    vColor = mix(gold, uPalette[int(aKind)], mix(uTint.x, uTint.y, smoothstep(0.14, 0.5, t)));
    vGlow = near * 0.8 + puff;
    gl_Position = projectionMatrix * view;
}
` as const;

export const COINS_FRAGMENT = `
in vec3 vNormal;
in vec3 vView;
in vec3 vColor;
in float vGlow;
out vec4 outColor;
${STUDIO_SHADER}
uniform vec3 uFog;
uniform vec2 uFogRange;

void main() {
    vec3 n = normalize(vNormal);
    float distance = length(vView);
    vec3 v = vView / distance;
    vec3 r = reflect(v, n);
    float edge = pow(1.0 - abs(dot(n, v)), 4.0);
    vec3 light = studio(r, 0.16) * 0.55 + studio(normalize(mix(r, n, 0.35)), 0.5) * 0.4;
    vec3 color = light * mix(vColor, vec3(1.0), edge * 0.8) + vColor * (0.12 + 0.24 * max(dot(n, vec3(-0.4, 0.75, 0.5)), 0.0) + vGlow * 0.5);
    color = mix(color, uFog, smoothstep(uFogRange.x, uFogRange.y, distance));
    outColor = vec4(develop(color, gl_FragCoord.xy), 1.0);
}
` as const;
