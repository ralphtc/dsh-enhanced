import { defineDomain } from "@deepseek-ai/dsh-storage-domain";
import { z } from "zod";
import { authorizeControl } from "./process-controls.js";

const defaults = Object.freeze({ deduplicate: true, adaptive: true, keep: 2, share: 4, tile: 448, cacheNotice: false, cachePreview: false, batchReuse: false });
const images = z.object({
	cachePreview: z.boolean().optional(), batchReuse: z.boolean().optional(),
	cacheNotice: z.boolean().optional(), deduplicate: z.boolean(), adaptive: z.boolean(), keep: z.number().int().min(1).max(12),
	share: z.number().int().min(1).max(25), tile: z.number().int().min(128).max(768)
}).strict();
const quality = z.object({
	adaptiveRestore:z.boolean().optional(),archiveReview:z.boolean().optional(),archiveGuard:z.boolean().optional(),completionReview:z.boolean().optional(),
	discovery:z.boolean().optional(),deliveryChecks:z.boolean().optional(),
	recoveryHints:z.boolean().optional(), progressGuard:z.boolean().optional(), repeatFailures:z.boolean().optional(),
	excludePolling:z.boolean().optional(), sensitivity:z.enum(["early","balanced","patient"]).optional(),
	protectActivity:z.boolean().optional(), deferRestart:z.boolean().optional(), idleSeconds:z.union([z.literal(2),z.literal(5),z.literal(10)]).optional(),
	keepLinked:z.boolean().optional(), verificationView:z.boolean().optional(), outputRecovery:z.boolean().optional(), adaptiveOutput:z.boolean().optional(),
	retryReads:z.boolean().optional(), coverage:z.boolean().optional(), readChanges:z.boolean().optional(), artifacts:z.boolean().optional(), integrity:z.boolean().optional(), differential:z.boolean().optional(),
	customChecks:z.string().max(640).refine(x=>x.split(",").every(t=>!t.trim() || /^[a-zA-Z0-9_.:/-]{1,64}$/.test(t.trim()))).optional(),
	tasks: z.boolean(), evidence: z.boolean(), restore: z.boolean(), reminders: z.boolean()
}).strict();
export const qualityPreferences = () => ({
	adaptiveRestore:true,archiveReview:true,archiveGuard:true,completionReview:true,discovery:true,deliveryChecks:true,recoveryHints:true,progressGuard:true,repeatFailures:true,excludePolling:true,sensitivity:"balanced",protectActivity:true,deferRestart:true,idleSeconds:5,
	keepLinked:true, verificationView:true, outputRecovery:true, adaptiveOutput:true, retryReads:true, coverage:true, readChanges:true, artifacts:true, integrity:true, differential:true, tasks: true, evidence: true, restore: true, reminders: true, ...binding?.read().quality });
