import type { StoryRoomInterface } from './story-room.interface';

export interface StageInterface {
    readonly draw: (seconds: number, delta: number) => void;
    readonly frame: (rooms: readonly StoryRoomInterface[]) => void;
    readonly isOnLamp: () => boolean;
    readonly point: (x: number, y: number, strength: number) => void;
    readonly resize: (pixelRatio: number) => void;
    readonly rub: (strength: number) => void;
    readonly seek: (progress: number, instant: boolean) => void;
    readonly warmUp: () => Promise<void>;
}
