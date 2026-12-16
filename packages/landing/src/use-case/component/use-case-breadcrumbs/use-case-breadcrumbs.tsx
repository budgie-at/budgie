import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';

import { getI18nInstance } from '../../../i18n/app-router-i18n';

import type { ReactNode } from 'react';

interface Props {
    readonly locale: string;
    readonly current: ReactNode;
}

export const UseCaseBreadcrumbs = ({ locale, current }: Props) => (
    <nav aria-label={t(getI18nInstance(locale))`Breadcrumb`} className="text-sm text-muted-foreground">
        <ol className="flex flex-wrap items-center gap-1.5">
            <li>
                <Link className="transition-colors hover:text-foreground" href={`/${locale}`}>
                    <Trans>Home</Trans>
                </Link>
            </li>
            <li aria-hidden="true">›</li>
            <li>
                <Link className="transition-colors hover:text-foreground" href={`/${locale}/use-cases`}>
                    <Trans>Use cases</Trans>
                </Link>
            </li>
            <li aria-hidden="true">›</li>
            <li aria-current="page" className="font-medium text-pillar">
                {current}
            </li>
        </ol>
    </nav>
);
