import { Trans, useLingui } from '@lingui/react/macro';
import { ArrowUpRight } from 'reicon-react';

import type { ReactNode } from 'react';

interface Props {
    readonly children: ReactNode;
    readonly className?: string;
}

export const DonateLink = ({ children, className }: Props) => {
    const { i18n } = useLingui();
    const href = i18n.locale === 'uk' ? 'https://savelife.in.ua/donate/' : 'https://savelife.in.ua/en/donate-en/';

    return (
        <a className={className} href={href} rel="noopener noreferrer" target="_blank">
            {children}
            <ArrowUpRight aria-hidden="true" className="size-[1.15em] shrink-0" />
            <span className="sr-only">
                <Trans>(opens in a new tab)</Trans>
            </span>
        </a>
    );
};
