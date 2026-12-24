import { isDefined } from '@rnw-community/shared';

import type { ReactNode } from 'react';

interface Props {
    readonly id?: string;
    readonly children: ReactNode;
}

export const PillarHubSection = ({ id, children }: Props) => (
    <section className="w-full py-12 md:py-16">
        <div className="container scroll-mt-16 space-y-6 focus:outline-none" id={id} {...(isDefined(id) && { tabIndex: -1 })}>
            {children}
        </div>
    </section>
);
