import type { createCoins } from '../utils/create-coins.util';
import type { createLamp } from '../utils/create-lamp.util';
import type { createLights } from '../utils/create-lights.util';
import type { createPhone } from '../utils/create-phone.util';
import type { createPour } from '../utils/create-pour.util';
import type { createSet } from '../utils/create-set.util';
import type { PerspectiveCamera } from 'three';

export interface StagePartsInterface {
    readonly camera: PerspectiveCamera;
    readonly coins: ReturnType<typeof createCoins>;
    readonly lamp: ReturnType<typeof createLamp>;
    readonly lights: ReturnType<typeof createLights>;
    readonly phone: ReturnType<typeof createPhone>;
    readonly pour: ReturnType<typeof createPour>;
    readonly set: ReturnType<typeof createSet>;
}
