import { Trans } from '@lingui/react/macro';
import Link from 'next/link';

import { PillarHubBreadcrumbs } from '../../../feature/component/pillar-hub-breadcrumbs/pillar-hub-breadcrumbs';

import type { ReactNode } from 'react';

interface Props {
    readonly locale: string;
    readonly current: ReactNode;
}

export const UseCaseBreadcrumbs = ({ locale, current }: Props) => (
    <PillarHubBreadcrumbs locale={locale} current={current}>
        <li>
            <Link className="transition-colors hover:text-foreground" href={`/${locale}/use-cases`}>
                <Trans>Use cases</Trans>
            </Link>
        </li>
        <li aria-hidden>›</li>
    </PillarHubBreadcrumbs>
);
