import { isDefined } from '@rnw-community/shared';

import type { StorySessionInterface } from '../interface/story-session.interface';

const RUB_SCALE = 0.0022;

export const listenStory = ({ canvas, isPaused, signal, stage, story }: StorySessionInterface) => {
    const listen = { passive: true, signal };
    let last: PointerEvent | null = null;

    const release = () => {
        last = null;
        stage.point(0, 0, 0);
    };
    const handlePointer = (event: PointerEvent) => {
        if (isPaused() || !event.isPrimary) {
            last = null;

            return;
        }

        const { height, left, top, width } = canvas.getBoundingClientRect();
        const travel = isDefined(last) ? Math.hypot(event.clientX - last.clientX, event.clientY - last.clientY) : 0;

        stage.point(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2, 1);
        last = event;

        if (stage.isOnLamp()) {
            stage.rub(travel * RUB_SCALE);
        }
    };
    const handleDown = (event: PointerEvent) => {
        handlePointer(event);

        if (!isPaused() && event.isPrimary && stage.isOnLamp()) {
            stage.rub(1);
        }
    };
    const handleUp = (event: PointerEvent) => {
        if (event.pointerType !== 'mouse') {
            release();
        }
    };

    story.addEventListener('pointermove', handlePointer, listen);
    story.addEventListener('pointerdown', handleDown, listen);
    story.addEventListener('pointerleave', release, listen);
    story.addEventListener('pointerup', handleUp, listen);
    story.addEventListener('pointercancel', release, listen);
};
