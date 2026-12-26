import type { Color, IUniform, Vector2, Vector3 } from 'three';

export interface StageLightsInterface {
    readonly [name: string]: IUniform;
    readonly uFill: IUniform<Color>;
    readonly uFog: IUniform<Color>;
    readonly uFogRange: IUniform<Vector2>;
    readonly uGlow: IUniform<Color>;
    readonly uHaze: IUniform<Color>;
    readonly uInk: IUniform<Color>;
    readonly uKey: IUniform<Color>;
    readonly uPointer: IUniform<Vector3>;
    readonly uRim: IUniform<Color>;
    readonly uTime: IUniform<number>;
}
