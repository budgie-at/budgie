import { runStory } from './run-story.util';

import type { StageInterface } from '../interface/stage.interface';
import type { StoryControlsInterface } from '../interface/story-controls.interface';

const PHONE_WIDTH = 900;
const PHONE_COINS = 1500;
const DESKTOP_COINS = 1800;
const MAX_PIXEL_RATIO = 2;

export const wakeStory = (story: HTMLElement, canvas: HTMLCanvasElement, screens: readonly string[]): StoryControlsInterface => {
    const abort = new AbortController();
    const { signal } = abort;
    const coins = window.innerWidth < PHONE_WIDTH ? PHONE_COINS : DESKTOP_COINS;
    const pixelRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
    let stage: StageInterface | null = null;
    let isPaused = false;

    const sleep = () => {
        if (signal.aborted) {
            return;
        }

        abort.abort();
        stage = null;
        story.removeAttribute('data-live');
    };
    const handleLost = (event: Event) => {
        event.preventDefault();
        sleep();
    };
    const wake = async () => {
        const { loadStage } = await import('./load-stage.util');
        const made = await loadStage({ canvas, coins, signal }, screens);

        stage = made;
        runStory({ canvas, isPaused: () => isPaused, pixelRatio, signal, stage: made, story });
    };

    canvas.addEventListener('webglcontextlost', handleLost, { signal });
    void wake().catch(sleep);

    return {
        pause: value => {
            isPaused = value;
        },
        rub: () => void stage?.rub(1),
        sleep
    };
};
