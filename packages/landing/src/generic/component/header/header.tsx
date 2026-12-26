'use client';

import { Trans, useLingui } from '@lingui/react/macro';
import { cn } from 'cn';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Menu, X } from 'reicon-react';

import { emptyFn, isDefined, isPositiveNumber } from '@rnw-community/shared';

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
const navLinkClassName =
    'rounded-sm text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring';

export const Header = ({ lang }: Props) => {
    const { t } = useLingui();
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const headerRef = useRef<HTMLElement>(null);
    const hasStory = usePathname() === `/${lang}`;
    const [isPastStory, setIsPastStory] = useState(false);

    useEffect(() => {
        const header = headerRef.current;

        if (!isDefined(header)) {
            return emptyFn;
        }

        const handleScroll = (): void => {
            setIsPastStory(
                hasStory &&
                    [...document.querySelectorAll('.story-after')].some(after => {
                        const { height, top } = after.getBoundingClientRect();

                        return isPositiveNumber(height) && top < header.offsetHeight / 2;
                    })
            );
            header.toggleAttribute('data-scrolled', window.scrollY > HEADER_SCROLL_THRESHOLD);
        };

        const sizes = new ResizeObserver(handleScroll);

        window.addEventListener('scroll', handleScroll, { passive: true });
        sizes.observe(document.documentElement);

        return (): void => {
            window.removeEventListener('scroll', handleScroll);
            sizes.disconnect();
        };
    }, [hasStory]);

    const handleMenuToggle = () => void setMobileMenuOpen(prev => !prev);
    const handleMobileMenuClose = () => void setMobileMenuOpen(false);

    const { handleScrollToTestimonials, handleScrollToFaq } = useSmoothScroll();
    const headerClassName = cn(
        '@container site-header text-foreground' as const,
        mobileMenuOpen && 'site-header-menu-open',
        hasStory && 'site-header-story',
        hasStory && !isPastStory && 'dark'
    );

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

                <nav aria-label={t`Main`} className="hidden @6xl:flex gap-6 @7xl:gap-8">
                    <Link prefetch={false} className={navLinkClassName} href={`/${lang}/features`}>
                        <Trans>Features</Trans>
                    </Link>

                    <Link prefetch={false} className={navLinkClassName} href={`/${lang}/use-cases`}>
                        <Trans>Use cases</Trans>
                    </Link>

                    <Link prefetch={false} className={navLinkClassName} href={`/${lang}#testimonials`} onClick={handleScrollToTestimonials}>
                        <Trans>Testimonials</Trans>
                    </Link>

                    <Link prefetch={false} className={navLinkClassName} href={`/${lang}/blog`}>
                        <Trans>Blog</Trans>
                    </Link>

                    <Link prefetch={false} className={navLinkClassName} href={`/${lang}#faq`} onClick={handleScrollToFaq}>
                        <Trans>FAQ</Trans>
                    </Link>
                </nav>

                <div className="site-header-actions ml-auto @6xl:ml-0 flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
                    <LanguageSwitcher onSelect={handleMobileMenuClose} />
                    <ThemeSwitcher />

                    <StoreButtons className="site-header-stores hidden gap-2 @3xl:flex" size={StoreBadgeSizeEnum.COMPACT} />

                    <Button aria-expanded={mobileMenuOpen} className="@6xl:hidden" onClick={handleMenuToggle} size="icon" variant="ghost">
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
