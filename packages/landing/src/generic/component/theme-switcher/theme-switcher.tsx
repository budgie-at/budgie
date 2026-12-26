import { Trans } from '@lingui/react/macro';
import { useTheme } from 'next-themes';
import { Moon, Sun } from 'reicon-react';

import { Button } from '../../../ui/button';

export const ThemeSwitcher = () => {
    const { resolvedTheme, setTheme } = useTheme();

    const handleClick = (): void => {
        setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
    };

    return (
        <Button className="rounded-full" onClick={handleClick} size="icon" variant="ghost">
            <Moon className="size-[18px] [html.dark_&]:hidden" />
            <Sun className="hidden size-[18px] [html.dark_&]:block" />

            <span className="sr-only">
                <Trans>Toggle theme</Trans>
            </span>
        </Button>
    );
};
