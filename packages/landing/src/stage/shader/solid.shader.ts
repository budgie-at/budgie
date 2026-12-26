export const SOLID_VERTEX = `
out vec3 vNormal;
out vec3 vWorld;
out vec2 vUv;

void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vWorld = world.xyz;
    vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * world;
}
` as const;
