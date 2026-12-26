export const STUDIO_SHADER = `
uniform vec3 uKey;
uniform vec3 uFill;
uniform vec3 uRim;

float softbox(vec3 r, vec3 dir, vec3 up, vec2 size, float soft) {
    vec3 side = normalize(cross(up, dir));
    vec3 top = cross(dir, side);
    float facing = dot(r, dir);
    vec2 plane = vec2(dot(r, side), dot(r, top)) / max(facing, 0.001);
    vec2 edge = smoothstep(size + soft, size - soft, abs(plane));
    return edge.x * edge.y * step(0.0, facing);
}

vec3 studio(vec3 r, float soft) {
    vec3 light = mix(uFill * 0.02, uFill * 0.2, smoothstep(-0.4, 1.0, r.y));
    float above = smoothstep(-0.45, 0.0, r.y);
    light += uKey * 5.2 * softbox(r, normalize(vec3(-0.55, 0.72, 0.6)), vec3(0.0, 1.0, 0.0), vec2(0.62, 0.34), 0.1 + soft);
    light += uKey * 2.4 * softbox(r, normalize(vec3(0.95, 0.25, 0.35)), vec3(0.0, 1.0, 0.0), vec2(0.13, 0.95), 0.07 + soft);
    light += uRim * 2.2 * above * softbox(r, normalize(vec3(-0.92, 0.05, -0.5)), vec3(0.0, 1.0, 0.0), vec2(0.34, 1.1), 0.14 + soft);
    light += uRim * 1.1 * above * softbox(r, normalize(vec3(0.5, 0.5, -0.8)), vec3(0.0, 1.0, 0.0), vec2(0.7, 0.3), 0.2 + soft);
    light += uKey * vec3(1.0, 0.66, 0.36) * 0.1 * smoothstep(0.02, -0.35, r.y) * smoothstep(-1.0, -0.3, r.y);
    return light;
}

vec3 develop(vec3 color, vec2 pixel) {
    vec3 x = max(color, 0.0);
    x = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
    x = pow(clamp(x, 0.0, 1.0), vec3(0.4545));
    return x + (fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}
` as const;
