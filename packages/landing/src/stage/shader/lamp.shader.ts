import { STUDIO_SHADER } from './studio.shader';

export const LAMP_VERTEX = `
in float aOpen;
out vec3 vNormal;
out vec3 vWorld;
out float vOpen;

void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vWorld = world.xyz;
    vOpen = aOpen;
    gl_Position = projectionMatrix * viewMatrix * world;
}
` as const;

export const LAMP_FRAGMENT = `
in vec3 vNormal;
in vec3 vWorld;
in float vOpen;
out vec4 outColor;
${STUDIO_SHADER}
uniform vec3 uBase;
uniform vec3 uWarm;
uniform float uHeat;
uniform float uTime;

void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vWorld - cameraPosition);
    vec3 r = reflect(v, n);
    float facing = abs(dot(n, v));
    float edge = pow(1.0 - facing, 5.0);
    float shade = mix(0.35, 1.0, vOpen);
    vec3 light = studio(r, 0.045) * 0.62 + studio(normalize(mix(r, n, 0.3)), 0.46) * 0.44;
    vec3 color = light * mix(uBase, vec3(1.0), edge) * shade;
    float mouth = exp(-dot(vWorld - vec3(0.26, 0.62, 0.0), vWorld - vec3(0.26, 0.62, 0.0)) * 14.0) * vOpen;
    color += uWarm * (mouth * (0.5 + 0.12 * sin(uTime * 2.1)) + uHeat * (0.14 + edge * 1.6) + mouth * uHeat);
    outColor = vec4(develop(color, gl_FragCoord.xy), 1.0);
}
` as const;
