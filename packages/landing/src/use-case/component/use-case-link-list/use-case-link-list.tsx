import Link from 'next/link';

import { PILLAR_CLASS_NAME } from '../../../feature/constant/pillar-class-name.constant';
import { getI18nInstance } from '../../../i18n/app-router-i18n';

import type { UseCaseMetadataInterface } from '../../interface/use-case-metadata.interface';

interface Props {
    readonly locale: string;
    readonly entries: readonly Pick<UseCaseMetadataInterface, 'pillar' | 'slug' | 'title'>[];
}

export const UseCaseLinkList = ({ locale, entries }: Props) => {
    const i18n = getI18nInstance(locale);

    return (
        <div className="uc-link-list-frame">
            <ul className="uc-link-list">
                {entries.map(useCase => (
                    <li className={PILLAR_CLASS_NAME[useCase.pillar]} key={useCase.slug}>
                        <Link className="uc-link-list-item" href={`/${locale}/use-cases/${useCase.slug}`}>
                            <span aria-hidden="true" className="uc-link-list-dot" />
                            {i18n._(useCase.title)}
                        </Link>
                    </li>
                ))}
            </ul>
        </div>
    );
};
