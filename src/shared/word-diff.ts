export interface Segment {
  text: string;
  /** True for words that are removed (on the old side) or added (on the new side). */
  changed: boolean;
}

const TOKEN = /\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu;
/** Beyond this many token pairs the exact comparison costs too much; the whole text is shown as changed instead. */
const MAX_PAIRS = 2_000_000;

function merge(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const s of segments) {
    const last = out[out.length - 1];
    if (last && last.changed === s.changed) last.text += s.text;
    else out.push({ ...s });
  }
  return out;
}

/**
 * Word-level difference between two texts, as two lists of segments: the old text with its removed
 * words marked, and the new text with its added words marked. Shared words (and the spaces between
 * them) are unmarked. Whitespace-only differences between shared words are not marked.
 */
export function wordDiff(oldText: string, newText: string): { old: Segment[]; new: Segment[] } {
  const a = oldText.match(TOKEN) ?? [];
  const b = newText.match(TOKEN) ?? [];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const head = a.slice(0, start).map((text) => ({ text, changed: false }));
  const tail = a.slice(endA).map((text) => ({ text, changed: false }));

  let oldMid: Segment[];
  let newMid: Segment[];
  if (midA.length * midB.length > MAX_PAIRS) {
    oldMid = midA.map((text) => ({ text, changed: true }));
    newMid = midB.map((text) => ({ text, changed: true }));
  } else {
    // Longest common subsequence of the differing middle.
    const w = midB.length + 1;
    const table = new Uint32Array((midA.length + 1) * w);
    for (let i = midA.length - 1; i >= 0; i--) {
      for (let j = midB.length - 1; j >= 0; j--) {
        table[i * w + j] = midA[i] === midB[j] ? table[(i + 1) * w + j + 1] + 1 : Math.max(table[(i + 1) * w + j], table[i * w + j + 1]);
      }
    }
    oldMid = [];
    newMid = [];
    let i = 0;
    let j = 0;
    while (i < midA.length && j < midB.length) {
      if (midA[i] === midB[j]) {
        oldMid.push({ text: midA[i], changed: false });
        newMid.push({ text: midB[j], changed: false });
        i++;
        j++;
      } else if (table[(i + 1) * w + j] >= table[i * w + j + 1]) {
        oldMid.push({ text: midA[i++], changed: true });
      } else {
        newMid.push({ text: midB[j++], changed: true });
      }
    }
    while (i < midA.length) oldMid.push({ text: midA[i++], changed: true });
    while (j < midB.length) newMid.push({ text: midB[j++], changed: true });
  }
  // Whitespace on its own is never worth highlighting.
  // A space between two changed words belongs to the highlight, so a changed phrase reads as one.
  const calm = (segs: Segment[]) => {
    const quiet = segs.map((s) => (s.changed && /^\s+$/.test(s.text) ? { ...s, changed: false } : s));
    return quiet.map((s, i) => (!s.changed && /^\s+$/.test(s.text) && quiet[i - 1]?.changed && quiet[i + 1]?.changed ? { ...s, changed: true } : s));
  };
  return { old: merge(calm([...head, ...oldMid, ...tail])), new: merge(calm([...head, ...newMid, ...tail.map((s) => ({ ...s }))])) };
}
