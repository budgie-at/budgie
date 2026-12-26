import { CircleGeometry, GLSL3, MathUtils, Mesh, PlaneGeometry, ShaderMaterial, SphereGeometry, Vector2, Vector3 } from 'three';

import { StageSceneEnum } from '../enum/stage-scene.enum';
import { BACKDROP_FRAGMENT, BACKDROP_VERTEX } from '../shader/backdrop.shader';
import { GLOBE_FRAGMENT } from '../shader/globe.shader';
import { PLINTH_FRAGMENT } from '../shader/plinth.shader';
import { SOLID_VERTEX } from '../shader/solid.shader';

import { swayTowers } from './sway-towers.util';

import type { StageLightsInterface } from '../interface/stage-lights.interface';

const GLOBE_RADIUS = 1.09;
const FLOOR_RADIUS = 1.9;
const PLINTH_DROP = -0.8;
const PLINTH_SINK = 0.4;
const GLOBE_SEGMENTS = { width: 64, height: 40 };
const GLOBE_WINDOW = { edge: 0.4, full: 0.08 };
const PLINTH_WINDOW = { enter: 0.6, full: 0.2, hold: 0.12, gone: 0.5 };

export const createSet = (lights: StageLightsInterface) => {
    const backdropUniforms = { ...lights, uFrame: { value: new Vector2(1, 1) }, uFocus: { value: new Vector3() }, uSmoke: { value: 0 } };
    const globeUniforms = { ...lights, uSolid: { value: 0 } };
    const plinthUniforms = { ...lights, uSolid: { value: 0 } };
    const backdrop = new Mesh(
        new PlaneGeometry(2, 2),
        new ShaderMaterial({
            depthWrite: false,
            fragmentShader: BACKDROP_FRAGMENT,
            glslVersion: GLSL3,
            uniforms: backdropUniforms,
            vertexShader: BACKDROP_VERTEX
        })
    );
    const globe = new Mesh(
        new SphereGeometry(GLOBE_RADIUS, GLOBE_SEGMENTS.width, GLOBE_SEGMENTS.height),
        new ShaderMaterial({
            fragmentShader: GLOBE_FRAGMENT,
            glslVersion: GLSL3,
            transparent: true,
            uniforms: globeUniforms,
            vertexShader: SOLID_VERTEX
        })
    );
    const plinth = new Mesh(
        new CircleGeometry(FLOOR_RADIUS, 48).rotateX(-Math.PI / 2),
        new ShaderMaterial({
            fragmentShader: PLINTH_FRAGMENT,
            glslVersion: GLSL3,
            transparent: true,
            uniforms: plinthUniforms,
            vertexShader: SOLID_VERTEX
        })
    );

    backdrop.frustumCulled = false;
    backdrop.renderOrder = -1;

    const show = (progress: number, seconds: number) => {
        const globeSolid =
            MathUtils.smootherstep(progress, StageSceneEnum.GLOBE - GLOBE_WINDOW.edge, StageSceneEnum.GLOBE - GLOBE_WINDOW.full) *
            (1 - MathUtils.smootherstep(progress, StageSceneEnum.GLOBE + GLOBE_WINDOW.full, StageSceneEnum.GLOBE + GLOBE_WINDOW.edge));
        const plinthSolid =
            MathUtils.smootherstep(progress, StageSceneEnum.TOWERS - PLINTH_WINDOW.enter, StageSceneEnum.TOWERS - PLINTH_WINDOW.full) *
            (1 - MathUtils.smootherstep(progress, StageSceneEnum.TOWERS + PLINTH_WINDOW.hold, StageSceneEnum.TOWERS + PLINTH_WINDOW.gone));

        globe.visible = globeSolid > 0;
        globeUniforms.uSolid.value = globeSolid;
        plinth.visible = plinthSolid > 0;
        plinth.position.y = PLINTH_DROP - (1 - plinthSolid) * PLINTH_SINK;
        plinth.rotation.y = swayTowers(seconds, progress - StageSceneEnum.TOWERS);
        plinthUniforms.uSolid.value = plinthSolid;
    };

    return { backdropUniforms, meshes: [backdrop, globe, plinth], show };
};
