import Link from 'next/link';
import { ArrowRight } from 'reicon-react';

import { PILLAR_CLASS_NAME } from '../../../feature/constant/pillar-class-name.constant';
import { getI18nInstance } from '../../../i18n/app-router-i18n';
import { USE_CASE_REGISTRY } from '../../constant/use-case-registry.constant';
import { UseCaseMotif } from '../use-case-motif/use-case-motif';

interface Props {
    readonly locale: string;
}

export const UseCaseIndex = ({ locale }: Props) => {
    const i18n = getI18nInstance(locale);

    return (
        <ol className="uc-index">
            {USE_CASE_REGISTRY.map(useCase => (
                <li className={`uc-index-row ${PILLAR_CLASS_NAME[useCase.pillar]}`} key={useCase.slug}>
                    <svg aria-hidden="true" className="uc-index-motif" focusable="false" viewBox="0 0 240 240">
                        <UseCaseMotif motif={useCase.motif} />
                    </svg>
                    <span className="min-w-0">
                        <Link className="uc-index-link" href={`/${locale}/use-cases/${useCase.slug}`}>
                            {i18n._(useCase.title)}
                        </Link>
                        <span className="uc-index-tagline">{i18n._(useCase.tagline)}</span>
                    </span>
                    <ArrowRight aria-hidden="true" className="uc-index-arrow" />
                </li>
            ))}
        </ol>
    );
};
