'use client';

import Link from 'next/link';

import type { ReactNode } from 'react';

interface Props {
    readonly href: string;
    readonly targetId: string;
    readonly children: ReactNode;
}

export const UseCaseHeroJump = ({ href, targetId, children }: Props) => {
    const handleNavigate = () => {
        document.getElementById(targetId)?.focus({ preventScroll: true });
    };

    return (
        <Link className="uc-hero-jump" href={href} onNavigate={handleNavigate}>
            {children}
        </Link>
    );
};
