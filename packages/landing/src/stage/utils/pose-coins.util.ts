import { MathUtils } from 'three';

import { STAGE_SHOTS } from '../constant/stage-shots.constant';
import { StageSceneEnum } from '../enum/stage-scene.enum';

import { poseFormation } from './pose-formation.util';

import type { createCoins } from './create-coins.util';
import type { StageMoment } from './stage-moment.util';

const RIBBON_SHARE = 0.34;
const FUNNEL = { full: 0.42, rest: 0.3, settle: 0.16 };
const MORPH = { delay: 0.12, gather: 0.54, span: 0.76 };

export const poseCoins = ({ uniforms }: ReturnType<typeof createCoins>, moment: StageMoment) => {
    const { from, local, progress, to } = moment;
    const near = STAGE_SHOTS[from];
    const far = STAGE_SHOTS[to];

    poseFormation(moment, from, uniforms.uFromPose.value, uniforms.uFromSpin.value);
    poseFormation(moment, to, uniforms.uToPose.value, uniforms.uToSpin.value);
    uniforms.uRows.value.set(from, to);
    uniforms.uFlow.value.set(
        RIBBON_SHARE,
        near.loose,
        far.loose,
        MathUtils.lerp(FUNNEL.full, FUNNEL.rest, MathUtils.smootherstep(progress, StageSceneEnum.HOME - FUNNEL.settle, StageSceneEnum.HOME))
    );
    uniforms.uPath.value.set(far.path.lift, far.path.land, far.path.swell, far.path.order);
    uniforms.uTint.value.set(near.category, far.category);
    uniforms.uMix.value = MathUtils.clamp((local - MORPH.delay) / (from === StageSceneEnum.STORM ? MORPH.gather : MORPH.span), 0, 1);
    uniforms.uPuff.value = moment.puff;
};
