import { Euler, Quaternion, Vector3 } from 'three';

import { StageSceneEnum } from '../enum/stage-scene.enum';

import { swayTowers } from './sway-towers.util';

import type { StageMoment } from './stage-moment.util';
import type { Matrix4, Vector4 } from 'three';

const STORM = { roll: 0.045, rush: 5 };
const ORBIT = { drop: 0.5, pitch: 0.2, roll: -0.16, tallPitch: -0.04, tallRoll: -0.08, spin: 0.22 };
const RING = { pitchSpeed: 0.4, pitch: 0.07, yawSpeed: 0.31, yaw: 0.2, away: 0.3 };
const GLOBE = { pitch: 0.42, yawSpeed: 0.14, yaw: 0.45, facing: 0.42, away: 1.6 };

const place = new Vector3();
const spin = new Quaternion();
const orbit = new Quaternion();
const euler = new Euler();
const up = new Vector3(0, 1, 0);
const one = new Vector3(1, 1, 1);

export const poseFormation = ({ isTall, progress, seconds }: StageMoment, scene: StageSceneEnum, pose: Matrix4, turn: Vector4) => {
    const away = progress - scene;

    place.set(0, 0, 0);
    euler.set(0, 0, 0);

    if (scene === StageSceneEnum.STORM) {
        euler.z = seconds * STORM.roll;
        place.z = away * STORM.rush;
    } else if (scene === StageSceneEnum.PHONE) {
        place.y = -ORBIT.drop;
        euler.x = isTall ? ORBIT.tallPitch : ORBIT.pitch;
        euler.z = isTall ? ORBIT.tallRoll : ORBIT.roll;
    } else if (scene === StageSceneEnum.TOWERS) {
        euler.y = swayTowers(seconds, away);
    } else if (scene === StageSceneEnum.RING) {
        euler.x = Math.sin(seconds * RING.pitchSpeed) * RING.pitch;
        euler.y = Math.sin(seconds * RING.yawSpeed) * RING.yaw + away * RING.away;
    } else if (scene === StageSceneEnum.GLOBE) {
        euler.x = GLOBE.pitch;
        euler.y = Math.sin(seconds * GLOBE.yawSpeed) * GLOBE.yaw - GLOBE.facing + away * GLOBE.away;
    }

    spin.setFromEuler(euler);

    if (scene === StageSceneEnum.PHONE) {
        spin.multiply(orbit.setFromAxisAngle(up, seconds * ORBIT.spin));
    }

    pose.compose(place, spin, one);
    turn.set(spin.x, spin.y, spin.z, spin.w);
};
