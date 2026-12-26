import { Color, Vector2, Vector3 } from 'three';

import { isDefined } from '@rnw-community/shared';

import { STAGE_SHOTS } from '../constant/stage-shots.constant';

import type { StageLightsInterface } from '../interface/stage-lights.interface';

const HORIZON = 0.35;

export const createLights = () => {
    const uniforms: StageLightsInterface = {
        uFill: { value: new Color() },
        uFog: { value: new Color() },
        uFogRange: { value: new Vector2() },
        uGlow: { value: new Color() },
        uHaze: { value: new Color() },
        uInk: { value: new Color() },
        uKey: { value: new Color() },
        uPointer: { value: new Vector3() },
        uRim: { value: new Color() },
        uTime: { value: 0 }
    };
    const tinted = [uniforms.uFill, uniforms.uGlow, uniforms.uHaze, uniforms.uInk, uniforms.uKey, uniforms.uRim];
    const palettes = Object.values(STAGE_SHOTS).map(({ fill, glow, haze, ink, key, rim }) =>
        [fill, glow, haze, ink, key, rim].map(color => new Color(color))
    );
    const blend = (from: number, amount: number) => {
        const starts = palettes[from] ?? [];
        const ends = palettes[from + 1] ?? starts;

        tinted.forEach((uniform, index) => {
            const start = starts[index];
            const end = ends[index];

            if (isDefined(start) && isDefined(end)) {
                uniform.value.lerpColors(start, end, amount);
            }
        });
        uniforms.uFog.value.copy(uniforms.uInk.value).lerp(uniforms.uGlow.value, HORIZON);
    };

    return { blend, uniforms };
};
