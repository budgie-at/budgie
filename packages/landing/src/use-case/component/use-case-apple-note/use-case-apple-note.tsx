import { AppStoreButton } from '../../../generic/component/app-store-button/app-store-button';

import type { ReactNode } from 'react';

interface Props {
    readonly heading: ReactNode;
    readonly children: ReactNode;
}

export const UseCaseAppleNote = ({ heading, children }: Props) => (
    <div className="uc-apple-note">
        <div className="min-w-0">
            <p className="font-semibold">{heading}</p>
            <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{children}</p>
        </div>
        <AppStoreButton className="shrink-0" />
    </div>
);
