import { Euler, MathUtils, Quaternion, Vector3 } from 'three';

import { StageSceneEnum } from '../enum/stage-scene.enum';

import type { StageMoment } from './stage-moment.util';
import type { Object3D } from 'three';

const HOLDS = {
    [StageSceneEnum.LAMP]: { x: 0.9, y: 0.98, z: 0, size: 1, flat: 0 },
    [StageSceneEnum.STORM]: { x: 0.98, y: 0.95, z: 0, size: 0.95, flat: 0 },
    [StageSceneEnum.PHONE]: { x: 0, y: 1.36, z: 0, size: 0.9, flat: 0 },
    [StageSceneEnum.BANK]: { x: 0, y: 1.5, z: 0, size: 1.3, flat: -0.72 },
    [StageSceneEnum.TOWERS]: { x: -0.72, y: 1.06, z: -0.5, size: 0.95, flat: -0.7 },
    [StageSceneEnum.RING]: { x: -1.14, y: 1.14, z: 0.2, size: 0.5, flat: 0 },
    [StageSceneEnum.GLOBE]: { x: -1.02, y: 1, z: 0.2, size: 0.56, flat: 0 },
    [StageSceneEnum.HOME]: { x: 0.262, y: 0.7, z: 0, size: 0.98, flat: -1 }
} as const;
const FLAT_SHORT = 0.04;
const FLAT = Math.PI / 2 - FLAT_SHORT;
const BOB = { speed: 1.3, height: 0.035 };
const TUMBLE_SPEED = 0.7;
const HOP = { depth: 0.5, homing: 0.5, height: 0.04 };
const BLEND = { homing: { from: 0.62, to: 1 }, passing: { from: 0.12, to: 0.88 } };

const place = new Vector3();
const nextPlace = new Vector3();
const turn = new Quaternion();
const nextTurn = new Quaternion();
const euler = new Euler();

const holdAt = (scene: StageSceneEnum, seconds: number, position: Vector3, rotation: Quaternion): number => {
    const { x, y, z, size, flat } = HOLDS[scene];

    position.set(x, y + Math.sin(seconds * BOB.speed) * BOB.height * (1 + Math.min(0, flat)), z);
    rotation.setFromEuler(euler.set(flat * FLAT, (1 - Math.abs(flat)) * Math.sin(seconds * TUMBLE_SPEED) * 0.75, 0));

    return size;
};

export const placeKeepsake = (coin: Object3D, { from, local, seconds, to }: StageMoment) => {
    const isHoming = to === StageSceneEnum.HOME;
    const span = isHoming ? BLEND.homing : BLEND.passing;
    const blend = MathUtils.smootherstep(local, span.from, span.to);
    const size = holdAt(from, seconds, place, turn);
    const nextSize = holdAt(to, seconds, nextPlace, nextTurn);
    const hop = Math.sin(Math.PI * blend);

    coin.position.copy(place).lerp(nextPlace, blend);
    coin.position.y += hop * (isHoming ? HOP.homing : HOP.height);
    coin.position.z += hop * HOP.depth;
    coin.quaternion.copy(turn).slerp(nextTurn, blend);
    coin.scale.setScalar(size + (nextSize - size) * blend);
};
