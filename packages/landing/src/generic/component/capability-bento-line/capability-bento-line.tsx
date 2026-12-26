import Link from 'next/link';

import type { ReactNode } from 'react';

interface Props {
    readonly children: ReactNode;
    readonly href: string;
    readonly icon: ReactNode;
    readonly title: ReactNode;
}

export const CapabilityBentoLine = ({ children, href, icon, title }: Props) => (
    <Link className="bento-line" href={href}>
        <span aria-hidden="true" className="bento-line-icon">
            {icon}
        </span>
        <h3 className="bento-cell-title">{title}</h3>
        <p className="bento-cell-body">{children}</p>
    </Link>
);
