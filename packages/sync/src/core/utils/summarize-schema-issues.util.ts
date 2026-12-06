import * as Match from 'effect/Match';

import { isNotEmptyString } from '@rnw-community/shared';

import type * as SchemaIssue from 'effect/SchemaIssue';

const MAX_SUMMARIZED_ISSUES = 8;

const collectIssues = (issue: SchemaIssue.Issue, path: string): string[] =>
    Match.valueTags(issue, {
        Pointer: pointer => collectIssues(pointer.issue, `${path}${pointer.path.map(segment => `.${String(segment)}`).join('')}`),
        Filter: filter => collectIssues(filter.issue, path),
        Encoding: encoding => collectIssues(encoding.issue, path),
        Composite: composite => composite.issues.flatMap(child => collectIssues(child, path)),
        AnyOf: anyOf => anyOf.issues.flatMap(child => collectIssues(child, path)),
        InvalidType: () => [`${isNotEmptyString(path) ? path : '$'}: InvalidType`],
        InvalidValue: () => [`${isNotEmptyString(path) ? path : '$'}: InvalidValue`],
        MissingKey: () => [`${isNotEmptyString(path) ? path : '$'}: MissingKey`],
        UnexpectedKey: () => [`${isNotEmptyString(path) ? path : '$'}: UnexpectedKey`],
        Forbidden: () => [`${isNotEmptyString(path) ? path : '$'}: Forbidden`],
        OneOf: () => [`${isNotEmptyString(path) ? path : '$'}: OneOf`]
    });

export const summarizeSchemaIssues = (issue: SchemaIssue.Issue): string => {
    const unique = [...new Set(collectIssues(issue, ''))];
    const shown = unique.slice(0, MAX_SUMMARIZED_ISSUES).join('; ');

    return unique.length > MAX_SUMMARIZED_ISSUES ? `${shown}; +${String(unique.length - MAX_SUMMARIZED_ISSUES)} more` : shown;
};
