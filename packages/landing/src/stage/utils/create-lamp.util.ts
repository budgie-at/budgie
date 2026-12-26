import { BufferAttribute, BufferGeometry, Color, GLSL3, Group, LatheGeometry, Mesh, ShaderMaterial, TorusGeometry, Vector2 } from 'three';

import { LAMP_FRAGMENT, LAMP_VERTEX } from '../shader/lamp.shader';

import type { StageLightsInterface } from '../interface/stage-lights.interface';

const POSITION_SCALE = 16_000;
const NORMAL_SCALE = 32_736;
const HEADER_BYTES = 8;
const RING = { radius: 64.5, tube: 24.5, unit: 340, radialSegments: 24, tubularSegments: 72 };
const LIP_AT = 0.262;
const LIP_TURNS = 48;
const LIP = [
    { height: 0.638, open: 0.7, radius: 0 },
    { height: 0.638, open: 0.7, radius: 0.1 },
    { height: 0.645, open: 0.4, radius: 0.114 },
    { height: 0.66, open: 1, radius: 0.128 },
    { height: 0.664, open: 1, radius: 0.143 },
    { height: 0.654, open: 1, radius: 0.158 },
    { height: 0.634, open: 1, radius: 0.158 },
    { height: 0.612, open: 1, radius: 0.142 },
    { height: 0.585, open: 1, radius: 0.134 },
    { height: 0.55, open: 1, radius: 0.142 }
] as const;

const readLamp = (buffer: ArrayBuffer): BufferGeometry => {
    const [vertices = 0, indices = 0] = new Uint32Array(buffer, 0, 2);
    const packed = new Int16Array(buffer, HEADER_BYTES, vertices * 3);
    const facing = new Int16Array(buffer, HEADER_BYTES + Math.ceil((vertices * 6) / 4) * 4, vertices * 4);
    const geometry = new BufferGeometry();

    geometry.setAttribute(
        'position',
        new BufferAttribute(
            Float32Array.from(packed, value => value / POSITION_SCALE),
            3
        )
    );
    geometry.setAttribute(
        'normal',
        new BufferAttribute(
            Float32Array.from(
                { length: vertices * 3 },
                (_, index) => (facing[Math.floor(index / 3) * 4 + (index % 3)] ?? 0) / NORMAL_SCALE
            ),
            3
        )
    );
    geometry.setAttribute(
        'aOpen',
        new BufferAttribute(
            Float32Array.from({ length: vertices }, (_, index) => (facing[index * 4 + 3] ?? 0) / NORMAL_SCALE),
            1
        )
    );
    geometry.setIndex(new BufferAttribute(new Uint16Array(buffer, facing.byteOffset + facing.byteLength, indices), 1));

    return geometry;
};

export const createLamp = (buffer: ArrayBuffer, lights: StageLightsInterface) => {
    const uniforms = {
        ...lights,
        uBase: { value: new Color('#ffc163') },
        uHeat: { value: 0 },
        uWarm: { value: new Color('#ff9a3c') }
    };
    const material = new ShaderMaterial({ fragmentShader: LAMP_FRAGMENT, glslVersion: GLSL3, uniforms, vertexShader: LAMP_VERTEX });
    const ring = new TorusGeometry(RING.radius / RING.unit, RING.tube / RING.unit, RING.radialSegments, RING.tubularSegments);

    ring.setAttribute('aOpen', new BufferAttribute(new Float32Array(ring.getAttribute('position').count).fill(1), 1));

    const coin = new Mesh(ring, material);
    const group = new Group();

    const lip = new LatheGeometry(
        LIP.map(({ height, radius }) => new Vector2(radius, height)),
        LIP_TURNS
    );

    lip.setAttribute(
        'aOpen',
        new BufferAttribute(
            Float32Array.from({ length: lip.getAttribute('position').count }, (_, index) => LIP[index % LIP.length]?.open ?? 1),
            1
        )
    );
    lip.translate(LIP_AT, 0, 0);
    group.add(new Mesh(readLamp(buffer), material), new Mesh(lip, material));

    return { coin, group, uniforms };
};
