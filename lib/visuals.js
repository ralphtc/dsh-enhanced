import { registerFeature } from "./ui-preferences.js";

/** The guide's name in the list of skills. */
export const VISUAL_SKILL = "reply-diagrams";

const PARTS = `Your replies can contain drawings. DSH draws each fenced code block in the language \`visual\`, followed by a short title, where it stands in the text. How parts connect and steps in order are lines with arrows, from the first box to the last:

\`\`\`visual How a letter travels
Letter -> Post office -> Sorted by distance
Sorted by distance -> 3 of 4 stay in the country -> Van, 2 days -> Mailbox
Sorted by distance -> 1 of 4 goes abroad -> Plane, 6 days -> Mailbox
\`\`\`

Lines that name a box in exactly the same words join into one chart, so paths split and meet again. Amounts side by side are bars, --v out of --max, in a block of their own:

\`\`\`visual How long it takes
<div class="bar" style="--v:2;--max:6">By road <b>2 days</b></div>
\`\`\`

A graph is a block of lines: \`x: Years 0 to 30\`, \`y: Balance $0 to $5,000\`, then curves as \`Saved: 1000 * 1.05^x\` and points as \`Goal: (14, 2000)\`.`;
/** Says when, because a model that only reads what drawings are good for may leave them out. */
const WHEN = `When you explain what something looks like, how parts connect, amounts side by side, steps in order, sizes to scale, or how one number affects another, show it in a drawing next to that text. Short answers, code and plain facts need none.`;

/** Part of every conversation, so it only holds what most drawings need. */
export const VISUAL_GUIDANCE = `${PARTS}

DSH places and sizes these, no skill needed. What can be seen, such as a thing, a place, forces, a layout or a screen, is drawn the way it looks. For that, or for sliders to try values, first load the skill \`${VISUAL_SKILL}\`.

${WHEN}`;

/** What a model cannot know by itself, and no more: how a drawing looks is its own choice. An agent loads it when it is about to draw. lib/client.js draws the block. */
export const VISUAL_GUIDE = `Boxes with arrows, bars and graphs stay plain lines, which DSH fits to the screen. The rest is your own HTML and SVG, and nothing loads from a network. Draw what the user showed in a picture from that picture: look at it again first with read_image, then keep its places, proportions, colors and surroundings.

\`\`\`visual A glass of water
<input type="range" name="level" title="Filled to" min="0" max="11" value="7" data-unit="cm">
<svg class="scene" viewBox="0 0 200 180">
  <linearGradient id="glass"><stop stop-color="#c3d6df"/><stop offset=".3" stop-color="#f4fafc"/><stop offset="1" stop-color="#b4cad5"/></linearGradient>
  <path d="M60 20L70 166H130L140 20Z" fill="url(#glass)" stroke="#8ea9b6"/>
  <path id="water" fill="#4f9fcf"/>
  <line id="size" x1="160" y1="160" x2="160" marker-start="url(#arrow)" marker-end="url(#arrow)"/>
</svg>
<script>
const $ = id => document.getElementById(id);
function draw(v) {
  const top = 160 - v.level * 12, half = y => 30 + (166 - y) * 0.068 - 3;
  $("water").setAttribute("d", \`M\${100 - half(top)} \${top}H\${100 + half(top)}L\${100 + half(160)} 160H\${100 - half(160)}Z\`);
  $("size").setAttribute("y2", top);
  $("size").dataset.label = v.level + " cm";
}
</script>
\`\`\`

What DSH adds, all optional:

- data-label="..." on a shape, line or group takes the place of <text>: DSH writes it where nothing is in the way. You decide what needs one. A line with two arrowheads is a measure. url(#arrow) is defined.
- class="scene" gives a thing, plan or map a grey ground, or its own with style="background:#...".
- var(--text), var(--muted), var(--soft), var(--good), var(--bad), var(--c1) to var(--c6) and the deeper var(--d1) to var(--d6) suit light and dark mode. They are for charts; things have colors of their own.
- draw(v) runs first and after every change, with each input's value by its name. data-play="6" gives a range a Play button for 6 seconds, data-loop repeats it.
- <section data-view="Front"> is one of several views, with buttons to switch.
- Graph lines below inputs need no script: formulas know each value by its name.
- SVGs with the same viewBox share one scale. About 320 wide suits a phone.`;

/** For an agent that cannot load skills. */
export const VISUAL_WHOLE = `${PARTS}

${WHEN}

${VISUAL_GUIDE}`;

export function registerVisuals(ctx) {
	ctx.inject?.(["systemPrompt"], scope => {
		// Without the skill tool an agent could not load the guide, so it gets both.
		const loads = target => Boolean(scope.get("skills") && scope.get("tools")?.get("skill", target));
		registerFeature(scope, "visuals", () => scope.systemPrompt.section({
			name: "ui:dsh-enhanced-visuals",
			order: scope.systemPrompt.getSectionOrder("DELIVERABLE_FILE_REFERENCES") + 2,
			text: ({ agent, scope: target }) => loads(agent ?? target) ? VISUAL_GUIDANCE : VISUAL_WHOLE,
			interpolate: false,
			retirement: "Drawing with visual code blocks is no longer available."
		}));
	});
	ctx.inject?.(["skills"], scope => {
		registerFeature(scope, "visuals", () => scope.skills.register({
			name: VISUAL_SKILL,
			description: "How to draw things, places, forces, layouts, screens and sliders in a `visual` block. Boxes with arrows, bars and graphs do not need it.",
			source: "runtime",
			provider: "dsh-enhanced",
			content: VISUAL_GUIDE
		}));
	});
}
