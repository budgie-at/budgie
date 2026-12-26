import Link from 'next/link';
import { ArrowUpRight } from 'reicon-react';

import type { ReactNode } from 'react';

interface Props {
    readonly href: string;
    readonly children: ReactNode;
}

export const ProofBandLink = ({ href, children }: Props) => (
    <Link className="pr-5 accent-link text-sm font-medium underline-offset-4 hover:underline" href={href}>
        {children}
        <ArrowUpRight aria-hidden="true" className="ml-1 -mr-5 inline size-4 align-[-0.15em]" />
    </Link>
);
