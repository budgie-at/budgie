export interface StageShotInterface {
    readonly azimuth: number;
    readonly category: number;
    readonly elevation: number;
    readonly fill: string;
    readonly fog: { readonly near: number; readonly far: number };
    readonly glow: string;
    readonly haze: string;
    readonly ink: string;
    readonly key: string;
    readonly loose: number;
    readonly path: { readonly lift: number; readonly land: number; readonly swell: number; readonly order: number };
    readonly rim: string;
    readonly smoke: number;
    readonly target: { readonly x: number; readonly y: number; readonly z: number };
    readonly wide: { readonly width: number; readonly height: number };
    readonly tall: { readonly width: number; readonly height: number };
}
