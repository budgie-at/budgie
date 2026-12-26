import { isDefined } from '@rnw-community/shared';

import { StageSceneEnum } from '../enum/stage-scene.enum';

import { listenStory } from './listen-story.util';
import { measureStory } from './measure-story.util';
import { measureWindow } from './measure-window.util';

import type { StoryRoomInterface } from '../interface/story-room.interface';
import type { StorySessionInterface } from '../interface/story-session.interface';

const MIN_PIXEL_RATIO = 1;
const PIXEL_RATIO_STEP = 0.6;
const PULSE = 0.1;
const RELIEF = 0.9;
const SLOW_FRAME = 0.022;
const SLOW_LIMIT = 24;
const MAX_DELTA = 0.05;
const SETTLE_FRAMES = 90;
const RING_HOLE = 0.53;
const COVERED = { rootMargin: '-45% 0px 0px' as const };

const readProgress = (stops: readonly number[], scroll: number): number => {
    const next = stops.findIndex(stop => stop > scroll);

    if (next === 0) {
        return 0;
    }

    if (next === -1) {
        return stops.length - 1;
    }

    const from = stops[next - 1] ?? 0;
    const to = stops[next] ?? from + 1;

    return next - 1 + (scroll - from) / (to - from);
};

const placeLabel = (story: HTMLElement, canvas: HTMLCanvasElement, ring?: StoryRoomInterface) => {
    const label = story.querySelector<HTMLElement>('.story-label')?.parentElement;

    if (isDefined(ring)) {
        const height = measureWindow(canvas);

        story.style.setProperty('--ring-x', `${((ring.x + 1) * canvas.clientWidth) / 2 - (label?.offsetLeft ?? 0)}px`);
        story.style.setProperty('--ring-y', `${((1 - ring.y) * height) / 2}px`);
        story.style.setProperty(
            '--ring-reach',
            `${(Math.min(ring.halfWidth * canvas.clientWidth, ring.halfHeight * height) / 2) * RING_HOLE}px`
        );
    }
};

export const runStory = (session: StorySessionInterface) => {
    const { canvas, isPaused, pixelRatio, signal, stage, story } = session;
    let measure = measureStory(story, measureWindow(canvas));
    let frame = 0;
    let last = 0;
    let seconds = 0;
    let slow = 0;
    let pulse = 0;
    let strain = 0;
    let ratio = pixelRatio;
    let isPaced = false;
    let still = 0;
    let goal = 0;
    let isSeen = true;

    const pace = (delta: number) => {
        pulse += (delta - pulse) * PULSE;
        slow = delta > SLOW_FRAME ? slow + 1 : Math.max(0, slow - 1);

        if (isPaced || slow <= SLOW_LIMIT) {
            return;
        }

        isPaced = strain > 0;

        if (!isPaced || pulse > strain * RELIEF) {
            ratio = isPaced ? pixelRatio : Math.max(MIN_PIXEL_RATIO, pixelRatio * PIXEL_RATIO_STEP);
            strain = pulse;
            slow = 0;
            stage.resize(ratio);
        }
    };
    const tick = (now: number) => {
        const delta = Math.max(0, Math.min((now - last) / 1000, MAX_DELTA));
        const next = readProgress(measure.stops, window.scrollY);

        last = now;
        seconds += isPaused() ? 0 : delta;
        still = isPaused() && next === goal ? still + 1 : 0;
        goal = next;

        frame = still < SETTLE_FRAMES ? requestAnimationFrame(tick) : 0;

        if (frame > 0) {
            pace(delta);
            stage.seek(goal, false);
            stage.draw(seconds, delta);
        }
    };
    const run = () => {
        cancelAnimationFrame(frame);

        if (isSeen && !document.hidden) {
            last = performance.now();
            frame = requestAnimationFrame(tick);
        }
    };
    const resume = () => {
        if (frame === 0) {
            run();
        }
    };
    const settle = () => {
        measure = measureStory(story, measureWindow(canvas));
        still = 0;
        placeLabel(story, canvas, measure.rooms[StageSceneEnum.RING]);
        stage.resize(ratio);
        stage.frame(measure.rooms);
        stage.seek(readProgress(measure.stops, window.scrollY), true);
        stage.draw(seconds, 0);
        resume();
    };
    const observer = new IntersectionObserver(entries => {
        isSeen = entries.at(-1)?.isIntersecting ?? isSeen;
        run();
    }, COVERED);
    const sizes = new ResizeObserver(settle);
    const stop = () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
        sizes.disconnect();
    };

    signal.addEventListener('abort', stop);
    story.setAttribute('data-live', '');
    observer.observe(story);
    sizes.observe(canvas);
    sizes.observe(story);
    document.addEventListener('visibilitychange', run, { signal });
    window.addEventListener('scroll', resume, { passive: true, signal });
    story.addEventListener('click', resume, { signal });
    listenStory(session);
};
