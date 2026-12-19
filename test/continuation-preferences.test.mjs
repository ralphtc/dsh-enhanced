import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Context } from "@deepseek-ai/cordis";
import Storage from "@deepseek-ai/dsh-storage";
import * as StorageJson from "@deepseek-ai/dsh-storage-json";
import * as StorageDomain from "@deepseek-ai/dsh-storage-domain";
import { continuationPreferencesPlugin, continuationSettings, saveContinuationPreferences, bindContinuationPreferences } from "../lib/continuation.js";
const root = await mkdtemp(join(tmpdir(), "dsh-continuation-preferences-"));
try {
	assert(!continuationSettings().available); assert(!continuationSettings().autoContinue);
	for (const expected of [false, true]) {
		const ctx = new Context(), fibers = [];
		try {
			for (const [plugin, config] of [[Storage], [StorageJson, { root }], [StorageDomain, { backend: "json" }], [continuationPreferencesPlugin]]) {
				const fiber = ctx.plugin(plugin, config); fibers.push(fiber); await fiber.await();
			}
			assert.equal(continuationSettings().autoContinue, expected); assert.equal(continuationSettings().maxContinuations, expected ? 3 : 2);
			if (!expected) await saveContinuationPreferences({ autoContinue: true, maxContinuations: 3 });
		} finally { for (const fiber of fibers.reverse()) await fiber.dispose(); }
		assert(!continuationSettings().available); assert(!continuationSettings().autoContinue);
	}
	console.log("PASS continuation preferences default off and persist independently through native storage disposal/reopen");
	for (const value of [null, {}, [], { autoContinue: true, maxContinuations: 1.5 }, { autoContinue: true, maxContinuations: 0 }, { autoContinue: true, maxContinuations: 6 }, { autoContinue: true, maxContinuations: 2, enabled: true }]) await assert.rejects(saveContinuationPreferences(value), e => e.status === 400);
	await assert.rejects(saveContinuationPreferences({ autoContinue: true, maxContinuations: 2 }), e => e.status === 503);
	let value = { autoContinue: false, maxContinuations: 2 }, fail = false;
	const release = bindContinuationPreferences({ read: () => value, async write(next) { if (fail) throw Error("fixture write failure"); value = next; } });
	try {
		await Promise.all([saveContinuationPreferences({ autoContinue: true, maxContinuations: 3 }), saveContinuationPreferences({ autoContinue: false, maxContinuations: 4 })]);
		assert.deepEqual(value, { autoContinue: false, maxContinuations: 4 }); fail = true;
		await assert.rejects(saveContinuationPreferences({ autoContinue: true, maxContinuations: 1 })); assert(!continuationSettings().autoContinue);
		fail = false; assert.equal(continuationSettings().showNotices, false, "settings saved before the notice option read as hidden");
		await saveContinuationPreferences({ autoContinue: false, maxContinuations: 4, showNotices: true }); assert.equal(continuationSettings().showNotices, true);
		await assert.rejects(saveContinuationPreferences({ autoContinue: false, maxContinuations: 4, showNotices: "yes" }), e => e.status === 400);
	} finally { release(); }
	console.log("PASS strict bounds, serialized saves, failed-write preservation and fail-closed unavailable settings; the notice option defaults to hidden for older settings");
} finally { await rm(root, { recursive: true, force: true }); }
