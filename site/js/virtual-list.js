// A list that only builds the rows near the screen. Rows wrap, so their
// heights vary: rows are grouped into blocks, a block not yet built is an
// empty box of an estimated height, and a block is built (and measured)
// when it comes within a screen or two of the view, and emptied again
// (keeping its measured height) when it goes far away. When a block above
// the view changes height, the scroll position is moved by the same amount
// so the text on screen stays put (browser scroll anchoring is off, as
// Safari lacks it).

const BLOCK_ROWS = 200;

export class VirtualList {
  /**
   * @param {HTMLElement} scroller the element that scrolls
   * @param {{renderRow: (r: number) => string, onBlockRendered?: (el: HTMLElement) => void}} opts
   *   renderRow gives the HTML of row r (one element with data-r)
   */
  constructor(scroller, opts) {
    this.scroller = scroller;
    this.renderRow = opts.renderRow;
    this.onBlockRendered = opts.onBlockRendered ?? (() => {});
    this.inner = document.createElement('div');
    this.inner.className = 'vl-inner';
    scroller.replaceChildren(this.inner);
    scroller.style.overflowAnchor = 'none';
    this.count = 0;
    this.blocks = [];
    this.rowHeight = 20;
    this.near = new IntersectionObserver((entries) => this.onNear(entries), { root: scroller, rootMargin: '1200px 0px' });
    this.far = new IntersectionObserver((entries) => this.onFar(entries), { root: scroller, rootMargin: '6000px 0px' });
  }

  /** Shows +count+ rows, from the top (or keeps the row at the top when keep is set). */
  setCount(count, { keepRow = null } = {}) {
    this.near.disconnect();
    this.far.disconnect();
    this.count = count;
    this.blocks = [];
    const frag = document.createDocumentFragment();
    for (let start = 0; start < count; start += BLOCK_ROWS) {
      const el = document.createElement('div');
      el.className = 'vl-block';
      const rows = Math.min(BLOCK_ROWS, count - start);
      el.style.height = `${rows * this.rowHeight}px`;
      const block = { el, start, rows, rendered: false };
      el.vlBlock = block;
      this.blocks.push(block);
      frag.appendChild(el);
    }
    this.inner.replaceChildren(frag);
    this.scroller.scrollTop = 0;
    for (const b of this.blocks) {
      this.near.observe(b.el);
      this.far.observe(b.el);
    }
    if (keepRow !== null && keepRow < count) this.scrollToRow(keepRow, 'start');
  }

  onNear(entries) {
    for (const e of entries) if (e.isIntersecting) this.render(e.target.vlBlock);
  }

  onFar(entries) {
    for (const e of entries) if (!e.isIntersecting) this.unrender(e.target.vlBlock);
  }

  render(block) {
    if (!block || block.rendered) return;
    const above = block.el.offsetTop < this.scroller.scrollTop;
    const before = block.el.offsetHeight;
    let html = '';
    const end = block.start + block.rows;
    for (let r = block.start; r < end; r++) html += this.renderRow(r);
    block.el.innerHTML = html;
    block.el.style.height = '';
    block.rendered = true;
    const after = block.el.offsetHeight;
    if (block.rows) this.rowHeight = Math.max(12, Math.round((this.rowHeight * 3 + after / block.rows) / 4));
    if (above && after !== before) this.scroller.scrollTop += after - before;
    this.onBlockRendered(block.el);
  }

  unrender(block) {
    if (!block || !block.rendered) return;
    const h = block.el.offsetHeight;
    block.el.style.height = `${h}px`;
    block.el.replaceChildren();
    block.rendered = false;
  }

  /** Rebuilds every built block (after a change to how rows look). */
  refresh() {
    const top = this.topRow();
    for (const b of this.blocks) this.unrender(b);
    if (top !== null) this.scrollToRow(top, 'start');
  }

  /** Brings row r into view and returns its element. */
  scrollToRow(r, align = 'center') {
    if (r < 0 || r >= this.count) return null;
    const block = this.blocks[Math.floor(r / BLOCK_ROWS)];
    this.render(block);
    const el = block.el.querySelector(`[data-r="${r}"]`);
    if (el) el.scrollIntoView({ block: align });
    return el;
  }

  rowElement(r) {
    return this.inner.querySelector(`[data-r="${r}"]`);
  }

  /** The row at the top of the view, or null. */
  topRow() {
    const top = this.scroller.getBoundingClientRect().top + 1;
    for (const b of this.blocks) {
      if (!b.rendered) continue;
      const rect = b.el.getBoundingClientRect();
      if (rect.bottom <= top) continue;
      for (const row of b.el.children) {
        if (row.getBoundingClientRect().bottom > top) return Number(row.dataset.r);
      }
    }
    return null;
  }

  /** Calls fn on each built block element. */
  eachRendered(fn) {
    for (const b of this.blocks) if (b.rendered) fn(b.el);
  }
}
