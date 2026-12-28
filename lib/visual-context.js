// Use only the current DSH projection. No filesystem paths, private model state or cross-session image index.
import { createRequire } from "node:module";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { imagePreferences, registerFeatureTool } from "./ui-preferences.js";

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
			if (!block.offloaded && block.attachment) blocks.push({ seq, index, block, name, time: event.time, turn: event.data?.turn, step: event.data?.step });
			index++;
		}
		if (index === 1 && blocks.length > start) blocks[start].single = true;
	}
	return blocks;
}

const repeats = new WeakMap();
export function replaceRepeat(session, content) {
	const images = content.filter(b => b.type === "image");
	if (images.length !== 1) return;
	const ref = images[0].attachment;
	if (!/^sha256:[a-f0-9]{64}$/.test(ref?.attachmentId)) return;
	const match = visibleTools(session).findLast(({ block, name }) => {
		const prior = block.attachment;
		return name === "read_image" && prior.attachmentId === ref.attachmentId &&
			prior.mediaType === ref.mediaType && prior.bytes === ref.bytes;
	});
	if (!match) return;
	let counts = repeats.get(session);
	if (!counts) repeats.set(session, counts = new Map());
	const key = match.seq + "." + match.index;
	const count = (counts.get(key) ?? 0) + 1;
	if (counts.size >= 256 && !counts.has(key)) counts.delete(counts.keys().next().value);
	counts.set(key, count);
	const elapsed = Number.isFinite(match.time) ? " " + Math.max(0, Math.round((Date.now()-match.time)/1000)) + "s since original." : "";
	return content.map(b => b.type !== "image" ? b : { type: "text",
		text: "[Exact match for visible read_image " + key + ". Repeat " + count + "." + elapsed + " Reuse that image or request inspect_images original with this ID.]" });
}

function codec() {
	const require = createRequire(import.meta.url);
	try { return require("sharp"); } catch {
		try { return createRequire(require.resolve("@deepseek-ai/dsh-tools"))("sharp"); } catch { return null; }
	}
}

export async function compose(store, refs, args, signal, edge) {
	if (args.action === "crop" && (refs.length !== 1 || !Array.isArray(args.region) || args.region.length !== 4 ||
		!args.region.every((v,i) => Number.isSafeInteger(v) && v >= (i < 2 ? 0 : 1)))) {
		throw Error("Crop one image with [left, top, width, height] in pixels.");
	}
	const sharp = codec();
	if (!sharp) return { refs, note: "No local image codec. Returning the requested originals." };
	const sources = [];
	for (const ref of refs) {
		const { data } = await store.readImage(ref, signal);
		sources.push(sharp(data, { limitInputPixels: 64_000_000 }).rotate());
	}
	if (args.action === "crop") {
		const [left, top, width, height] = args.region;
		const meta = await sources[0].metadata();
		const swapped = meta.orientation >= 5 && meta.orientation <= 8;
		if (left + width > (swapped ? meta.height : meta.width) || top + height > (swapped ? meta.width : meta.height))
			throw Error("Crop exceeds the oriented image bounds.");
		const data = await sources[0].extract({left, top, width, height})
			.resize(edge, edge, {fit:"inside", withoutEnlargement:true}).png().toBuffer();
		const ref = await store.saveImage({data, mediaType:"image/png", name:"crop.png"});
		return {refs:[ref], note:"Crop [left, top, width, height] " + JSON.stringify(args.region)};
	}
	let image, note = "";
	if (args.action === "consolidate") {
		// Compare to the last retained frame, so small progressive changes accumulate.
		// Preserve both endpoints. This operates on the sheet only, never on history.
		const chosen = [], indexes = [];
		const tolerance = Math.max(0, Math.min(10, args.tolerance ?? 1));
		let previous;
		for (const [i, source] of sources.entries()) {
			const meta = await source.metadata();
			const pixels = await source.clone().resize(96, 96, { fit: "fill" }).ensureAlpha().toColourspace("srgb").raw().toBuffer();
			let changed = 0;
			if (previous && meta.width === previous.width && meta.height === previous.height) {
				for (let j=0; j<pixels.length; j+=4) {
					for (let c=0;c<4;c++) if (Math.abs(previous.pixels[j+c]-pixels[j+c])>12) { changed++; break; }
				}
				if (i !== sources.length-1 && changed * 100 <= tolerance * 96 * 96) continue;
			}
			previous = { pixels, width: meta.width, height: meta.height };
			chosen.push(source);
			indexes.push(i+1);
		}
		sources.splice(0, sources.length, ...chosen);
		note = "Showing input positions " + indexes.join(", ") + " in order. Subtle changes can be missed. All original IDs remain available.";
	}
	if (args.action === "compare") {
		if (sources.length !== 2) throw Error("Compare exactly two images.");
		if (refs.some(r => r.width * r.height > 16_000_000)) throw Error("Compare images up to 16 megapixels or use a sheet.");
		const raw = await Promise.all(sources.map(s => s.clone().ensureAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true })));
		const { width, height } = raw[0].info;
		if (raw[1].info.width === width && raw[1].info.height === height) {
			let left = width, top = height, right = -1, bottom = -1, changed = 0;
			const a = raw[0].data, b = raw[1].data;
			for (let i = 0; i < a.length; i += 4) {
				if (Math.max(Math.abs(a[i]-b[i]), Math.abs(a[i+1]-b[i+1]), Math.abs(a[i+2]-b[i+2]), Math.abs(a[i+3]-b[i+3])) <= 8) continue;
				const x = i/4 % width, y = Math.floor(i/4 / width);
				left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); changed++;
			}
			note = changed + " pixels differ above 8/255.";
			if (changed) {
				const region = { left: Math.max(0,left-16), top: Math.max(0,top-16) };
				region.width = Math.min(width,right+17)-region.left;
				region.height = Math.min(height,bottom+17)-region.top;
				note += " Before and after crop " + JSON.stringify(region);
				for (const s of sources) s.extract(region);
			}
		} else note = "Different dimensions. Compare visually.";
	}
	const columns = Math.ceil(Math.sqrt(sources.length)), rows = Math.ceil(sources.length/columns);
	const cells = [];
	for (const [i, source] of sources.entries()) {
		const input = await source.resize(edge, edge, { fit: "contain", background: "#202124", withoutEnlargement: true }).png().toBuffer();
		cells.push({ input, left: i%columns*edge, top: Math.floor(i/columns)*edge });
	}
	image = sharp({ create: { width: columns*edge, height: rows*edge, channels: 3, background: "#202124" } }).composite(cells);
	const ref = await store.saveImage({ data: await image.png().toBuffer(), mediaType: "image/png", name: "comparison.png" });
	return { refs: [ref], note };
}

