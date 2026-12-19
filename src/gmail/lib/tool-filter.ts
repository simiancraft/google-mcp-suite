import type { gmail_v1 } from '@googleapis/gmail';
import type { ToolFilter } from '../entities/ToolFilter.js';
import { projectFilter } from './filter.js';

// Gmail braces match any term. Quote each keyword to keep operators literal.
export function wordQuery(words?: string[]) {
  return words?.length ? `{${words.map((word) => JSON.stringify(word)).join(' ')}}` : undefined;
}

// Only unpack the exact keyword syntax we generate. Keep other searches intact.
function words(query?: string) {
  if (!query?.startsWith('{') || !query.endsWith('}')) return undefined;
  try {
    const terms = query.match(/"(?:[^"\\]|\\.)*"/g)?.map((term) => JSON.parse(term) as string);
    return wordQuery(terms) === query ? terms : undefined;
  } catch {
    return undefined;
  }
}

function search(query?: string, negatedQuery?: string) {
  const containWords = words(query);
  const doesNotContainWords = words(negatedQuery);
  if ((!query || containWords) && (!negatedQuery || doesNotContainWords)) {
    return { containWords, doesNotContainWords };
  }
  if (!negatedQuery) return { query };
  return { query: `${query ? `(${query}) ` : ''}-(${negatedQuery})` };
}

const comparisons = { larger: 'LARGER', smaller: 'SMALLER' } as const;

export function projectToolFilter(raw: gmail_v1.Schema$Filter): ToolFilter {
  const { id, criteria, action } = projectFilter(raw);
  const { from, to, subject, hasAttachment, size, sizeComparison, query, negatedQuery } = criteria;
  return {
    id,
    criteria: {
      from,
      to,
      subject,
      hasAttachment,
      size,
      sizeComparison:
        raw.criteria?.sizeComparison === 'unspecified'
          ? 'SIZE_COMPARISON_UNSPECIFIED'
          : sizeComparison && comparisons[sizeComparison],
      ...search(query, negatedQuery),
    },
    action: { addLabelIds: action.addLabelIds, removeLabelIds: action.removeLabelIds },
  };
}
