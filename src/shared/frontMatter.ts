const maxFrontMatterBytes = 8192;
const maxFrontMatterLines = 200;

/**
 * @description Line-based front-matter sniff. Equivalent to a `^--- ... ---` check but O(n),
 * avoiding the catastrophic backtracking of the regex it replaces.
 */
export function hasFrontMatter(text: string): boolean {
  const lines = text.trimStart().split("\n");
  if (lines[0]?.trim() !== "---") {
    return false;
  }

  let bytes = 0;
  const limit = Math.min(lines.length, maxFrontMatterLines);
  for (let index = 1; index < limit; index += 1) {
    bytes += lines[index].length;
    if (bytes > maxFrontMatterBytes) {
      return false;
    }

    if (lines[index].trim() === "---") {
      return true;
    }
  }

  return false;
}
