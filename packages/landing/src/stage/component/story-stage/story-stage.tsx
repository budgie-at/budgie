'use client';

import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Sparkles } from 'reicon-react';

import { emptyFn, isDefined } from '@rnw-community/shared';

import { wakeStory } from '../../utils/wake-story.util';

import type { StoryControlsInterface } from '../../interface/story-controls.interface';

interface Props {
    readonly screens: readonly string[];
}

const STILL_QUERY = '(prefers-reduced-motion:reduce)';

export const StoryStage = ({ screens }: Props) => {
    const { t } = useLingui();
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const controlsRef = useRef<StoryControlsInterface | null>(null);
    const [isPaused, setIsPaused] = useState(false);

    useEffect(() => {
        const canvas = canvasRef.current;
        const story = canvas?.closest<HTMLElement>('.story');
        const stillness = window.matchMedia(STILL_QUERY);

        if (!isDefined(canvas) || !isDefined(story)) {
            return emptyFn;
        }

        const sleep = () => {
            controlsRef.current?.sleep();
            controlsRef.current = null;
            setIsPaused(false);
        };
        const handleStillness = () => {
            sleep();
            controlsRef.current = stillness.matches ? null : wakeStory(story, canvas, screens);
        };

        handleStillness();
        stillness.addEventListener('change', handleStillness);

        return () => {
            stillness.removeEventListener('change', handleStillness);
            sleep();
        };
    }, [screens]);

    const handleRub = () => {
        controlsRef.current?.pause(false);
        controlsRef.current?.rub();
        setIsPaused(false);
    };

    const handlePause = () => {
        controlsRef.current?.pause(!isPaused);
        setIsPaused(!isPaused);
    };

    const PauseIcon = isPaused ? Play : Pause;

    return (
        <>
            <div className="story-stage">
                <canvas aria-hidden="true" ref={canvasRef} />
            </div>

            <div className="story-tools">
                <button className="story-rub" onClick={handleRub} type="button">
                    <Sparkles aria-hidden="true" className="size-4" />
                    <span className="story-rub-text">
                        <Trans>Rub the lamp</Trans>
                    </span>
                </button>

                <button
                    aria-label={t`Pause the animation`}
                    aria-pressed={isPaused}
                    className="story-pause"
                    onClick={handlePause}
                    type="button"
                >
                    <PauseIcon aria-hidden="true" className="size-4" weight={'Filled' as const} />
                </button>
            </div>
        </>
    );
};
