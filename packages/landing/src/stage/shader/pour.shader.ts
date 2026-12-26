import { STUDIO_SHADER } from './studio.shader';

export const POUR_VERTEX = `
uniform mat4 uPhone;
uniform vec3 uMouth;
uniform vec4 uPour;
uniform float uTime;
out vec3 vNormal;
out vec3 vWorld;
out vec2 vAlong;

const float BOTTOM = -1.064;

vec3 surface(float turn, float along) {
    float size = length(uPhone[1].xyz);
    float loose = uPour.y;
    vec3 across = uPhone[0].xyz;
    vec3 up = uPhone[1].xyz;
    vec3 depth = uPhone[2].xyz;
    float climb = mix(0.085, 0.03, uPour.x) * (1.0 - loose);
    vec3 end = (uPhone * vec4(0.03 * (1.0 - uPour.x), BOTTOM + climb, -0.037, 1.0)).xyz;
    vec3 start = mix(uMouth, end - up * 0.03, loose * loose);
    float reach = distance(start, end) * 0.36;
    vec3 a = start + vec3(uPour.z * 0.4, reach, 0.0);
    vec3 b = end - normalize(up) * reach;
    float rest = 1.0 - along;
    vec3 center = start * rest * rest * rest + a * 3.0 * rest * rest * along + b * 3.0 * rest * along * along + end * along * along * along;
    float flare = smoothstep(0.0, 1.0, pow(along, 1.55));
    float tuck = smoothstep(0.93, 1.0, along);
    float neck = (mix(0.046, 0.07, uPour.x) + 0.036 * exp(-pow(along * 9.0, 2.0))) * (1.0 - loose) / max(size, 0.01);
    float swell = sin(along * 15.0 - uTime * 2.4) * 0.006 * (1.0 - flare) * (1.0 - loose);
    float wide = mix(neck + swell, uPour.w * mix(1.0, 0.95, loose), flare) - tuck * 0.03;
    float deep = mix(neck + swell, 0.062, flare) - tuck * 0.034;
    float box = mix(1.0, 0.8, flare);
    vec2 round = vec2(cos(turn), sin(turn));
    round = sign(round) * pow(abs(round), vec2(box));
    float wave = (cos(round.x * 2.6 + sin(uTime * 0.6) * 0.5) * 0.018 + sin(round.x * 5.0 + uTime * 0.8) * 0.005) * smoothstep(0.7, 1.0, along) * (1.0 - loose);
    return center + across * round.x * wide + depth * round.y * deep + up * wave;
}

void main() {
    float turn = uv.x * 6.2831853;
    float along = uv.y;
    vec3 here = surface(turn, along);
    float forward = along > 0.98 ? -0.01 : 0.01;
    vec3 tangent = surface(turn + 0.04, along) - surface(turn - 0.04, along);
    vec3 rise = (surface(turn, along + forward) - here) * sign(forward);
    vNormal = normalize(cross(rise, tangent));
    vWorld = here;
    vAlong = vec2(cos(turn), along);
    gl_Position = projectionMatrix * viewMatrix * vec4(here, 1.0);
}
` as const;

export const POUR_FRAGMENT = `
in vec3 vNormal;
in vec3 vWorld;
in vec2 vAlong;
out vec4 outColor;
${STUDIO_SHADER}
uniform float uTime;

void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vWorld - cameraPosition);
    float flow = sin(vAlong.y * 21.0 - uTime * 2.4 + vAlong.x * 2.2);
    float fine = sin(vAlong.y * 47.0 - uTime * 3.7 - vAlong.x * 5.0);
    n = normalize(n + vec3(fine * 0.05, flow * 0.13 + fine * 0.04, 0.0));
    vec3 r = reflect(v, n);
    float edge = pow(1.0 - abs(dot(n, v)), 5.0);
    vec3 light = studio(r, 0.045) * 0.74 + studio(normalize(mix(r, n, 0.3)), 0.46) * 0.6;
    vec3 gold = light * mix(vec3(1.0, 0.56, 0.15), vec3(1.0, 0.86, 0.6), edge);
    float mouth = exp(-vAlong.y * 7.0);
    gold += vec3(1.0, 0.36, 0.06) * (0.05 + mouth * 0.34);
    outColor = vec4(develop(gold, gl_FragCoord.xy), 1.0);
}
` as const;
