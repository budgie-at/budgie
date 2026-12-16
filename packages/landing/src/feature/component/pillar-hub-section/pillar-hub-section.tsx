import type { ReactNode } from 'react';

interface Props {
    readonly id?: string;
    readonly children: ReactNode;
}

export const PillarHubSection = ({ id, children }: Props) => (
    <section className="w-full scroll-mt-16 py-12 md:py-16" id={id}>
        <div className="container space-y-6">{children}</div>
    </section>
);
