import Link from 'next/link';

import { getI18nInstance } from '../../../i18n/app-router-i18n';

import type { UseCaseMetadataInterface } from '../../interface/use-case-metadata.interface';

interface Props {
    readonly locale: string;
    readonly entries: readonly Pick<UseCaseMetadataInterface, 'slug' | 'title'>[];
}

export const UseCaseLinkList = ({ locale, entries }: Props) => {
    const i18n = getI18nInstance(locale);

    return (
        <div className="uc-link-list-frame">
            <ul className="uc-link-list">
                {entries.map(useCase => (
                    <li key={useCase.slug}>
                        <Link className="uc-link-list-item" href={`/${locale}/use-cases/${useCase.slug}`}>
                            {i18n._(useCase.title)}
                        </Link>
                    </li>
                ))}
            </ul>
        </div>
    );
};
