import type { Range } from '@codemirror/state';
import { StateEffect } from '@codemirror/state';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import { isLivePreview, scanField } from './live-preview';
import type { CodeLine } from './scan';

// コードブロックの行を折り返さず、ブロックごとに横スクロールする。
// CodeMirror の行は1行ずつ別の要素なので、行ごとに横スクロールの箱（.nbi-scroll）を作り、
// 同じブロックの箱のスクロールできる幅と位置を揃える

// 行の文字の幅を測り直したことを知らせる
const remeasured = StateEffect.define<null>();

/** カーソルを箱の端から離す幅（px） */
const CURSOR_MARGIN = 8;

interface Measured {
	widths: Map<number, number>;
	/** カーソルに合わせて動かすブロックの位置 */
	follow: { block: number; x: number } | null;
}

class CodeScrollView {
	decorations: DecorationSet = Decoration.none;
	/** 行番号ごとの、文字の幅（px） */
	private widths = new Map<number, number>();
	/** ブロック（開くフェンスの行番号）ごとのスクロールの位置 */
	private scrollX = new Map<number, number>();
	/** 自分で scrollLeft を設定した箱と、その値（その scroll イベントはブロックの位置にしない） */
	private readonly applied = new WeakMap<Element, number>();
	private destroyed = false;

	constructor(private readonly view: EditorView) {
		this.build();
		this.measure(false);
		view.contentDOM.addEventListener('scroll', this.onScroll, true);
	}

	update(update: ViewUpdate) {
		const modeChanged = isLivePreview(update.startState) !== isLivePreview(update.state);
		const measured = update.transactions.some((tr) => tr.effects.some((e) => e.is(remeasured)));
		if (update.docChanged) this.mapBlocks(update);
		if (update.docChanged || update.viewportChanged || modeChanged || measured) this.build();
		if (
			update.docChanged ||
			update.viewportChanged ||
			update.geometryChanged ||
			update.selectionSet ||
			modeChanged ||
			measured
		) {
			this.measure(update.docChanged || update.selectionSet);
		}
	}

	destroy() {
		this.destroyed = true;
		this.view.contentDOM.removeEventListener('scroll', this.onScroll, true);
	}

	// 1つの箱がスクロールしたら（ホイール、スワイプ、入力中のブラウザーのスクロール）、同じブロックの箱を揃える
	private readonly onScroll = (evt: Event) => {
		const el = evt.target as Node | null;
		if (!el?.instanceOf(HTMLElement) || !el.classList.contains('nbi-scroll')) return;
		if (this.applied.get(el) === el.scrollLeft) return;
		const block = Number(el.dataset.nbiBlock);
		this.scrollX.set(block, el.scrollLeft);
		this.apply(block);
	};

	/** 文書が変わったら、ブロックの番号（開くフェンスの行番号）と行の幅を新しい行番号に写す */
	private mapBlocks(update: ViewUpdate) {
		const before = update.startState.doc;
		const after = update.state.doc;
		const map = (n: number) => after.lineAt(update.changes.mapPos(before.line(n).from)).number;
		const remap = <T>(m: Map<number, T>) => {
			const next = new Map<number, T>();
			for (const [n, v] of m) if (n <= before.lines) next.set(map(n), v);
			return next;
		};
		this.scrollX = remap(this.scrollX);
		this.widths = remap(this.widths);
	}

	private codeLines(): CodeLine[] {
		return this.view.state.field(scanField).code;
	}

	private build() {
		const { view } = this;
		if (!isLivePreview(view.state)) {
			this.decorations = Decoration.none;
			return;
		}
		const { doc } = view.state;
		const { from, to } = view.viewport;
		const code = this.codeLines();

		// ブロックの中でいちばん長い行の幅に、ほかの行のスクロールできる幅を揃える
		const max = new Map<number, number>();
		for (const c of code) {
			const w = this.widths.get(c.line);
			if (w !== undefined) max.set(c.block, Math.max(max.get(c.block) ?? 0, w));
		}

		const decos: Range<Decoration>[] = [];
		for (const c of code) {
			if (c.line > doc.lines) break;
			const line = doc.line(c.line);
			if (line.to < from || line.from > to) continue;
			if (line.from + c.from >= line.to) continue;
			const pad = Math.max(0, (max.get(c.block) ?? 0) - (this.widths.get(c.line) ?? 0));
			decos.push(
				Decoration.mark({
					class: c.last ? 'nbi-scroll nbi-scroll-last' : 'nbi-scroll',
					attributes: { 'data-nbi-block': String(c.block), style: `--nbi-scroll-pad: ${pad}px` },
				}).range(line.from + c.from, line.to),
			);
		}
		this.decorations = Decoration.set(decos, true);
	}