const schema = z.object({ quality: quality.optional(), hideDeepseekLogin: z.boolean(), images: images.optional() }).strict();
export const imagePreferences = () => ({ ...defaults, ...binding?.read().images });
// Accept older records with a retired video preference.
const storedSchema = schema.extend({ videoDataSaver: z.enum(["auto", "on", "off"]).optional() });
export const uiPreferencesDomain = defineDomain({
	name: "dsh_enhanced_ui", version: 1,
	global: { schema: storedSchema, initial: Object.freeze({ hideDeepseekLogin: false }) }, tables: {}
});
// Store these overrides separately so an older build can still validate its settings.
const switches = [
	"chatSwitcher", "chatSidebar", "workspaceRecency", "manualContinue", "questionLayout", "phonePanel", "touchStop",
	"inlineImages", "inlineAudio", "inlineVideo", "mediaPanel", "imageGuidance",
	"restoreMessages", "imageRecovery", "editChecks", "read_pdf", "inspect_images", "verify_package", "recall_result", "restart_dsh"
];
const oneOf = (...values) => z.union(values.map(value => z.literal(value)));
// Each feature that follows an agent's work: its switch, then its options. [default, allowed values]
const agentWork = {
	completionSound: [true, z.boolean()], completionVolume: ["normal", z.enum(["quiet", "normal", "loud"])], completionTone: ["chime", z.enum(["chime", "bell", "soft"])],
	completionWhen: ["always", z.enum(["always", "background"])], completionAfter: [0, oneOf(0, 10, 30, 60, 300)], completionErrors: [true, z.boolean()],
	turnUndo: [true, z.boolean()], undoDays: [7, oneOf(1, 3, 7, 14, 30)], undoStorage: [2, oneOf(1, 2, 5, 10, 20)], undoFileSize: [32, oneOf(8, 32, 128)], undoNotice: [true, z.boolean()],
	projectChecks: [true, z.boolean()], checkTypes: [true, z.boolean()], checkLint: [true, z.boolean()], checkWhen: ["both", z.enum(["both", "edits", "finish"])],
	checkSeconds: [90, oneOf(30, 90, 180, 300)], checkShown: [10, oneOf(5, 10, 25, 50)],
	reviewCommand: [true, z.boolean()], reviewTarget: ["auto", z.enum(["auto", "changes", "branch", "commit"])], reviewSeverity: ["low", z.enum(["low", "medium", "high"])],
	reviewAfter: ["ask", z.enum(["ask", "fix"])], reviewDiff: ["normal", z.enum(["small", "normal", "large"])], reviewShell: [true, z.boolean()], reviewInstructions: ["", z.string().max(1000)],
	editHints: [true, z.boolean()]
};
const agentWorkDefaults = Object.freeze(Object.fromEntries(Object.entries(agentWork).map(([key, [value]]) => [key, value])));
const agentWorkShape = Object.fromEntries(Object.entries(agentWork).map(([key, [, type]]) => [key, type]));
const featureDefaults = Object.freeze({ ...Object.fromEntries(switches.map(key => [key, true])), answeredNote: "profile", ...agentWorkDefaults });
const overrides = z.object({
	...Object.fromEntries(switches.map(key => [key, z.boolean()])),
	answeredNote: z.enum(["profile", "off", "facts", "full"])
}).partial().strict();
const agentWorkOverrides = z.object(agentWorkShape).partial().strict();
const featurePatch = z.object({ features: overrides.extend(agentWorkShape).partial().strict().refine(value => Object.keys(value).length > 0) }).strict();
const updateSchema = z.union([schema, featurePatch]);
const featureDomain = defineDomain({
	name: "dsh_enhanced_features", version: 1, global: { schema: overrides, initial: Object.freeze({}) }, tables: {}
});
// Its own record as well: going back to a build without these settings leaves the others readable.
const agentWorkDomain = defineDomain({
	name: "dsh_enhanced_agent_work", version: 1, global: { schema: agentWorkOverrides, initial: Object.freeze({}) }, tables: {}
});
/** One view of both records. A change writes only the record it belongs to. */
export function joinFeatureRecords(general, work) {
	const pick = (value, inWork) => Object.fromEntries(Object.entries(value).filter(([key]) => Object.hasOwn(agentWork, key) === inWork));
	const changed = (a, b) => JSON.stringify(Object.entries(a).sort()) !== JSON.stringify(Object.entries(b).sort());
	return {
		readFeatures: () => ({ ...general.get(), ...work.get() }),
		async writeFeatures(value) {
			for (const [record, next] of [[general, pick(value, false)], [work, pick(value, true)]]) if (changed(record.get(), next)) await record.set(Object.freeze(next));
		}
	};
}
let binding;
export const featurePreferences = () => ({ ...featureDefaults, ...binding?.readFeatures?.() });
export const featureEnabled = key => binding?.readFeatures?.()?.[key] ?? featureDefaults[key];
const registrations = new Set();
function syncFeatures() {
	for (const update of registrations) update();
}

// Withdraw disabled tools and guidance from the host, including future model requests.
export function registerFeature(ctx, key, start) {
	if (!ctx.effect) return featureEnabled(key) ? start() : undefined;
	ctx.effect(() => {
		let active = false, remove;
		const update = () => {
			const enabled = featureEnabled(key);
			if (enabled === active) return;
			if (enabled) remove = start();
			else if (typeof remove === "function") remove();
			active = enabled;
		};
		update();
		registrations.add(update);
		return () => {
			registrations.delete(update);
			if (active && typeof remove === "function") remove();
		};
	}, "dsh-enhanced optional " + key);
}
export function registerFeatureTool(ctx, tool) {
	if (ctx.tools) registerFeature(ctx, tool.name, () => ctx.tools.register(tool));
}

