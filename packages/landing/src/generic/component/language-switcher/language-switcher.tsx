'use client';

import { Trans } from '@lingui/react/macro';
import { useParams, usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Language } from 'reicon-react';

import { emptyFn, isDefined } from '@rnw-community/shared';

import { SUPPORTED_LOCALES as locales } from '../../../i18n/supported-locales.constant.mjs';
import { LanguageSwitcherItem } from '../language-switcher-item/language-switcher-item';

export const LanguageSwitcher = () => {
    const pathname = usePathname();
    const { lang } = useParams<{ lang: string }>();
    const [openPathname, setOpenPathname] = useState<string | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const isOpen = openPathname === pathname;
    const segments = pathname.split('/');

    useEffect(() => {
        if (!isOpen) {
            return emptyFn;
        }

        const handlePointerDown = (event: PointerEvent): void => {
            const container = containerRef.current;

            if (isDefined(container) && event.target instanceof Node && !container.contains(event.target)) {
                setOpenPathname(null);
            }
        };

        const handleKeyDown = (event: KeyboardEvent): void => {
            if (event.key.toLowerCase() === 'escape') {
                setOpenPathname(null);
                buttonRef.current?.focus();
            }
        };

        document.addEventListener('pointerdown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);

        return (): void => {
            document.removeEventListener('pointerdown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [isOpen]);

    const handleToggle = (): void => {
        setOpenPathname(previous => (previous === pathname ? null : pathname));
    };

    const handleClose = (): void => {
        setOpenPathname(null);
    };

    return (
        <div className="relative" ref={containerRef}>
            <button
                aria-expanded={isOpen}
                aria-haspopup="menu"
                className="flex size-10 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                onClick={handleToggle}
                ref={buttonRef}
                type="button"
            >
                <Language className="size-[18px]" />

                <span className="sr-only">
                    <Trans>Switch language</Trans>
                </span>
            </button>

            {isOpen ? (
                <ul className="absolute right-0 z-50 mt-2 min-w-36 rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
                    {locales.map(locale => (
                        <LanguageSwitcherItem
                            key={locale}
                            href={[segments[0], locale, ...segments.slice(2)].join('/')}
                            isCurrent={locale === lang}
                            locale={locale}
                            onSelect={handleClose}
                        />
                    ))}
                </ul>
            ) : null}
        </div>
    );
};
