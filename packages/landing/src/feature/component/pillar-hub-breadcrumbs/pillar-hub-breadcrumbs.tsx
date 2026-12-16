import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';

import { getI18nInstance } from '../../../i18n/app-router-i18n';

import type { ReactNode } from 'react';

interface Props {
    readonly locale: string;
    readonly current: ReactNode;
    readonly children?: ReactNode;
}

export const PillarHubBreadcrumbs = ({ locale, current, children }: Props) => (
    <nav aria-label={t(getI18nInstance(locale))`Breadcrumb`} className="text-sm text-muted-foreground">
        <ol className="flex flex-wrap items-center gap-1.5">
            <li>
                <Link className="hover:text-foreground transition-colors" href={`/${locale}`}>
                    <Trans>Home</Trans>
                </Link>
            </li>
            <li aria-hidden>›</li>
            {children}
            <li aria-current="page" className="text-pillar font-medium">
                {current}
            </li>
        </ol>
    </nav>
);
