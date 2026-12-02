// The To do and Bag screens' view models (port of game/public/trip.js viewTodo, viewBag, taskRow and openTasks).
// A task can have steps (tasks whose `parent` is its id) and dates (`opens`, `due`); the page lists open tasks
// by when they have to be done.
//
// Bookings are never written as tasks: each required Book ahead row is an open task here and each booked leg a
// done one, both read from the itinerary (bookingTasks), so booking the leg is the only write.
import {
	bookedLegs,
	bookingCost,
	byUrgency,
	diffDays,
	legLabel,
	statusFromSteps,
	stepsOf,
	taskBucket,
	taskDates,
	stayName,
	topLevelTasks,
	tripSpan,
	type TaskBucket,
	type TaskDates,
} from '@atr/shared/trip';
import {
	bookedText,
	costText,
	fmtDay,
	fmtShort,
	legsOf,
	plural,
	tripLegs,
} from '../money/model.ts';
import type { BookItem } from '../today/booking.ts';
import type { TripLeg } from '../trip/types.ts';
import { taskStatus } from '../money/record/schema.ts';
import { flag, num, sortedByOrder, str, type TripData, type TripDoc } from '../money/trip-docs.ts';

export type TaskStatus = 'todo' | 'doing' | 'done';

/** When a task has to be done, as one short line. */
export interface When {
	/** "Due Sat 21 Nov · 4 days left", "Opens Wed 30 Dec, until Sat 2 Jan", "Overdue since Sat 14 Nov". */
	label: string;
	/** late: past its last day. soon: a week or less left. open: can be done, more than a week left. wait: not open yet. */
	tone: 'late' | 'soon' | 'open' | 'wait';
}

export interface StepRow {
	id: string;
	title: string;
	note: string;
	status: TaskStatus;
	when: When | null;
}

/** Where tapping a booking task goes: the card's sheet, or the leg on the Itinerary. */
export interface TaskLink {
	kind: 'place' | 'leg';
	id: string;
}

export interface TaskRow {
	id: string;
	title: string;
	note: string;
	status: TaskStatus;
	suggested: boolean;
	when: When | null;
	steps: StepRow[];
	stepsDone: number;
	/** True for a booking task read from the itinerary: it has no box and no pen, only a link. */
	derived: boolean;
	/** The leg a booking task is about (null for a stored task, or a card with no leg yet). */
	legId: string | null;
	/** The card a booking task is about, else null. */
	placeId: string | null;
	/** Where tapping a booking task goes; null for a stored task. */
	link: TaskLink | null;
	/** Where a booking task comes from ("From Book ahead", "From the itinerary"); '' for a stored task. */
	hint: string;
}

export interface TaskGroup {
	key: TaskBucket;
	title: string;
	rows: TaskRow[];
}

export interface TodoModel {
	/** Stored tasks only: the progress is of the tasks written here (bookings have Book ahead). */
	total: number;
	done: number;
	/** Open tasks and open booking tasks, the most pressing first. */
	open: TaskRow[];
	/** The open tasks by when: with a last day, any time, not open yet. Empty groups are left out. */
	groups: TaskGroup[];
	/** Done stored tasks. */
	closed: TaskRow[];
	/** Done booking tasks: one per booked leg, in itinerary order. */
	booked: TaskRow[];
	/** "2 open · 1 done", or "To do" with no tasks (stored tasks only, like the progress). */
	eyebrow: string;
	lede: string;
}

const STORED = { derived: false, legId: null, placeId: null, link: null, hint: '' } as const;

/** What an open booking task says: "Book a bed in Chongqing", "Buy the flight HKG → GRU", "Book: Ado live". */
function bookTitle(item: BookItem, leg: TripLeg | undefined): string {
	if (leg === undefined || item.kind === 'place') return `Book: ${item.title}`;
	if (item.kind === 'bed') return `Book a bed in ${stayName(leg)}`;
	if (item.kind === 'flight') {
		const route = leg.from && leg.to ? `${leg.from} → ${leg.to}` : stayName(leg);
		return `Buy the flight ${route}`;
	}
	return `Book: ${legLabel(leg)}`;
}

/** "Booked 30 Nov on Trip.com · ¥740 (R$ 618)"; the price is left out when none was recorded. */
export function bookedNote(l: TripLeg): string {
	const facts = bookedText(l);
	const cost = bookingCost(l);
	return `${facts.charAt(0).toUpperCase()}${facts.slice(1)}${cost === null ? '' : ` · ${costText(cost)}`}`;
}

