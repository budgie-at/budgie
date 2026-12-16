import { UseCaseBoundaryItem } from '../use-case-boundary-item/use-case-boundary-item';

import type { ReactNode } from 'react';

interface Props {
    readonly heading: ReactNode;
    readonly children: ReactNode;
}

const UseCaseBoundaryRoot = ({ heading, children }: Props) => (
    <section className="w-full py-12 md:py-16">
        <div className="container">
            <aside className="uc-boundary">
                <h2 className="text-xl md:text-2xl font-bold tracking-tight text-balance">{heading}</h2>
                <ul className="uc-boundary-list">{children}</ul>
            </aside>
        </div>
    </section>
);

export const UseCaseBoundary = Object.assign(UseCaseBoundaryRoot, {
    Item: UseCaseBoundaryItem
});
