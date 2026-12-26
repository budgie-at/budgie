import type { ReactNode } from 'react';

interface Props {
    readonly quote: ReactNode;
    readonly author: ReactNode;
    readonly role: ReactNode;
}

export const TestimonialCard = ({ quote, author, role }: Props) => (
    <figure className="testimonial flex h-full flex-col">
        <blockquote className="grow text-xl lg:text-2xl font-medium leading-snug tracking-tight text-pretty">{quote}</blockquote>

        <figcaption className="mt-6 text-base">
            <span className="block font-medium">{author}</span>
            <span className="block text-muted-foreground">{role}</span>
        </figcaption>
    </figure>
);
