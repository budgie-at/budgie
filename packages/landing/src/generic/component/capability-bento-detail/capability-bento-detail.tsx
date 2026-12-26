import Link from 'next/link';

import { AppShot } from '../app-shot/app-shot';

import type { ReactNode } from 'react';

interface Props {
    readonly alt: string;
    readonly children: ReactNode;
    readonly from: string;
    readonly href: string;
    readonly locale: string;
    readonly scene: string;
    readonly slug: string;
    readonly title: ReactNode;
}

export const CapabilityBentoDetail = ({ alt, children, from, href, locale, scene, slug, title }: Props) => {
    const detailStyle = { translate: `0 -${from}` };

    return (
        <Link className="bento-cell bento-cell-detail" href={href}>
            <div className="bento-cell-copy">
                <h3 className="bento-cell-title">{title}</h3>
                <p className="bento-cell-body">{children}</p>
            </div>

            <div className="bento-detail">
                <div className="bento-detail-inner" style={detailStyle}>
                    <AppShot alt={alt} locale={locale} scene={scene} sizes="(min-width: 1024px) 32rem, 100vw" slug={slug} />
                </div>
            </div>
        </Link>
    );
};
