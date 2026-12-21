/**
 * Pixel position of a caret inside a textarea, relative to the textarea's top-left corner (scroll taken into
 * account). Works by laying the text out in an invisible copy of the textarea with the same font, padding and
 * width, and measuring where a marker after the caret lands.
 */
const COPIED = [
  'boxSizing', 'width', 'height', 'overflowX', 'overflowY',
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'fontSize', 'lineHeight', 'fontFamily',
  'textAlign', 'textTransform', 'textIndent', 'letterSpacing', 'wordSpacing', 'tabSize',
] as const;

export function caretCoordinates(el: HTMLTextAreaElement, position: number): { top: number; left: number; height: number } {
  const doc = el.ownerDocument;
  const style = doc.defaultView?.getComputedStyle(el);
  const mirror = doc.createElement('div');
  const s = mirror.style;
  s.position = 'absolute';
  s.visibility = 'hidden';
  s.whiteSpace = 'pre-wrap';
  s.wordWrap = 'break-word';
  s.top = '0';
  s.left = '-9999px';
  if (style) for (const prop of COPIED) (s as unknown as Record<string, string>)[prop] = style[prop];
  mirror.textContent = el.value.slice(0, position);
  const marker = doc.createElement('span');
  marker.textContent = el.value.slice(position) || '.';
  mirror.appendChild(marker);
  doc.body.appendChild(mirror);
  const lineHeight = parseFloat(style?.lineHeight ?? '') || parseFloat(style?.fontSize ?? '') * 1.4 || 18;
  const result = {
    top: marker.offsetTop + (parseFloat(style?.borderTopWidth ?? '') || 0) - el.scrollTop,
    left: marker.offsetLeft + (parseFloat(style?.borderLeftWidth ?? '') || 0) - el.scrollLeft,
    height: lineHeight,
  };
  doc.body.removeChild(mirror);
  return result;
}
