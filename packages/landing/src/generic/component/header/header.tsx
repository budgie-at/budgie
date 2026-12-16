'use client';

import { Trans, useLingui } from '@lingui/react/macro';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Menu, X } from 'reicon-react';

import { emptyFn, isDefined } from '@rnw-community/shared';

import { Button } from '../../../ui/button';
import { StoreBadgeSizeEnum } from '../../enum/store-badge-size.enum';
import { useSmoothScroll } from '../../hook/use-smooth-scroll.hook';
import { LanguageSwitcher } from '../language-switcher/language-switcher';
import { Logo } from '../logo/logo';
import { MobileMenu } from '../mobile-menu/mobile-menu';
import { StoreButtons } from '../store-buttons/store-buttons';
import { ThemeSwitcher } from '../theme-switcher/theme-switcher';

interface Props {
    lang: string;
}

const HEADER_SCROLL_THRESHOLD = 10;

export const Header = ({ lang }: Props) => {
    const { t } = useLingui();
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const headerRef = useRef<HTMLElement>(null);

    useEffect(() => {
        const header = headerRef.current;

        if (!isDefined(header)) {
            return emptyFn;
        }

        const handleScroll = (): void => {
            header.toggleAttribute('data-scrolled', window.scrollY > HEADER_SCROLL_THRESHOLD);
        };

        window.addEventListener('scroll', handleScroll, { passive: true });
        handleScroll();

        return (): void => {
            window.removeEventListener('scroll', handleScroll);
        };
    }, []);

    const handleMenuToggle = () => void setMobileMenuOpen(prev => !prev);
    const handleMobileMenuClose = () => void setMobileMenuOpen(false);

    const { handleScrollToTestimonials, handleScrollToFaq } = useSmoothScroll();
    const headerClassName = mobileMenuOpen ? '@container site-header site-header-menu-open' : '@container site-header';

    return (
        <header className={headerClassName} ref={headerRef}>
            <div className="site-header-bar container flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                <Link
                    prefetch={false}
                    className="site-header-brand flex items-center gap-2 font-bold hover:opacity-80 transition-opacity"
                    href={`/${lang}`}
                >
                    <Logo />

                    <span>
                        <Trans>Budgie</Trans>
                    </span>
                </Link>

                <nav aria-label={t`Main`} className="hidden @5xl:flex gap-6 @7xl:gap-8">
                    <Link
                        prefetch={false}
                        className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                        href={`/${lang}/features`}
                    >
                        <Trans>Features</Trans>
                    </Link>

                    <Link
                        prefetch={false}
                        className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                        href={`/${lang}#testimonials`}
                        onClick={handleScrollToTestimonials}
                    >
                        <Trans>Testimonials</Trans>
                    </Link>

                    <Link
                        prefetch={false}
                        className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                        href={`/${lang}/blog`}
                    >
                        <Trans>Blog</Trans>
                    </Link>

                    <Link
                        prefetch={false}
                        className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                        href={`/${lang}#faq`}
                        onClick={handleScrollToFaq}
                    >
                        <Trans>FAQ</Trans>
                    </Link>
                </nav>

                <div className="site-header-actions ml-auto @5xl:ml-0 flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
                    <LanguageSwitcher onSelect={handleMobileMenuClose} />
                    <ThemeSwitcher />

                    <StoreButtons className="hidden gap-2 @3xl:flex" size={StoreBadgeSizeEnum.COMPACT} />

                    <Button aria-expanded={mobileMenuOpen} className="@5xl:hidden" onClick={handleMenuToggle} size="icon" variant="ghost">
                        {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}

                        <span className="sr-only">
                            <Trans>Toggle menu</Trans>
                        </span>
                    </Button>
                </div>
            </div>

            {mobileMenuOpen ? <MobileMenu lang={lang} onClose={handleMobileMenuClose} /> : null}
        </header>
    );
};
