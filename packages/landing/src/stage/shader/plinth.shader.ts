import { STAGE_CATEGORIES } from '../constant/stage-categories.constant';

import { STUDIO_SHADER } from './studio.shader';

const POOL_REACH = 0.42;
const GAMMA = 2.2;
const POOLS = STAGE_CATEGORIES.map(({ at, color }) => {
    const [red, green, blue] = [1, 3, 5].map(start => ((Number.parseInt(color.slice(start, start + 2), 16) / 255) ** GAMMA).toFixed(3));

    return `pool(at, vec2(${at.x.toFixed(2)}, ${at.z.toFixed(2)}), ${POOL_REACH}, vec3(${red}, ${green}, ${blue}), color);` as const;
}).join('\n        ');

export const PLINTH_FRAGMENT = `
in vec3 vNormal;
in vec3 vWorld;
in vec2 vUv;
out vec4 outColor;
${STUDIO_SHADER}
uniform vec3 uInk;
uniform float uSolid;
uniform vec3 uGlow;

void pool(vec2 at, vec2 center, float reach, vec3 tint, inout vec3 color) {
    float far = length(at - center) - reach;
    color *= mix(1.0, mix(0.25, 1.0, smoothstep(-0.05, 0.16, far)), uSolid);
    color += tint * 0.035 * uSolid * exp(-max(far, 0.0) * 6.5);
}

void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vWorld - cameraPosition);
    vec2 at = vec2(vUv.x - 0.5, 0.5 - vUv.y) * 3.8;
    float edge = pow(1.0 - abs(dot(n, v)), 3.0);
    vec3 color = uInk + uGlow * 0.16 + studio(reflect(v, n), 0.35) * (0.03 + 0.25 * edge);
    ${POOLS}
    outColor = vec4(develop(color, gl_FragCoord.xy), uSolid * smoothstep(1.9, 1.05, length(at)));
}
` as const;
