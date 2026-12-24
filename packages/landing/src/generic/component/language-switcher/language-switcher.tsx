'use client';

import { Trans } from '@lingui/react/macro';
import { useParams, usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Language } from 'reicon-react';

import { emptyFn, isDefined } from '@rnw-community/shared';

import { SUPPORTED_LOCALES as locales } from '../../../i18n/supported-locales.constant.mjs';
import { LanguageSwitcherItem } from '../language-switcher-item/language-switcher-item';

interface Props {
    readonly onSelect?: () => void;
}

export const LanguageSwitcher = ({ onSelect }: Props) => {
    const pathname = usePathname();
    const { lang } = useParams<{ lang: string }>();
    const [openedAtPathname, setOpenedAtPathname] = useState<string | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const isOpen = openedAtPathname === pathname;

    const segments = pathname.split('/');

    useEffect(() => {
        if (!isOpen) {
            return emptyFn;
        }

        const handlePointerDown = (event: PointerEvent): void => {
            const container = containerRef.current;

            if (isDefined(container) && event.target instanceof Node && !container.contains(event.target)) {
                setOpenedAtPathname(null);
            }
        };

        const handleKeyDown = (event: KeyboardEvent): void => {
            if (event.key.toLowerCase() === 'escape') {
                setOpenedAtPathname(null);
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
        setOpenedAtPathname(current => (current === pathname ? null : pathname));
    };

    const handleSelect = (): void => {
        setOpenedAtPathname(null);
        onSelect?.();
    };

    return (
        <div className="relative @max-[19rem]:static" ref={containerRef}>
            <button
                aria-expanded={isOpen}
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
                <ul className="absolute right-0 z-50 mt-2 min-w-36 rounded-md border bg-popover p-1 text-popover-foreground shadow-md @max-[19rem]:right-[max(1rem,env(safe-area-inset-right))] @max-[19rem]:max-h-[50dvh] @max-[19rem]:min-w-[min(9rem,calc(100cqw-2rem))] @max-[19rem]:max-w-[calc(100cqw-2rem)] @max-[19rem]:overflow-y-auto">
                    {locales.map(locale => (
                        <LanguageSwitcherItem
                            key={locale}
                            href={[segments[0], locale, ...segments.slice(2)].join('/')}
                            isCurrent={locale === lang}
                            locale={locale}
                            onSelect={handleSelect}
                        />
                    ))}
                </ul>
            ) : null}
        </div>
    );
};
