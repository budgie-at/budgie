import type { UseCaseSceneDetailEnum } from '../../enum/use-case-scene-detail.enum';
import type { ReactNode } from 'react';

interface Props {
    readonly detail: UseCaseSceneDetailEnum;
    readonly children: ReactNode;
}

export const UseCaseSceneDetail = ({ detail, children }: Props) => (
    <div className="uc-scene-detail" data-detail={detail}>
        <div className="uc-scene-detail-shot">{children}</div>
    </div>
);
