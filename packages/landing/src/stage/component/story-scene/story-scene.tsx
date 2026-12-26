import { isDefined } from '@rnw-community/shared';

import { StageSceneEnum } from '../../enum/stage-scene.enum';

import type { ReactNode } from 'react';

interface Props {
    readonly children: ReactNode;
    readonly label?: ReactNode;
    readonly picture?: ReactNode;
    readonly rest?: string;
    readonly scene: StageSceneEnum;
}

export const StoryScene = ({ children, label, picture, rest, scene }: Props) => {
    const name = StageSceneEnum[scene].toLowerCase();
    const isFirst = scene === StageSceneEnum.LAMP;
    const fetchPriority = isFirst ? 'high' : 'low';
    const loading = isFirst ? 'eager' : 'lazy';

    return (
        <section className={`story-scene story-scene-${name}`} data-scene={scene}>
            <div className="story-still">
                <div>
                    <picture>
                        {isDefined(rest) ? (
                            <>
                                <source
                                    media="(prefers-reduced-motion: reduce) and (max-aspect-ratio: 9/10), (scripting: none) and (max-aspect-ratio: 9/10)"
                                    srcSet={`${rest}-tall.avif`}
                                />
                                <source media="(prefers-reduced-motion: reduce), (scripting: none)" srcSet={`${rest}-wide.avif`} />
                            </>
                        ) : null}
                        <source media="(max-aspect-ratio: 9/10)" srcSet={`/stage/${name}-tall.avif`} />
                        <img alt="" decoding="async" fetchPriority={fetchPriority} loading={loading} src={`/stage/${name}-wide.avif`} />
                    </picture>
                    {picture}
                </div>
            </div>

            <div className="story-hold">
                <div className="story-copy">{children}</div>
                {isDefined(label) ? <p className="story-label">{label}</p> : null}
            </div>
        </section>
    );
};
