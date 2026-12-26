import { MathUtils, Vector3 } from 'three';

import { OPEN_ROOM } from '../constant/open-room.constant';
import { STAGE_SHOTS } from '../constant/stage-shots.constant';
import { StageSceneEnum } from '../enum/stage-scene.enum';

import type { StagePartsInterface } from '../interface/stage-parts.interface';
import type { StageShotInterface } from '../interface/stage-shot.interface';
import type { StoryRoomInterface } from '../interface/story-room.interface';
import type { StageMoment } from './stage-moment.util';

const AIM_BLEND = { from: 0.08, to: 0.92 };
const TRAVEL = { swell: 0.2, wander: 0.62 };
const LOOK = { across: 0.12, up: 0.07 };
const FOG_OFFSET = { near: 6.4, far: 5 };
const FOCUS = { tall: 0.95, wide: 1.15 };

const target = new Vector3();

export const aimCamera = ({ camera, lights, set }: StagePartsInterface, moment: StageMoment) => {
    const { aspect, bleed, from, isTall, pointer, rooms, to } = moment;
    const blend = MathUtils.smootherstep(moment.local, AIM_BLEND.from, AIM_BLEND.to);
    const near = STAGE_SHOTS[from];
    const far = STAGE_SHOTS[to];
    const mix = (read: (shot: StageShotInterface) => number) => MathUtils.lerp(read(near), read(far), blend);
    const nearRoom = rooms[from] ?? OPEN_ROOM;
    const farRoom = rooms[to] ?? nearRoom;
    const open = isTall && from >= StageSceneEnum.STORM ? Math.sin(Math.PI * blend) ** 2 : 0;
    const half = Math.tan(MathUtils.degToRad(camera.fov / 2));
    const reach = (shot: StageShotInterface, room: StoryRoomInterface) => {
        const { width, height } = isTall ? shot.tall : shot.wide;

        return Math.max(height / (half * room.halfHeight), width / (half * aspect * room.halfWidth));
    };
    const distance = MathUtils.lerp(reach(near, nearRoom), reach(far, farRoom), blend) * (1 - open * TRAVEL.swell);
    const shiftX = MathUtils.lerp(nearRoom.x, farRoom.x, blend);
    const shiftY = MathUtils.lerp(nearRoom.y, farRoom.y, blend) * (1 - open * TRAVEL.wander);
    const azimuth = mix(shot => shot.azimuth) + pointer.x * LOOK.across;
    const elevation = mix(shot => shot.elevation) - pointer.y * LOOK.up;

    target.set(
        mix(shot => shot.target.x),
        mix(shot => shot.target.y),
        mix(shot => shot.target.z)
    );
    camera.position.set(
        target.x + Math.sin(azimuth) * Math.cos(elevation) * distance,
        target.y + Math.sin(elevation) * distance,
        target.z + Math.cos(azimuth) * Math.cos(elevation) * distance
    );
    camera.lookAt(target);
    moment.corner.set(target.x + (1 - shiftX) * distance * half * aspect, target.y - (bleed + shiftY) * distance * half);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[5] /= bleed;
    camera.projectionMatrix.elements[8] = -shiftX;
    camera.projectionMatrix.elements[9] = -shiftY / bleed;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    lights.uniforms.uFogRange.value.set(
        distance + mix(shot => shot.fog.near) - FOG_OFFSET.near,
        distance + mix(shot => shot.fog.far) - FOG_OFFSET.far
    );
    set.backdropUniforms.uFocus.value.set(shiftX, shiftY, isTall ? FOCUS.tall : FOCUS.wide);
    set.backdropUniforms.uSmoke.value = mix(shot => shot.smoke);
};
