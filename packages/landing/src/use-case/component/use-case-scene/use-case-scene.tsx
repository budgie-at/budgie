import { FeatureHeroFocusEnum } from '../../../feature/enum/feature-hero-focus.enum';
import { UseCaseMotif } from '../use-case-motif/use-case-motif';

import type { UseCaseMotifEnum } from '../../enum/use-case-motif.enum';
import type { ReactNode } from 'react';

interface Props {
    readonly motif: UseCaseMotifEnum;
    readonly caption: ReactNode;
    readonly children: ReactNode;
    readonly focus?: FeatureHeroFocusEnum;
}

export const UseCaseScene = ({ motif, caption, children, focus = FeatureHeroFocusEnum.TOP }: Props) => (
    <figure className="uc-scene">
        <div className="uc-scene-stage" data-focus={focus}>
            <span aria-hidden="true" className="uc-scene-glow" />
            <span aria-hidden="true" className="uc-scene-grid" />
            <svg aria-hidden="true" className="uc-scene-motif" focusable="false" viewBox="0 0 240 240">
                <UseCaseMotif motif={motif} />
            </svg>
            <div className="uc-scene-phone">{children}</div>
        </div>
        <figcaption className="uc-scene-caption">{caption}</figcaption>
    </figure>
);
