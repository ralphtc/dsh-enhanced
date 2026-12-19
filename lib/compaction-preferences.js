// One host-wide preference, persisted through DSH's native storage domain.
import { defineDomain } from "@deepseek-ai/dsh-storage-domain";
import { z } from "zod";

export const CEILING_MIN = 50, CEILING_MAX = 95;
const ceilingSchema = z.number().int().min(CEILING_MIN).max(CEILING_MAX).nullable();
// Older records may contain a separate summary model. It is no longer used
// (the profile's summarizationModel applies), but a stored value still loads.
const retiredSummaryModel = z.unknown().optional();
const preferencesSchema = z.object({ enabled: z.boolean(), ceilingPercent: ceilingSchema, summaryModel: retiredSummaryModel }).strict();
const patchSchema = preferencesSchema.omit({ summaryModel: true }).partial().strict().refine(value => Object.keys(value).length > 0);
export const preferencesDomain = defineDomain({
	name: "dsh_enhanced_compaction", version: 1,
	global: { schema: preferencesSchema, initial: Object.freeze({ enabled: true, ceilingPercent: null }) }, tables: {}
});
let binding;
let owners = 0;
export function requirePreferenceStore() {
	owners++;
	return () => { owners--; };
}
export function preferenceSnapshot() {
	// A standalone engine can use its profile defaults. When the web plugin
	// owns a preference store, an unreadable/pending store must not silently
	// enable adaptation over a previously saved Off preference.
	return { available: !!binding, enabled: binding?.read().enabled ?? (owners === 0), ceilingPercent: binding?.read().ceilingPercent ?? null,
		min: CEILING_MIN, max: CEILING_MAX };
}
export function bindPreferences(handle) {
	if (binding) throw new Error("Compaction preferences already have an owner");
	binding = handle;
	handle.chain = Promise.resolve();
	return () => { if (binding === handle) binding = undefined; };
}
export async function savePreferences(value) {
	const parsed = patchSchema.safeParse(value);
	if (!parsed.success) throw Object.assign(new Error(`Choose a whole-number ceiling between ${CEILING_MIN}% and ${CEILING_MAX}%, or reset to the profile setting.`), { status: 400 });
	if (!binding) throw Object.assign(new Error("Compaction preferences are still loading. Try again."), { status: 503 });
	const owner = binding;
	const task = owner.chain.then(async () => {
		if (binding !== owner) throw Object.assign(new Error("Compaction preferences are restarting. Try again."), { status: 503 });
		const { summaryModel: _retired, ...current } = owner.read();
		await owner.write(Object.freeze({ ...current, ...parsed.data }));
	});
	owner.chain = task.catch(() => {});
	await task;
	return preferenceSnapshot();
}
export const compactionPreferencesPlugin = {
	name: "dsh-enhanced-compaction-preferences", inject: ["storageDomain"],
	async apply(ctx) {
		const domain = await ctx.storageDomain.open(preferencesDomain);
		ctx.effect(() => () => domain.close(), "dsh-enhanced compaction preference storage");
		ctx.effect(() => bindPreferences({ read: () => domain.global.get(), write: value => domain.global.set(value) }), "dsh-enhanced compaction preference binding");
	}
};
