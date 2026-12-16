import type { ReactNode } from 'react';

interface Props {
    readonly heading: ReactNode;
    readonly media: ReactNode;
    readonly children: ReactNode;
}

export const UseCaseChapter = ({ heading, media, children }: Props) => (
    <section className="uc-chapter">
        <div className="container uc-chapter-grid">
            <div className="uc-chapter-copy">
                <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-balance">{heading}</h2>
                {children}
            </div>
            <div className="uc-chapter-media">{media}</div>
        </div>
    </section>
);
