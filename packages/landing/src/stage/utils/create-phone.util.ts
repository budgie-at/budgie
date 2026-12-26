import { ExtrudeGeometry, GLSL3, Group, MathUtils, Mesh, PlaneGeometry, ShaderMaterial, Shape, Texture, Vector4 } from 'three';

import { isDefined } from '@rnw-community/shared';

import { StageSceneEnum } from '../enum/stage-scene.enum';
import { PHONE_BODY_FRAGMENT, PHONE_SCREEN_FRAGMENT, PHONE_VERTEX } from '../shader/phone.shader';

import type { StageLightsInterface } from '../interface/stage-lights.interface';
import type { WebGLRenderer } from 'three';

const SCREENSHOT = { width: 900, height: 1955 };
const DEVICE = { width: 872, height: 1809 };
const PICTURE_HEIGHT = 2.3;
const PICTURE_WIDTH = PICTURE_HEIGHT * (SCREENSHOT.width / SCREENSHOT.height);
const PHONE_WIDTH = PICTURE_WIDTH * (DEVICE.width / SCREENSHOT.width);
const PHONE_HEIGHT = PICTURE_HEIGHT * (DEVICE.height / SCREENSHOT.height);
const PHONE_INSET = -0.013;
const PHONE_CORNER = 0.185;
const PHONE_ROWS = 64;
const PHONE_COLUMNS = 14;
const PHONE_DEPTH = 0.06;
const PHONE_BEVEL = 0.022;
const OUTLINE_X = PHONE_WIDTH / 2 - PHONE_INSET - PHONE_BEVEL;
const OUTLINE_Y = PHONE_HEIGHT / 2 - PHONE_INSET - PHONE_BEVEL;
const SCREEN_GAP = 0.002;
const MAX_ANISOTROPY = 8;
const SWAP_LEAVE = { from: 0.08, to: 0.2 };
const SWAP_BACK = { from: 0.7, to: 0.84 };
const SWAPS = [
    { from: StageSceneEnum.STORM - 0.3, to: StageSceneEnum.STORM + 0.2 },
    { from: StageSceneEnum.PHONE + SWAP_LEAVE.from, to: StageSceneEnum.PHONE + SWAP_LEAVE.to },
    { from: StageSceneEnum.PHONE + SWAP_BACK.from, to: StageSceneEnum.PHONE + SWAP_BACK.to }
] as const;

const createPhoneOutline = (x: number, y: number, radius: number, rows: number): Shape => {
    const side = Array.from({ length: rows }, (_, row) => (row + 1) / rows);
    const outline = new Shape();

    outline.moveTo(-x + radius, -y);
    outline.lineTo(x - radius, -y);
    outline.quadraticCurveTo(x, -y, x, -y + radius);
    side.forEach(share => void outline.lineTo(x, (share * 2 - 1) * (y - radius)));
    outline.quadraticCurveTo(x, y, x - radius, y);
    outline.lineTo(-x + radius, y);
    outline.quadraticCurveTo(-x, y, -x, y - radius);
    side.forEach(share => void outline.lineTo(-x, (1 - share * 2) * (y - radius)));
    outline.quadraticCurveTo(-x, -y, -x + radius, -y);

    return outline;
};

export const createPhone = (pictures: readonly ImageBitmap[], lights: StageLightsInterface) => {
    const textures = pictures.map(picture => new Texture(picture));

    for (const texture of textures) {
        texture.anisotropy = MAX_ANISOTROPY;
        texture.flipY = false;
        texture.onUpdate = () => void texture.image.close();
        texture.needsUpdate = true;
    }

    const uniforms = {
        ...lights,
        uNext: { value: textures[0] ?? new Texture() },
        uScreen: { value: textures[0] ?? new Texture() },
        uSqueeze: { value: new Vector4() },
        uSwap: { value: 0 }
    };
    const body = new Mesh(
        new ExtrudeGeometry(createPhoneOutline(OUTLINE_X, OUTLINE_Y, PHONE_CORNER, PHONE_ROWS), {
            bevelSegments: 5,
            bevelSize: PHONE_BEVEL,
            bevelThickness: PHONE_BEVEL,
            curveSegments: 28,
            depth: PHONE_DEPTH
        }),
        new ShaderMaterial({ fragmentShader: PHONE_BODY_FRAGMENT, glslVersion: GLSL3, uniforms, vertexShader: PHONE_VERTEX })
    );
    const screen = new Mesh(
        new PlaneGeometry(PICTURE_WIDTH, PICTURE_HEIGHT, PHONE_COLUMNS, PHONE_ROWS),
        new ShaderMaterial({
            fragmentShader: PHONE_SCREEN_FRAGMENT,
            glslVersion: GLSL3,
            transparent: true,
            uniforms,
            vertexShader: PHONE_VERTEX
        })
    );
    const group = new Group();

    body.geometry.translate(0, 0, -PHONE_DEPTH - PHONE_BEVEL);
    screen.geometry.translate(0, 0, SCREEN_GAP);
    group.add(body, screen);

    let uploaded = 0;

    const upload = (renderer: WebGLRenderer) => {
        const texture = textures[uploaded + 1];

        if (isDefined(texture)) {
            renderer.initTexture(texture);
            uploaded += 1;
        }
    };

    const show = (scroll: number) => {
        const shown = Math.max(
            0,
            SWAPS.findLastIndex(({ from }) => scroll > from)
        );
        const { from, to } = SWAPS[shown] ?? SWAPS[0];

        uniforms.uScreen.value = textures[Math.min(shown, uploaded)] ?? uniforms.uScreen.value;
        uniforms.uNext.value = textures[Math.min(shown + 1, uploaded)] ?? uniforms.uNext.value;
        uniforms.uSwap.value = MathUtils.smootherstep(scroll, from, to);
    };

    return { group, show, upload, uniforms };
};
