import type { ReactNode } from 'react';

interface Props {
    readonly children: ReactNode;
}

export const UseCaseBoundaryItem = ({ children }: Props) => <li className="uc-boundary-item">{children}</li>;