export function bindUiPreferences(handle) {
	if (binding) throw new Error("UI preferences already have an owner");
	binding = handle;
	handle.chain = Promise.resolve();
	try { syncFeatures(); }
	catch (error) { binding = undefined; throw error; }
	return () => { if (binding === handle) binding = undefined; };
}
export const uiPreferenceSnapshot = () => ({ available: !!binding, features: featurePreferences(), agentWorkDefaults, images: imagePreferences(), quality: qualityPreferences(), hideDeepseekLogin: binding?.read().hideDeepseekLogin ?? false });
export async function saveUiPreferences(value) {
	const parsed = updateSchema.safeParse(value);
	if (!parsed.success) throw Object.assign(new Error("Check the selected General settings."), { status: 400 });
	if (!binding) throw Object.assign(new Error("UI preferences are still loading. Try again."), { status: 503 });
	const owner = binding;
	const task = owner.chain.then(async () => {
		if (binding !== owner) throw Object.assign(new Error("UI preferences are restarting. Try again."), { status: 503 });
		if (parsed.data.features) {
			if (!owner.writeFeatures) throw Object.assign(new Error("Feature preferences are unavailable."), { status: 503 });
			const previous = owner.readFeatures();
			await owner.writeFeatures(Object.freeze({ ...previous, ...parsed.data.features }));
			try { syncFeatures(); }
			catch (error) {
				await owner.writeFeatures(previous);
				syncFeatures();
				throw error;
			}
			return;
		}
		await owner.write(Object.freeze({ ...owner.read(), ...parsed.data }));
	});
	owner.chain = task.catch(() => {});
	await task;
	return uiPreferenceSnapshot();
}
export const uiPreferencesPlugin = {
	name: "dsh-enhanced-ui-preferences", inject: ["storageDomain"],
	async apply(ctx) {
		const domain = await ctx.storageDomain.open(uiPreferencesDomain);
		ctx.effect(() => () => domain.close(), "dsh-enhanced UI preference storage");
		const features = await ctx.storageDomain.open(featureDomain);
		ctx.effect(() => () => features.close(), "dsh-enhanced feature storage");
		const work = await ctx.storageDomain.open(agentWorkDomain);
		ctx.effect(() => () => work.close(), "dsh-enhanced agent work storage");
		ctx.effect(() => bindUiPreferences({
			read: () => domain.global.get(), write: value => domain.global.set(value),
			...joinFeatureRecords(features.global, work.global)
		}), "dsh-enhanced UI preference binding");
	}
};
export function registerUiPreferences(ctx, { sendJson, readBody, editChecksAllowed = true }) {
	ctx.plugin(uiPreferencesPlugin);
	const handler = async (req, res) => {
		if (!["GET", "POST"].includes(req.method)) return sendJson(res, 405, { ok: false, error: "Use GET or POST." });
		if (!authorizeControl(ctx, req, res, sendJson)) return;
		if (req.method === "POST") {
			if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) return sendJson(res, 415, { ok: false, error: "Expected application/json." });
			let value;
			try {
				const raw = await readBody(req, res, 8192);
				if (raw === null) return;
				value = JSON.parse(raw.toString("utf8"));
			} catch { return sendJson(res, 400, { ok: false, error: "Expected a JSON object." }); }
			try { await saveUiPreferences(value); }
			catch (error) { return sendJson(res, error.status || 500, { ok: false, error: error.status ? error.message : "Could not save UI preferences. The previous setting is unchanged." }); }
		}
		return sendJson(res, 200, { ok: true, settings: { ...uiPreferenceSnapshot(), editChecksAllowed } });
	};
	ctx.effect(() => ctx.webServer.register({ auth: "required", kind: "exact", path: "/dsh-enhanced/ui-preferences", handler }), "dsh-enhanced UI preference route");
}
