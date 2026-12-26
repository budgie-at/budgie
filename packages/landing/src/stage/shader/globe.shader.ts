import { STUDIO_SHADER } from './studio.shader';

export const GLOBE_FRAGMENT = `
in vec3 vNormal;
in vec3 vWorld;
out vec4 outColor;
${STUDIO_SHADER}
uniform vec3 uGlow;
uniform vec3 uInk;
uniform float uSolid;

void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vWorld - cameraPosition);
    float edge = pow(1.0 - abs(dot(n, v)), 2.6);
    vec3 color = uInk * 0.9 + uGlow * 0.16 * max(dot(n, normalize(vec3(-0.5, 0.7, 0.5))), 0.0) + uGlow * edge * 1.5;
    outColor = vec4(develop(color, gl_FragCoord.xy), uSolid);
}
` as const;
