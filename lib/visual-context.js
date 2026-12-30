// Use only the current DSH projection. No filesystem paths, private model state or cross-session image index.
import { imagePreferences } from "./ui-preferences.js";

export function visibleTools(session) {
	const calls = new Map(), blocks = [];
	for (const seq of session.surface.nodes) {
		const event = session.eventAt(seq);
		if (event.type === "assistant/message") {
			for (const b of event.data.message.content) if (b.type === "tool-call") calls.set(b.id, b.name);
		}
		if (event.type !== "tool/result") continue;
		const message = session.deriveEventMessage(event);
		if (message.isError) continue;
		const name = calls.get(message.toolCallId);
		let index = 0;
		const start = blocks.length;
		for (const block of message.content) if (block.type === "image") {
			if (!block.offloaded && block.attachment) blocks.push({ seq, index, block, name, turn: event.data?.turn, step: event.data?.step });
			index++;
		}
		if (index === 1 && blocks.length > start) blocks[start].single = true;
	}
	return blocks;
}

// A second read of the same picture: say where it is, without a word on how often or whether to look again.
export function replaceRepeat(session, content) {
	const images = content.filter(b => b.type === "image");
	if (images.length !== 1) return;
	const ref = images[0].attachment;
	if (!/^sha256:[a-f0-9]{64}$/.test(ref?.attachmentId)) return;
	const match = visibleTools(session).some(({ block, name }) => {
		const prior = block.attachment;
		return name === "read_image" && prior.attachmentId === ref.attachmentId &&
			prior.mediaType === ref.mediaType && prior.bytes === ref.bytes;
	});
	if (!match) return;
	return content.map(b => b.type !== "image" ? b : { type: "text",
		text: "[The picture is the same as when read_image showed it above, where you can still see it.]" });
}

export function registerVisualContext(ctx) {
	ctx.on("tools/post-execute", async (exec, result, next) => {
		const decision = await next();
		if (exec.name !== "read_image" || exec.parent || !exec.agent?.session || result.isError ||
			decision.kind !== "accept" || Object.hasOwn(decision, "value") || !imagePreferences().deduplicate) return decision;
		try {
			const content = replaceRepeat(exec.agent.session, decision.content ?? result.content);
			if (content) return { ...decision, content };
		} catch { /* an unfamiliar projection always retains the image */ }
		return decision;
	}, { prepend: true });
}
