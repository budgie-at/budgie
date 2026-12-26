import type { StoryRoomInterface } from './story-room.interface';

export interface StoryMeasureInterface {
    readonly rooms: readonly StoryRoomInterface[];
    readonly stops: readonly number[];
}
