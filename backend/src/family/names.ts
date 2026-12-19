/**
 * Whether two spellings can be the same person's name: every word of the shorter one starts a
 * different word of the longer one, or the other way round. "L Rao" fits "Lakshmi Prasanna Rao".
 * It tells twins apart, who share a birth date and their parent's number.
 */
export function isSameName(first: string, second: string): boolean {
  const [shorter, longer] = [wordsOf(first), wordsOf(second)].sort((a, b) => a.length - b.length);
  const left = [...longer!];
  return shorter!.every((word) => {
    const index = left.findIndex((other) => other.startsWith(word) || word.startsWith(other));
    if (index >= 0) left.splice(index, 1);
    return index >= 0;
  });
}

function wordsOf(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[^\p{L}\p{M}]+/u)
    .filter(Boolean);
}
