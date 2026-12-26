import { MathUtils } from 'three';

import { StageSceneEnum } from '../enum/stage-scene.enum';

import type { StagePartsInterface } from '../interface/stage-parts.interface';
import type { StageMoment } from './stage-moment.util';

const MOUTH = { x: 0.262, y: 0.622 };
const HALF_PHONE = 1.064;
const LEAN = 0.06;
const POUR_HEIGHT = 0.33;
const POUR_WIDTH = { half: 0.49, cooled: 0.44, molten: 0.24 };
const MOLTEN = 1.5;
const GREETING = 0.66;
const CLEARING = 0.72;
const CLEARING_FADE = { from: 0.45, to: 0.7 };
const EXIT_DROP = 1.6;
const RETURN_LIFT = 0.9;
const RETURN = { from: 0.56, to: 0.28 };
const SINK = { from: 0.36, to: 0.12 };
const LEAVE = { from: 0.08, to: 0.56 };
const POUR_OUT = { from: 0.42, to: 0.94 };
const SETTLE_FROM = 0.62;
const RELEASE = { from: 0.02, to: 0.36 };
const MELT_FROM = 0.34;
const NONE = 0.001;
const ALL = 0.999;
const BOB = 0.02;
const SWAY_SPEED = 1.1;
const PITCH = { rest: -0.05, pointer: 0.16, leave: 0.15 };
const YAW = { rest: 0.26, puffSeconds: 1.6 };
const ROLL = { rest: 0.02, hop: 0.25 };

export const posePhone = ({ coins, lamp, phone, pour }: StagePartsInterface, moment: StageMoment) => {
    const { corner, pointer, progress, puff, seconds } = moment;
    const { group, uniforms } = phone;
    const isReturning = progress - StageSceneEnum.GLOBE > 0;
    const back = MathUtils.smootherstep(progress, StageSceneEnum.HOME - RETURN.from, StageSceneEnum.HOME - RETURN.to);
    const sink = MathUtils.smootherstep(progress, StageSceneEnum.HOME - SINK.from, StageSceneEnum.HOME - SINK.to);
    const loose = isReturning
        ? 1 - MathUtils.smootherstep(back, SETTLE_FROM, 1)
        : MathUtils.smootherstep(progress, RELEASE.from, RELEASE.to);
    const greeting = Math.max(moment.greeting, loose);
    const rise = MathUtils.smootherstep(greeting, 0, 1);
    const fly = isReturning ? 1 - back : MathUtils.smootherstep(progress, StageSceneEnum.LAMP, StageSceneEnum.STORM - 0.1);
    const leave = isReturning ? 0 : MathUtils.smootherstep(progress, StageSceneEnum.BANK + LEAVE.from, StageSceneEnum.BANK + LEAVE.to);
    const flip = isReturning ? 0 : MathUtils.smootherstep(progress, StageSceneEnum.PHONE + 0.2, StageSceneEnum.BANK - 0.2);
    const rest = GREETING * (isReturning ? 1 - sink : rise);
    const size = MathUtils.lerp(rest, 1, fly);
    const hop = isReturning ? 0 : Math.sin(Math.PI * fly);

    lamp.group.updateMatrixWorld();

    const mouth = lamp.group.localToWorld(pour.uniforms.uMouth.value.set(MOUTH.x, MOUTH.y, 0));
    const melted = isReturning ? MathUtils.smootherstep(sink, 0, 0.75) : 1 - MathUtils.smootherstep(greeting, POUR_OUT.from, POUR_OUT.to);

    group.visible = size > NONE && leave < ALL && (!isReturning || back > NONE);
    group.position.set(
        (1 - fly) * mouth.x + (isReturning ? fly * (corner.x + 1) : 0),
        (1 - fly) * (mouth.y + HALF_PHONE * rest + POUR_HEIGHT * (1 - melted) * (isReturning ? 1 : rise)) +
            hop * 0.35 +
            leave * (corner.y - EXIT_DROP) +
            (isReturning ? fly * RETURN_LIFT + Math.sin(Math.PI * back) * 0.5 : 0) +
            Math.sin(seconds * 0.8) * BOB * fly,
        (1 - fly) * mouth.z
    );
    group.scale.setScalar(Math.max(NONE, size));
    group.rotation.set(
        PITCH.rest - pointer.y * PITCH.pointer - leave * PITCH.leave,
        YAW.rest -
            (1 - fly) * 0.5 +
            MathUtils.smootherstep(puff, 0, YAW.puffSeconds) * (1 - fly) * Math.PI * 2 -
            Math.sin(Math.PI * flip) * 0.3 -
            flip * 0.5 +
            pointer.x * 0.3 +
            Math.sin(seconds * 0.5) * 0.05,
        ROLL.rest + leave * 0.3 - hop * ROLL.hop - (isReturning ? fly * 0.3 : 0)
    );
    coins.uniforms.uClear.value.set(
        group.position.x,
        group.position.y,
        group.visible ? size : 0,
        size *
            CLEARING *
            (isReturning
                ? back * (1 - sink)
                : 1 - MathUtils.smootherstep(progress, StageSceneEnum.PHONE + CLEARING_FADE.from, StageSceneEnum.PHONE + CLEARING_FADE.to))
    );

    uniforms.uSqueeze.value.set(
        melted,
        (LEAN + Math.sin(seconds * SWAY_SPEED) * 0.05) * melted,
        MathUtils.lerp(
            -MOLTEN,
            MOLTEN,
            isReturning ? MathUtils.smootherstep(sink, 0.05, 0.75) : 1 - MathUtils.smootherstep(greeting, MELT_FROM, 1)
        ),
        1 - loose
    );
    group.updateMatrixWorld();
    pour.mesh.visible = group.visible && loose < ALL;
    pour.uniforms.uPhone.value.copy(group.matrixWorld);
    pour.uniforms.uPour.value.set(
        melted,
        loose,
        LEAN * Math.sin(seconds * SWAY_SPEED),
        POUR_WIDTH.half * MathUtils.lerp(POUR_WIDTH.cooled, POUR_WIDTH.molten, melted)
    );
    phone.show(moment.scroll);
};
