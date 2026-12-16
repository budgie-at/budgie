import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { ArrowRight } from 'reicon-react';

interface Props {
    readonly locale: string;
}

export const UseCaseSecurityLink = ({ locale }: Props) => (
    <Link className="uc-context-link" href={`/${locale}/security#settings`}>
        <Trans>Check your security settings</Trans>
        <ArrowRight aria-hidden="true" className="size-4" />
    </Link>
);
