import { DoubleSide, GLSL3, Matrix4, Mesh, PlaneGeometry, ShaderMaterial, Vector3, Vector4 } from 'three';

import { POUR_FRAGMENT, POUR_VERTEX } from '../shader/pour.shader';

import type { StageLightsInterface } from '../interface/stage-lights.interface';

const POUR_COLUMNS = 96;
const POUR_ROWS = 64;

export const createPour = (lights: StageLightsInterface) => {
    const uniforms = { ...lights, uMouth: { value: new Vector3() }, uPhone: { value: new Matrix4() }, uPour: { value: new Vector4() } };
    const mesh = new Mesh(
        new PlaneGeometry(1, 1, POUR_COLUMNS, POUR_ROWS),
        new ShaderMaterial({ fragmentShader: POUR_FRAGMENT, glslVersion: GLSL3, side: DoubleSide, uniforms, vertexShader: POUR_VERTEX })
    );

    mesh.frustumCulled = false;

    return { mesh, uniforms };
};