const refSchema = {
	type: "object", additionalProperties: false,
	properties: {
		attachmentId: { type: "string", required: true }, mediaType: { type: "string", required: true },
		bytes: { type: "integer", required: true }, width: { type: "integer", required: true }, height: { type: "integer", required: true },
		name: { type: "string" },
		originalDimensions: { type: "object", additionalProperties: false, properties: { width: { type: "integer" }, height: { type: "integer" } } }
	}
};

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
	registerFeatureTool(ctx, defineTool({
		name: "inspect_images",
		description: "Inspect or compare captured tool images by visible sequence.index IDs. Compare returns a changed-region crop. List IDs, resend originals, crop or make a sheet (row order). Consolidate only on explicit request. Re-read files for current contents.",
		parameters: {
			action: { type: "string", required: true, enum: ["list", "original", "sheet", "compare", "consolidate", "crop"] },
			ids: { type: "array", items: { type: "string" }, description: "Visible tool image IDs (sequence.index) from list. Preserve as strings." },
			region: { type: "array", items: { type: "integer" }, description: "Crop only. [left, top, width, height] in oriented image pixels." },
			tolerance: { type: "number", description: "Consolidate only. Hide intermediate frames below this percentage of changed sample pixels (0–10, default 1)." },
			detail: { type: "integer", description: "Pixels per tile, 128–768." }
		},
		isConcurrencySafe: () => true,
		output: {
			schema: { type: "object", additionalProperties: false, properties: { text: { type: "string", required: true }, images: { type: "array", required: true, items: refSchema } } },
			render: (_, value) => [{ type: "text", text: value.text }, ...value.images.map(attachment => ({ type: "image", attachment }))]
		},
		async execute(args, exec) {
			const visible = visibleTools(exec.agent.session);
			const available = new Map(visible.map(({ seq, index, block }) => [seq + "." + index, block.attachment]));
			if (args.action === "list") return { text: JSON.stringify(visible.slice(-50).map(({seq,index,block,time}) => {
				const id = seq + "." + index, r = block.attachment;
				return { id, name: r.name, width: r.width, height: r.height, time, repeats: repeats.get(exec.agent.session)?.get(id) ?? 0 };
			})), images: [] };
			if (!args.ids?.length || args.ids.length > 9) throw Error("Choose 1–9 visible image IDs.");
			const refs = args.ids.map(id => {
				const ref = available.get(id);
				if (!ref) throw Error("Image is no longer visible. Re-read its original file.");
				return ref;
			});
			if (args.action === "original") return { text: "Originals " + args.ids.join(", "), images: refs };
			const result = await compose(ctx.get("attachments"), refs, args, exec.signal, Math.max(128, Math.min(768, args.detail ?? imagePreferences().tile)));
			return { text: args.ids.join(", ") + ". " + result.note, images: result.refs };
		}
	}));
}
