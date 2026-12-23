/**
 * An amount of money or a quantity as people type it: "12.50", "12,50", "1.234,50", "1,234.50", "12 000". The
 * phone's keypad offers a comma or a dot depending on its language, so both are decimal marks. A lone mark followed
 * by exactly three digits groups thousands ("7.475", as the site writes R$ 7.475), except after a zero ("0.125").
 * NaN when the text is not a number of 0 or more.
 */
export function parseAmount(text: string): number {
	const s = text.replace(/\s/g, '');
	if (!/^\d[\d.,]*$|^[.,]\d+$/.test(s)) return NaN;
	const marks = s.replace(/\d/g, '');
	const last = marks.at(-1);
	if (last === undefined) return Number(s);
	const cut = s.lastIndexOf(last);
	const head = s.slice(0, cut);
	const tail = s.slice(cut + 1);
	const alone = marks.length === 1;
	const repeated = !alone && marks.split('').every((m) => m === last);
	const grouped = /^[1-9]\d{0,2}([.,]\d{3})*$/.test(head) && /^\d{3}$/.test(tail);
	if (repeated) return grouped ? Number(s.replace(/[.,]/g, '')) : NaN;
	if (alone) return grouped ? Number(head + tail) : Number(`${head}.${tail}`);
	// Two kinds of mark: the last one is the decimal mark, the others group thousands.
	const other = last === ',' ? '.' : ',';
	if (head.includes(last) || !new RegExp(`^\\d{1,3}(\\${other}\\d{3})+$`).test(head)) return NaN;
	return Number(`${head.replaceAll(other, '')}.${tail}`);
}
