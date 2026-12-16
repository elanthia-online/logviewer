// Wrapping ranges of an element's text in spans: highlights and find marks.
// The ranges are offsets into the element's whole text (textContent), so a
// match can cross the spans the renderer made (a highlight of "a kobold"
// over "a <span class=b>kobold</span>"): each text node's part of a range is
// wrapped on its own.

/**
 * Wraps each [start, end) range of +root+'s text (sorted, not overlapping)
 * in an element from +make+.
 *
 * @param {Element} root
 * @param {Array<[number, number]>} ranges
 * @param {() => Element} make
 */
export function wrapRanges(root, ranges, make) {
  if (!ranges.length) return;
  const nodes = [];
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let pos = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    nodes.push([node, pos, pos + node.nodeValue.length]);
    pos += node.nodeValue.length;
  }
  let r = 0;
  for (const [node, start, end] of nodes) {
    while (r < ranges.length && ranges[r][1] <= start) r++;
    const pieces = [];
    for (let k = r; k < ranges.length && ranges[k][0] < end; k++) {
      pieces.push([Math.max(ranges[k][0], start) - start, Math.min(ranges[k][1], end) - start]);
    }
    if (!pieces.length) continue;
    const text = node.nodeValue;
    const frag = root.ownerDocument.createDocumentFragment();
    let at = 0;
    for (const [a, b] of pieces) {
      if (a > at) frag.append(text.slice(at, a));
      const el = make();
      el.textContent = text.slice(a, b);
      frag.append(el);
      at = b;
    }
    if (at < text.length) frag.append(text.slice(at));
    node.replaceWith(frag);
  }
}

/** Removes the elements matching +selector+ under +root+, keeping their text. */
export function unwrap(root, selector) {
  const found = root.querySelectorAll(selector);
  if (!found.length) return;
  for (const el of found) el.replaceWith(...el.childNodes);
  root.normalize();
}