export interface BookingTasks {
	/** One per required Book ahead row, due on its book-by day, with its dates for sorting. */
	open: (TaskRow & { dates: TaskDates })[];
	/** One per booked leg, in itinerary order. */
	done: TaskRow[];
}

/**
 * The booking tasks, read from Book ahead (`items`: bookingList's rows) and the booked legs; nothing is stored.
 * A recommended (optional) row makes no task. Ids are `book:<kind>:<id>` and `leg:<leg id>`, apart from stored ids.
 */
export function bookingTasks(
	items: readonly BookItem[],
	legs: readonly TripLeg[],
	today: string,
): BookingTasks {
	const byId = new Map(legs.map((l) => [l.id, l]));
	const open = items
		.filter((x) => !x.optional)
		.map((x): TaskRow & { dates: TaskDates } => {
			const dates = { opens: '', due: x.by };
			const link: TaskLink | null =
				x.kind === 'place'
					? { kind: 'place', id: x.id }
					: x.legId === null
						? null
						: { kind: 'leg', id: x.legId };
			return {
				id: `book:${x.kind}:${x.id}`,
				title: bookTitle(x, x.legId === null ? undefined : byId.get(x.legId)),
				note: x.detail,
				status: 'todo',
				suggested: false,
				when: whenOf(dates, today),
				steps: [],
				stepsDone: 0,
				derived: true,
				legId: x.legId,
				placeId: x.placeId,
				link,
				hint: 'From Book ahead',
				dates,
			};
		});
	const done = bookedLegs(legs).map((l): TaskRow => ({
		id: `leg:${l.id}`,
		title: `Booked: ${legLabel(l)}`,
		note: bookedNote(l),
		status: 'done',
		suggested: false,
		when: null,
		steps: [],
		stepsDone: 0,
		derived: true,
		legId: l.id,
		placeId: l.place !== undefined && l.place !== '' ? l.place : null,
		link: { kind: 'leg', id: l.id },
		hint: 'From the itinerary',
	}));
	return { open, done };
}

const HELP = 'Tap a title for its notes and steps; tap the box to tick it off.';

const GROUP_TITLE: Record<TaskBucket, string> = {
	next: 'Next up',
	anytime: 'Any time',
	later: 'Not open yet',
};

/** The line that says when a task has to be done; null for a done task or one with no date. */
export function whenOf(dates: TaskDates, today: string, done = false): When | null {
	if (done) return null;
	const { opens, due } = dates;
	if (opens !== '' && opens > today) {
		return {
			label: `Opens ${fmtDay(opens)}${due === '' ? '' : `, until ${fmtDay(due)}`}`,
			tone: 'wait',
		};
	}
	if (due === '') return null;
	const left = diffDays(today, due);
	if (left < 0) return { label: `Overdue since ${fmtDay(due)}`, tone: 'late' };
	if (left === 0) return { label: 'Due today', tone: 'soon' };
	if (left === 1) return { label: 'Due tomorrow', tone: 'soon' };
	const open = opens === '' ? '' : 'Open now, ';
	const by = open === '' ? (left <= 7 ? 'Due' : 'By') : 'until';
	return {
		label: `${open}${by} ${fmtDay(due)} · ${plural(left, 'day')} left`,
		tone: left <= 7 ? 'soon' : 'open',
	};
}

const taskFields = (x: TripDoc) => ({
	id: x.id,
	status: taskStatus(x),
	order: num(x, 'order'),
	parent: str(x, 'parent'),
	opens: str(x, 'opens'),
	due: str(x, 'due'),
});

/**
 * The page. `toBook` is Book ahead's list for the real today (bookingList, the same rules as Today); its required
 * rows and the booked legs come in as booking tasks, sorted with the stored ones by the same urgency.
 */
