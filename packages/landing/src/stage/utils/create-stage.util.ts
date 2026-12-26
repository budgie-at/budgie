import { LinearSRGBColorSpace, Material, MathUtils, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';

import { STAGE_SHOTS } from '../constant/stage-shots.constant';
import { StageSceneEnum } from '../enum/stage-scene.enum';

import { aimCamera } from './aim-camera.util';
import { createCoins } from './create-coins.util';
import { createLamp } from './create-lamp.util';
import { createLights } from './create-lights.util';
import { createPhone } from './create-phone.util';
import { createPour } from './create-pour.util';
import { createSet } from './create-set.util';
import { measureWindow } from './measure-window.util';
import { placeKeepsake } from './place-keepsake.util';
import { poseCoins } from './pose-coins.util';
import { poseLamp } from './pose-lamp.util';
import { posePhone } from './pose-phone.util';
import { StageMoment } from './stage-moment.util';

import type { StageOptionsInterface } from '../interface/stage-options.interface';
import type { StagePartsInterface } from '../interface/stage-parts.interface';
import type { StageInterface } from '../interface/stage.interface';
import type { Object3D } from 'three';

const FIELD_OF_VIEW = 32;
const LAMP_REACH = 0.5;
const LIGHT_BLEND = { from: 0.1, to: 0.9 };

export const createStage = async (options: StageOptionsInterface): Promise<StageInterface> => {
    const { canvas, signal } = options;
    const renderer = new WebGLRenderer({ antialias: true, canvas, powerPreference: 'high-performance' });
    const scene = new Scene();
    const lights = createLights();
    const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 60);
    const enter = async (...objects: readonly Object3D[]) => {
        scene.add(...objects);
        await renderer.compileAsync(scene, camera);
        signal.throwIfAborted();
    };

    signal.addEventListener('abort', () => {
        scene.traverse(object => {
            if (object instanceof Mesh && object.material instanceof Material) {
                object.material.dispose();
            }
        });
        renderer.dispose();
        renderer.setDrawingBufferSize(1, 1, 1);
    });
    renderer.outputColorSpace = LinearSRGBColorSpace;

    const coins = createCoins(options.coins, new Uint8Array(options.land), lights.uniforms);

    await enter(coins.mesh);

    const lamp = createLamp(options.lamp, lights.uniforms);

    await enter(lamp.group, lamp.coin);

    const phone = createPhone(options.pictures, lights.uniforms);

    await enter(phone.group);

    const pour = createPour(lights.uniforms);
    const set = createSet(lights.uniforms);

    await enter(pour.mesh, ...set.meshes);

    const parts: StagePartsInterface = { camera, coins, lamp, lights, phone, pour, set };
    const moment = new StageMoment(lights.uniforms.uPointer.value);
    const spot = new Vector3();

    const draw = (seconds: number, delta: number) => {
        moment.advance(seconds, delta);

        if (delta > 0) {
            parts.phone.upload(renderer);
        }

        parts.lights.uniforms.uTime.value = moment.seconds;
        parts.lights.blend(moment.from, MathUtils.smootherstep(moment.local, LIGHT_BLEND.from, LIGHT_BLEND.to));
        aimCamera(parts, moment);
        poseLamp(parts.lamp, moment);
        posePhone(parts, moment);
        placeKeepsake(parts.lamp.coin, moment);
        poseCoins(parts.coins, moment);
        parts.set.show(moment.progress, moment.seconds);
        renderer.render(scene, parts.camera);
    };

    const isOnLamp = () => {
        const { group } = parts.lamp;

        spot.set(group.position.x, group.position.y, 0).project(parts.camera);

        return (
            group.visible &&
            Math.abs(moment.progress - Math.round(moment.progress / StageSceneEnum.HOME) * StageSceneEnum.HOME) < 0.35 &&
            Math.hypot((moment.aim.x - spot.x) * moment.aspect, (moment.aim.y - spot.y) * moment.bleed) < LAMP_REACH
        );
    };

    const resize = (ratio: number) => {
        const { clientHeight, clientWidth } = canvas;
        const height = measureWindow(canvas);

        moment.aspect = clientWidth / height;
        moment.bleed = clientHeight / height;
        parts.set.backdropUniforms.uFrame.value.set(moment.aspect, moment.bleed);
        renderer.setDrawingBufferSize(clientWidth, clientHeight, ratio);
    };

    Object.keys(STAGE_SHOTS).forEach((_, index) => {
        moment.seek(index + 0.5, true);
        draw(0, 0);
    });
    moment.rewind();

    return {
        isOnLamp,
        draw,
        frame: rooms => {
            moment.rooms = rooms;
        },
        point: (x, y, strength) => void moment.aim.set(x, y, strength),
        resize,
        rub: strength => void moment.rub(strength),
        seek: (progress, instant) => void moment.seek(progress, instant)
    };
};
