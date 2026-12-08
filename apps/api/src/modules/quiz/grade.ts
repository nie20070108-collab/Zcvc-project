/** Exact matching prevents partially correct multi-select answers from receiving full credit. */
export function gradeSelection(answer: unknown, selected: unknown, maxScore: number): number {
  const strings = (value: unknown): string[] | null => Array.isArray(value) && value.every(item => typeof item === 'string') && new Set(value).size === value.length ? [...value].sort() : null;
  const key = strings(answer), choice = strings(selected);
  return key && key.length && choice && key.length === choice.length && key.every((value, index) => value === choice[index]) ? maxScore : 0;
}