	/** 見えている箱に、ブロックの位置を設定する（block を渡せば、そのブロックだけ） */
	private apply(block?: number) {
		const selector = block === undefined ? '.nbi-scroll' : `.nbi-scroll[data-nbi-block="${block}"]`;
		for (const el of Array.from(this.view.contentDOM.querySelectorAll<HTMLElement>(selector))) {
			const x = this.scrollX.get(Number(el.dataset.nbiBlock)) ?? 0;
			if (el.scrollLeft !== x) el.scrollLeft = x;
			// 幅が足りずに切り詰められた値も覚える（その scroll イベントでブロックの位置を変えない）
			this.applied.set(el, el.scrollLeft);
		}
	}

	// 見えている箱の文字の幅と、カーソルが箱の外に出ていないかを測る
	private measure(followCursor: boolean) {
		if (!isLivePreview(this.view.state)) return;
		this.view.requestMeasure<Measured>({
			key: this,
			read: (view) => {
				const widths = new Map<number, number>();
				const range = document.createRange();
				for (const el of Array.from(view.contentDOM.querySelectorAll<HTMLElement>('.nbi-scroll'))) {
					const line = view.state.doc.lineAt(view.posAtDOM(el)).number;
					range.selectNodeContents(el);
					widths.set(line, Math.ceil(range.getBoundingClientRect().width));
				}
				return { widths, follow: followCursor ? this.readFollow(view) : null };
			},
			write: ({ widths, follow }, view) => {
				let changed = false;
				for (const [line, w] of widths) {
					if (this.widths.get(line) !== w) {
						this.widths.set(line, w);
						changed = true;
					}
				}
				if (follow) this.scrollX.set(follow.block, follow.x);
				this.apply();
				// 測定の中では dispatch できないので、終わってから描き直す
				if (changed) {
					queueMicrotask(() => {
						if (!this.destroyed) view.dispatch({ effects: remeasured.of(null) });
					});
				}
			},
		});
	}

	/** カーソルが箱の中で見えない位置にあれば、見えるようにするブロックの位置 */
	private readFollow(view: EditorView): Measured['follow'] {
		const { doc, selection } = view.state;
		const head = selection.main.head;
		const n = doc.lineAt(head).number;
		const c = this.codeLines().find((l) => l.line === n);
		if (!c || head < doc.line(n).from + c.from) return null;
		const { node } = view.domAtPos(head);
		const lineEl = (node.instanceOf(HTMLElement) ? node : node.parentElement)?.closest('.cm-line');
		const el = lineEl?.querySelector<HTMLElement>('.nbi-scroll');
		const coords = view.coordsAtPos(head);
		if (!el || !coords) return null;
		const box = el.getBoundingClientRect();
		let x = el.scrollLeft;
		if (coords.left < box.left + CURSOR_MARGIN) x -= box.left + CURSOR_MARGIN - coords.left;
		else if (coords.right > box.right - CURSOR_MARGIN) x += coords.right - (box.right - CURSOR_MARGIN);
		else return null;
		return { block: c.block, x: Math.max(0, Math.round(x)) };
	}
}

// 箱は行の中で1つの要素でないと、分かれた要素がそれぞれスクロールしてしまう。
// 普通の装飾は優先度にかかわらず構文の要素の内側に入るので、すべての装飾の外側に置く outerDecorations で付ける
export const codeScroll = ViewPlugin.fromClass(CodeScrollView, {
	provide: (plugin) =>
		EditorView.outerDecorations.of((view) => view.plugin(plugin)?.decorations ?? Decoration.none),
});