export function todoModel(
	trip: TripData,
	today: string,
	toBook: readonly BookItem[] = [],
): TodoModel {
	const docs = new Map(trip.tasks.map((x) => [x.id, x]));
	const tasks = trip.tasks.map(taskFields);
	const dated = topLevelTasks(tasks).map((t) => {
		const steps = stepsOf(tasks, t.id);
		const status =
			statusFromSteps(
				t.status,
				steps.map((s) => s.status),
			) ?? t.status;
		return { ...t, status, steps, dates: taskDates(t, steps) };
	});
	const rows = dated
		.sort(
			(a, b) =>
				byUrgency<(typeof dated)[number]>(today, (t) => t.dates)(a, b) || a.id.localeCompare(b.id),
		)
		.map((t): TaskRow & { bucket: TaskBucket; dates: TaskDates } => {
			const doc = docs.get(t.id);
			const done = t.status === 'done';
			const steps = t.steps.map((s): StepRow => {
				const d = docs.get(s.id);
				return {
					id: s.id,
					title: str(d, 'title'),
					note: str(d, 'note'),
					status: s.status,
					when: whenOf(taskDates(s), today, done || s.status === 'done'),
				};
			});
			return {
				id: t.id,
				title: str(doc, 'title'),
				note: str(doc, 'note'),
				status: t.status,
				suggested: flag(doc, 'suggested'),
				when: whenOf(t.dates, today, done),
				steps,
				stepsDone: steps.filter((s) => s.status === 'done').length,
				...STORED,
				bucket: taskBucket(t.dates, today),
				dates: t.dates,
			};
		});
	const books = bookingTasks(toBook, tripLegs(trip), today);
	// a booking task sorts like a stored one with the same dates, after it on a tie
	const urgency = byUrgency<{ status: TaskStatus; dates: TaskDates; order: number }>(
		today,
		(t) => t.dates,
	);
	const open = [
		...rows.filter((x) => x.status !== 'done').map((x, i) => ({ ...x, order: i })),
		...books.open.map((x, i) => ({
			...x,
			bucket: taskBucket(x.dates, today),
			order: rows.length + i,
		})),
	].sort(urgency);
	// done tasks keep the list's own order: their dates no longer matter
	const closed = rows
		.filter((x) => x.status === 'done')
		.sort((a, b) => num(docs.get(a.id), 'order') - num(docs.get(b.id), 'order'));
	const groups = (['next', 'anytime', 'later'] as const)
		.map((key) => ({
			key,
			title: GROUP_TITLE[key],
			rows: open.filter((x) => x.bucket === key),
		}))
		.filter((g) => g.rows.length > 0);
	const span = tripSpan(legsOf(trip));
	const before = span !== null && today < span.first;
	return {
		total: rows.length,
		done: closed.length,
		open,
		groups,
		closed,
		booked: books.done,
		eyebrow:
			rows.length > 0
				? `${String(rows.length - closed.length)} open · ${String(closed.length)} done`
				: 'To do',
		lede: before
			? `What to sort out before the ${fmtShort(span.first)} departure, the most pressing first. ${HELP}`
			: `What is left to sort out, the most pressing first. ${HELP}`,
	};
}

/** Tasks not done yet (the To do badge); steps count with their task. */
export const openTasks = (trip: TripData | undefined): number =>
	trip === undefined
		? 0
		: topLevelTasks(trip.tasks.map(taskFields)).filter((x) => x.status !== 'done').length;

/** What ticking a task's box writes: done ↔ to do (an in-progress task becomes done). */
export function toggleTaskFields(status: TaskStatus): { status: TaskStatus; done: boolean } {
	const wasDone = status === 'done';
	return { status: wasDone ? 'todo' : 'done', done: !wasDone };
}

export interface BagItem {
	id: string;
	item: string;
	note: string;
	qty: number;
	/** "×2" when the quantity is not 1, else ''. */
	qtyLabel: string;
	packed: boolean;
}

export interface BagGroup {
	category: string;
	packed: number;
	items: BagItem[];
}

export interface BagModel {
	total: number;
	packed: number;
	groups: BagGroup[];
	/** "1 of 2 packed", or "Bag" when empty. */
	eyebrow: string;
}

export function bagModel(trip: TripData): BagModel {
	const docs = sortedByOrder(trip.bag);
	const groups: BagGroup[] = [];
	for (const x of docs) {
		const category = str(x, 'category') || 'Other';
		const qty = num(x, 'qty');
		const item: BagItem = {
			id: x.id,
			item: str(x, 'item'),
			note: str(x, 'note'),
			qty,
			qtyLabel: qty !== 0 && qty !== 1 ? `×${String(qty)}` : '',
			packed: flag(x, 'packed'),
		};
		const g = groups.find((y) => y.category === category);
		if (g === undefined) groups.push({ category, packed: item.packed ? 1 : 0, items: [item] });
		else {
			g.items.push(item);
			if (item.packed) g.packed++;
		}
	}
	const packed = docs.filter((x) => flag(x, 'packed')).length;
	return {
		total: docs.length,
		packed,
		groups,
		eyebrow: docs.length > 0 ? `${String(packed)} of ${String(docs.length)} packed` : 'Bag',
	};
}
