import { MathUtils } from 'three';

import { StageSceneEnum } from '../enum/stage-scene.enum';

import type { createLamp } from './create-lamp.util';
import type { StageMoment } from './stage-moment.util';

const AWAY = { from: 0.62, to: 0.14, drop: 1.4, gone: 0.999 };
const BOB = { speed: 0.9, height: 0.025 };
const TILT = { speed: 0.6, angle: 0.02 };
const SWAY = { speed: 0.35, angle: 0.1, pointer: 0.22, away: 0.9 };
const WARMTH = 0.12;

export const poseLamp = ({ group, uniforms }: ReturnType<typeof createLamp>, moment: StageMoment) => {
    const { corner, heat, pointer, progress, seconds } = moment;
    const gone =
        MathUtils.smootherstep(progress, 0.1, 0.8) *
        (1 - MathUtils.smootherstep(progress, StageSceneEnum.HOME - AWAY.from, StageSceneEnum.HOME - AWAY.to));

    group.visible = gone < AWAY.gone;
    group.position.y = gone * (corner.y - AWAY.drop) + Math.sin(seconds * BOB.speed) * BOB.height;
    group.rotation.set(
        Math.sin(seconds * TILT.speed) * TILT.angle - gone * 0.5,
        Math.sin(seconds * SWAY.speed) * SWAY.angle + pointer.x * SWAY.pointer + gone * SWAY.away,
        Math.sin(seconds * 0.8 + heat) * heat * 0.05
    );
    uniforms.uHeat.value = Math.min(1, heat + MathUtils.smootherstep(progress, StageSceneEnum.HOME - 0.6, StageSceneEnum.HOME) * WARMTH);
};
