import { isDefined } from '@rnw-community/shared';

import { UseCaseSceneFitEnum } from '../../enum/use-case-scene-fit.enum';
import { UseCaseMotif } from '../use-case-motif/use-case-motif';

import type { UseCaseMotifEnum } from '../../enum/use-case-motif.enum';
import type { ReactNode } from 'react';

interface Props {
    readonly motif: UseCaseMotifEnum;
    readonly caption?: ReactNode;
    readonly children: ReactNode;
    readonly fit?: UseCaseSceneFitEnum;
}

export const UseCaseScene = ({ motif, caption, children, fit = UseCaseSceneFitEnum.CROP }: Props) => (
    <figure className="uc-scene">
        <div className="uc-scene-stage" data-fit={fit}>
            <span aria-hidden="true" className="uc-scene-glow" />
            <span aria-hidden="true" className="uc-scene-grid" />
            <svg aria-hidden="true" className="uc-scene-motif" focusable="false" viewBox="0 0 240 240">
                <UseCaseMotif motif={motif} />
            </svg>
            <div className="uc-scene-phone">{children}</div>
        </div>
        {isDefined(caption) && <figcaption className="uc-scene-caption">{caption}</figcaption>}
    </figure>
);
