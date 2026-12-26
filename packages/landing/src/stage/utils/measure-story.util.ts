import { isDefined, isNumber } from '@rnw-community/shared';

import { OPEN_ROOM } from '../constant/open-room.constant';
import { StageSceneEnum } from '../enum/stage-scene.enum';

import type { StoryMeasureInterface } from '../interface/story-measure.interface';
import type { StoryRoomInterface } from '../interface/story-room.interface';

const HEADER = 72;
const GAP = 16;
const MIN_BAND = 80;
const WIDE_COPY = 0.6;
const SETTLE = 0.2;
const STORM_AT = 0.5;
const SCENES = Object.values(StageSceneEnum).filter(isNumber);

const measureRoom = (scene: HTMLElement | null, height: number): StoryRoomInterface => {
    const copy = scene?.querySelector<HTMLElement>('.story-copy');
    const hold = copy?.parentElement;

    if (!isDefined(scene) || !isDefined(copy) || !isDefined(hold)) {
        return OPEN_ROOM;
    }

    const width = scene.offsetWidth;
    const left = hold.offsetLeft + copy.offsetLeft;
    const right = left + copy.offsetWidth;

    if (copy.offsetWidth > width * WIDE_COPY || Math.abs(left + right - width) < GAP) {
        const bottom = Math.max(copy.offsetTop - GAP, HEADER + MIN_BAND);

        return { halfHeight: (bottom - HEADER) / height, halfWidth: 1, x: 0, y: 1 - (HEADER + bottom) / height };
    }

    const isCopyFirst = left < width - right;

    return {
        halfHeight: (height - HEADER) / height,
        halfWidth: (isCopyFirst ? width - right : left) / width,
        x: isCopyFirst ? right / width : left / width - 1,
        y: -HEADER / height
    };
};

export const measureStory = (story: HTMLElement, height: number): StoryMeasureInterface => {
    const top = story.getBoundingClientRect().top + window.scrollY;
    const end = top + story.offsetHeight - height;
    const scenes = SCENES.map(scene => story.querySelector<HTMLElement>(`[data-scene="${scene}"]`));
    const stops = scenes.map(scene =>
        isDefined(scene) && scene !== scenes[StageSceneEnum.LAMP]
            ? Math.min(end, top + scene.offsetTop + Math.min((scene.offsetHeight - height) / 2, height * SETTLE))
            : top
    );

    return {
        rooms: scenes.map(scene => measureRoom(scene, height)),
        stops: stops.with(StageSceneEnum.STORM, top + ((stops[StageSceneEnum.PHONE] ?? top) - top) * STORM_AT)
    };
};
