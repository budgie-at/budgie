import {
    Color,
    DataTexture,
    FloatType,
    GLSL3,
    InstancedBufferAttribute,
    InstancedBufferGeometry,
    LatheGeometry,
    Matrix4,
    Mesh,
    RGBAFormat,
    ShaderMaterial,
    Vector2,
    Vector4
} from 'three';

import { STAGE_CATEGORIES } from '../constant/stage-categories.constant';
import { COINS_FRAGMENT, COINS_VERTEX } from '../shader/coins.shader';

import { buildFormations } from './build-formations.util';

import type { StageLightsInterface } from '../interface/stage-lights.interface';

const COIN_PROFILE = [
    { x: 0.44, y: -0.1 },
    { x: 0.5, y: -0.15 },
    { x: 0.9, y: -0.15 },
    { x: 1, y: -0.09 },
    { x: 1, y: 0.09 },
    { x: 0.9, y: 0.15 },
    { x: 0.5, y: 0.15 },
    { x: 0.44, y: 0.1 },
    { x: 0.44, y: -0.1 }
] as const;
const COIN_SEGMENTS = 40;

const createTexture = (data: Float32Array, width: number, height: number): DataTexture => {
    const texture = new DataTexture(data, width, height, RGBAFormat, FloatType);

    texture.needsUpdate = true;

    return texture;
};

export const createCoins = (count: number, land: Uint8Array, lights: StageLightsInterface) => {
    const { places, turns, kinds, rows } = buildFormations(count, land);
    const coin = new LatheGeometry(
        COIN_PROFILE.map(({ x, y }) => new Vector2(x, y)),
        COIN_SEGMENTS
    );
    const geometry = new InstancedBufferGeometry();

    geometry.setIndex(coin.getIndex());
    geometry.setAttribute('position', coin.getAttribute('position'));
    geometry.setAttribute('normal', coin.getAttribute('normal'));
    geometry.setAttribute('aKind', new InstancedBufferAttribute(kinds, 1));
    geometry.instanceCount = count;

    const uniforms = {
        ...lights,
        uPlaces: { value: createTexture(places, count, rows) },
        uTurns: { value: createTexture(turns, count, rows) },
        uFromPose: { value: new Matrix4() },
        uToPose: { value: new Matrix4() },
        uFromSpin: { value: new Vector4(0, 0, 0, 1) },
        uToSpin: { value: new Vector4(0, 0, 0, 1) },
        uRows: { value: new Vector2() },
        uFlow: { value: new Vector4() },
        uPath: { value: new Vector4() },
        uCount: { value: count },
        uClear: { value: new Vector4() },
        uTint: { value: new Vector2() },
        uMix: { value: 0 },
        uPuff: { value: 0 },
        uPalette: { value: STAGE_CATEGORIES.map(({ color }) => new Color(color)) }
    };
    const material = new ShaderMaterial({ fragmentShader: COINS_FRAGMENT, glslVersion: GLSL3, uniforms, vertexShader: COINS_VERTEX });
    const mesh = new Mesh(geometry, material);

    mesh.frustumCulled = false;

    return { mesh, uniforms };
};
