// DSH renders inline images. Historical show_image calls still use the gallery.
window.__ModuleLoader__.load({
	id: "dsh-enhanced",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		const React = react;
		const { createPortal } = require("react-dom");
		const { FileTypeIcon, MarkdownText, useMarkdownDelegate } = require("@deepseek-ai/dsh-client-ui-primitives/client");
		const { Menu, Modal, Button, Input, Switch, Toast, StateDot, IconEllipsisOutlineRegular, IconPinOutlineRegular, IconPinFillRegular, IconEditOutlineRegular, IconBranchOutlineRegular, IconArchiveOutlineRegular, IconUnarchiveOutlineRegular, IconCopyOutlineRegular, IconChevronDownOutlineRegular, IconFolderCloseRegular, IconSearchOutlineRegular, IconSlidersTwoOutlineRegular, IconClockOutlineRegular, IconQueueOutlineRegular, IconArchiveOffOutlineRegular, IconArchiveCheckOutlineRegular, IconCloseFillRegular, IconTrashOutlineRegular, IconTrashOutlineMedium, IconWarningOutlineRegular, IconRefreshOutlineMedium, IconStopFillMedium, ICON_MEDIUM_STROKE, Tooltip, IconPlayOutlineRegular, IconPauseOutlineRegular } = require("@deepseek-ai/dsh-client-ui-primitives/client");

		// Match stable card structure so narrow layouts can stack controls above the question.
		const QUESTION_CARD = "[data-question-key] > section";
		// Cap the scrollable question to leave space for answers.
		const QUESTION_CARD_CSS = QUESTION_CARD + ` { container: dsh-question-card / inline-size; }
		` + QUESTION_CARD + ` > header > :first-child { min-width: 0; overflow-wrap: anywhere; max-height: min(26vh, 220px); overflow-y: auto; overscroll-behavior: contain; }
		` + QUESTION_CARD + ` > [data-question-scroll] { min-height: min(22vh, 150px); }
		@container dsh-question-card (max-width: 560px) {
			` + QUESTION_CARD + ` > header { flex-wrap: wrap; row-gap: 4px; }
			` + QUESTION_CARD + ` > header > :first-child { flex: 1 1 100%; }
			` + QUESTION_CARD + ` > header > :last-child { order: -1; flex: 1 1 100%; justify-content: flex-end; flex-wrap: wrap; min-width: 0; }
			` + QUESTION_CARD + ` > header > :last-child > span { white-space: normal; margin-right: auto; min-width: 0; }
		}`;
		// On phones the native icon transition clips the job count.
		const SESSION_PANEL_TOGGLE_CSS = `
		@media (width <= 767px), (prefers-reduced-motion: reduce) {
			[data-session-panel-toggle] [class*="_collapse"], [data-session-panel-toggle] [class*="_collapse"] > *, [data-session-panel-toggle] [class*="_count"] { transition: none !important; }
		}`;
		function installQuestionCardStyles() { return installResponsiveStyle("question-card", QUESTION_CARD_CSS); }
		const SETTINGS_CONTROLS_CSS = `
.dshe-settings-disclosure { box-sizing: border-box; display: flex; align-items: center; gap: 12px; width: 100%; margin: 0; padding: 0;
	border: 0; background: transparent; color: inherit; font: inherit; text-align: start; cursor: pointer; }
.dshe-settings-disclosure:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; border-radius: var(--dsw-radius-sm, 6px); }
.dshe-settings-disclosure > svg { flex: none; color: var(--dsw-alias-label-tertiary); transition: transform .15s ease-out; }
.dshe-settings-disclosure[aria-expanded="true"] > svg { transform: rotate(180deg); }
.dshe-settings-disclosure-copy { display: flex; flex: 1 1 auto; flex-direction: column; min-width: 0; }
.dshe-settings-disclosure-title { color: var(--dsw-alias-label-primary); font-size: 14px; line-height: 22px; }
.dshe-settings-disclosure-description { margin-top: 4px; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.dshe-settings-disclosure[data-compact] { width: auto; gap: 4px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.dshe-settings-disclosure[data-compact] > svg { color: inherit; }
@media (hover: hover) { .dshe-settings-disclosure:hover > svg, .dshe-settings-disclosure[data-compact]:hover { color: var(--dsw-alias-label-primary); } }
.dshe-settings-subrows { display: flex; flex-direction: column; gap: 12px; margin-top: 14px; }
.dshe-settings-subrow { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 32px;
	color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; }
[data-dshe-features] [role="group"] { display: flex; flex-direction: column; gap: 8px; }
[data-dshe-features] .dshe-settings-subrow > :last-child { flex: none; }
[data-dshe-features] strong { font-size: 13px; font-weight: 600; }
.dshe-work-options { display: flex; flex-direction: column; gap: 8px; padding-inline-start: 12px; border-inline-start: 1px solid var(--dsw-alias-border-l2); }
[data-dshe-work] > .dshe-settings-subrows, [data-dshe-limits] > .dshe-settings-subrows { gap: 20px; }
.dshe-limit-controls { display: flex; align-items: center; justify-content: flex-end; gap: 12px; }
.dshe-work-actions { display: flex; justify-content: flex-end; }
.dshe-work-alert { margin: 8px 0 0; color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 18px; }
.dshe-work-text { display: flex; flex-direction: column; gap: 6px; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; }
.dshe-work-text textarea { box-sizing: border-box; width: 100%; min-height: 72px; padding: 7px 10px; resize: vertical; font: inherit; color: inherit;
	border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md, 8px); background: var(--dsw-alias-bg-layer-2); }
.dshe-work-text textarea:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
@media (pointer: coarse) { .dshe-work-text textarea { font-size: 16px; } }
.dshe-settings-subnote { margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
[data-dshe-quality]{container-type:inline-size}
.dshe-settings-disclosure-copy,.dshe-settings-subrows,.dshe-settings-subrow>span{min-width:0;overflow-wrap:anywhere}
.dshe-settings-subrow>[role=switch]{flex-shrink:0}
.dshe-settings-subrow:has(button[aria-haspopup="menu"]){flex-wrap:wrap;row-gap:6px}
.dshe-settings-subrow:has(button[aria-haspopup="menu"])>:last-child{margin-inline-start:auto;max-width:100%}
.dshe-settings-subrow button[aria-haspopup="menu"]{max-width:100%;white-space:normal;height:auto;min-height:32px;overflow-wrap:anywhere}
.dshe-settings-subrow[aria-busy=true]>button{cursor:progress}
.dshe-check-names input{box-sizing:border-box;min-width:0;width:45%;padding:7px 10px;line-height:22px;font:inherit;border-radius:var(--dsw-radius-md,8px);border:1px solid var(--dsw-alias-border-l2);color:inherit;background:var(--dsw-alias-bg-layer-2)}
.dshe-check-names input:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
@container (max-width:420px){.dshe-check-names{flex-direction:column;align-items:stretch;gap:6px}.dshe-check-names input{width:100%;font-size:16px}}
@media (prefers-reduced-motion:no-preference){.dshe-settings-subrows{animation:dshe-reveal 140ms ease-out}}
@keyframes dshe-reveal{from{opacity:0;transform:translateY(-3px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion: reduce) { .dshe-settings-disclosure > svg { transition: none; } }`;
		function SettingsDisclosure({ title, description, open, onToggle, compact = false }) {
			return React.createElement("button", { type: "button", className: "dshe-settings-disclosure", "data-compact": compact || undefined,
				"aria-expanded": open, onClick: onToggle },
				compact ? React.createElement("span", null, title) : React.createElement("span", { className: "dshe-settings-disclosure-copy" },
					React.createElement("span", { className: "dshe-settings-disclosure-title" }, title),
					description ? React.createElement("span", { className: "dshe-settings-disclosure-description" }, description) : null),
				React.createElement(IconChevronDownOutlineRegular, { size: compact ? 14 : 16, "aria-hidden": true }));
		}
		function MenuSelect({ label, value, options, disabled, onChange, format=String }) {
			const [open, setOpen] = React.useState(false);
			return React.createElement(Menu, { open, portal: true, align: "end", autoFocus: true, onClose: () => setOpen(false), selectedId: String(value),
				items: options.map(option => ({ id: String(option), label: format(option) })),
				onSelect: id => { setOpen(false); onChange(options.find(option=>String(option)===id) ?? Number(id)); },
				anchor: React.createElement(Button, { variant: "outline", disabled, "aria-label": label, "aria-haspopup": "menu", "aria-expanded": open, onClick: () => setOpen(!open) },
					format(value), React.createElement(IconChevronDownOutlineRegular, { size: 16, "aria-hidden": true })) });
		}
		function installResponsiveStyle(name, css) {
			if (typeof document === "undefined" || !document.head) return;
			const path = "dsh-enhanced/" + name + ".css";
			if (document.querySelector('style[data-plugin-css="' + path + '"]')) return;
			const style = document.createElement("style");
			style.setAttribute("data-plugin-css", path);
			style.textContent = css;
			document.head.appendChild(style);
			return () => style.remove();
		}

		// The host owns recovery deadlines and decides whether deletion needs confirmation.
		const BIN_NS = "dsh-enhanced-bin";
		const binEn = {
			nav: "Recycle Bin", delete: "Delete session", cancel: "Cancel", close: "Close",
			confirmTitle: "Stop and move this chat to the Recycle Bin?", confirm: "Stop and move to Recycle Bin",
			confirmDesc: "“{title}” still has work in progress. Deleting stops it first; you can recover the chat in Settings → Recycle Bin for {days} days, and the stopped work will not resume on its own. After {days} days, its stored conversation is permanently deleted.",
			activity: "Work that will be stopped", turn: "The turn in progress",
			"subagents.one": "{n} running subagent: {names}", "subagents.other": "{n} running subagents: {names}",
			"jobs.one": "{n} background job: {names}", "jobs.other": "{n} background jobs: {names}",
			"schedules.one": "{n} scheduled reminder: {names}", "schedules.other": "{n} scheduled reminders: {names}",
			"other.one": "{n} other item of work ({kind})", "other.other": "{n} other items of work ({kind})", listSeparator: ", ",
			moved: "Chat moved to the Recycle Bin in Settings. You can ", stoppedMoved: "Chat stopped and moved to the Recycle Bin in Settings. You can ",
			undo: "undo", deleteFailed: "Could not delete the chat: {message}", undoFailed: "Could not recover the chat: {message}",
			pending: "Stopping and moving…", loading: "Loading deleted chats…", empty: "The Recycle Bin is empty.",
			hint: "Deleted chats can be recovered until their deadline. Expired chats are removed automatically while DSH is running, or when it next starts. Recovery does not resume stopped work.",
			retention: "Keep deleted chats for", days: "{days} days", retentionHint: "Applies to chats you delete from now on. Chats already here keep their deadline.",
			restore: "Recover", restoring: "Recovering…", refresh: "Refresh", deletedAt: "Deleted", expiresAt: "Recovery deadline",
			expired: "Expired — cleanup pending", recovered: "Chat recovered.", archived: "Chats that were archived return to the archived view.",
			search: "Find a deleted chat", noMatches: "No deleted chats match your search.", cleanupError: "Cleanup will retry automatically."
		};
		const binZh = {
			nav: "回收站", delete: "删除会话", cancel: "取消", close: "关闭",
			confirmTitle: "停止并将此对话移至回收站？", confirm: "停止并移至回收站",
			confirmDesc: "“{title}”仍有正在进行的工作。删除会先停止这些工作；{days} 天内可在设置 → 回收站恢复对话，被停止的工作不会自动继续。{days} 天后将永久删除已保存的对话。",
			activity: "将被停止的工作", turn: "进行中的回合",
			"subagents.one": "{n} 个运行中的子智能体：{names}", "subagents.other": "{n} 个运行中的子智能体：{names}",
			"jobs.one": "{n} 个后台任务：{names}", "jobs.other": "{n} 个后台任务：{names}",
			"schedules.one": "{n} 条定时提醒：{names}", "schedules.other": "{n} 条定时提醒：{names}",
			"other.one": "{n} 项其他工作（{kind}）", "other.other": "{n} 项其他工作（{kind}）", listSeparator: "、",
			moved: "对话已移至设置中的回收站，可", stoppedMoved: "已停止并移至设置中的回收站，可",
			undo: "撤销", deleteFailed: "未能删除对话：{message}", undoFailed: "未能恢复对话：{message}",
			pending: "正在停止并移动…", loading: "正在加载已删除的对话…", empty: "回收站为空。",
			hint: "已删除的对话可在截止时间前恢复。到期后会在 DSH 运行期间或下次启动时自动删除。恢复不会重新启动已停止的工作。",
			retention: "已删除对话的保留时间", days: "{days} 天", retentionHint: "仅适用于此后删除的对话。回收站中已有的对话保持原截止时间。",
			restore: "恢复", restoring: "正在恢复…", refresh: "刷新", deletedAt: "删除时间", expiresAt: "恢复截止时间",
			expired: "已到期，等待清理", recovered: "对话已恢复。", archived: "原先已归档的对话会恢复到归档视图。",
			search: "查找已删除的对话", noMatches: "没有符合搜索条件的已删除对话。", cleanupError: "将自动重试清理。"
		};
		const DESTRUCTIVE_BUTTON = { "--dsw-alias-button-primary-fill": "var(--dsw-alias-state-error-primary)", "--dsw-alias-button-primary-hover": "var(--dsw-alias-state-error-primary)" };
		const binStyle = {
			error: { color: "var(--dsw-alias-state-error-primary)", fontSize: 13 },
			activity: { margin: "0 0 8px", paddingLeft: 18, fontSize: 13, lineHeight: "20px", overflowWrap: "anywhere" },
			status: { fontSize: 12, lineHeight: "18px", opacity: 0.72 }
		};
		const BIN_SETTINGS_CSS = `
.dshe-bin { display:flex; flex-direction:column; gap:24px; min-width:0; padding:8px 0; color:var(--dsw-alias-label-primary); }
.dshe-bin h2 { margin:0; font-size:18px; line-height:28px; font-weight:500; }
.dshe-bin .bin-description { margin:4px 0 0; color:var(--dsw-alias-label-tertiary); font-size:13px; line-height:20px; }
.dshe-bin .bin-card { min-width:0; padding:0 16px; border:.5px solid var(--dsw-alias-settings-card-stroke); border-radius:var(--dsw-radius-xl); background:var(--dsw-alias-settings-card-fill); }
.dshe-bin .bin-toolbar { display:flex; align-items:center; flex-wrap:wrap; gap:8px; padding:16px 0; }
.dshe-bin .bin-search { box-sizing:border-box; flex:1 1 10rem; min-width:0; height:36px; padding-inline:10px; }
.dshe-bin .bin-toolbar > button { margin-inline-start:auto; }
.dshe-bin .bin-list { list-style:none; margin:0; padding:0; }
.dshe-bin .bin-row { display:flex; align-items:center; flex-wrap:wrap; gap:8px 16px; padding:16px 0; border-top:.5px solid var(--dsw-alias-border-l2); }
.dshe-bin .bin-retention { display:flex; align-items:center; gap:16px; padding:16px 0; }
.dshe-bin .bin-retention > :last-child { flex:none; }
.dshe-bin .bin-chat { flex:1 1 12rem; min-width:0; overflow-wrap:anywhere; }
.dshe-bin .bin-title { margin:0; font-size:14px; line-height:22px; font-weight:500; }
.dshe-bin .bin-row-description { margin:4px 0 0; color:var(--dsw-alias-label-tertiary); font-size:13px; line-height:20px; }
.dshe-controls .bin-list > .bin-row:first-child { border-top:0; }
.dshe-bin .bin-dates { display:flex; flex-wrap:wrap; gap:4px 20px; margin:4px 0 0; font-size:12px; line-height:18px; }
.dshe-bin .bin-dates dt, .dshe-bin .bin-state { color:var(--dsw-alias-label-tertiary); }
.dshe-bin .bin-dates dd { margin:0; color:var(--dsw-alias-label-secondary); }
.dshe-bin .bin-action { margin-inline-start:auto; max-width:100%; text-align:end; overflow-wrap:anywhere; }
.dshe-bin .bin-expired, .dshe-bin .bin-cleanup { color:var(--dsw-alias-state-warn-label); font-size:12px; line-height:18px; }
.dshe-bin .bin-cleanup { margin:4px 0 0; }
.dshe-bin .bin-state, .dshe-bin .bin-feedback { margin:0; padding:12px 0; border-top:.5px solid var(--dsw-alias-border-l2); font-size:13px; line-height:20px; overflow-wrap:anywhere; }
.dshe-bin .bin-feedback { color:var(--dsw-alias-state-success-primary); }
.dshe-bin .bin-feedback[role="alert"] { color:var(--dsw-alias-state-error-primary); }`;
		// Available only while the Recycle Bin UI is mounted.
		let openBinDelete = null;
		async function binRequest(action, sessionId, extra) {
			const response = await fetch("/dsh-enhanced/recycle-bin", {
				method: action ? "POST" : "GET", cache: "no-store", credentials: "same-origin",
				headers: { "X-Dsh-Enhanced": "1", ...(action ? { "Content-Type": "application/json" } : {}) },
				...(action ? { body: JSON.stringify({ action, sessionId, ...extra }) } : {})
			});
			let data;
			try { data = await response.json(); } catch { throw new Error("Recycle Bin is unavailable. Restart DSH and refresh this tab after installing the plugin."); }
			if (!response.ok || !data.ok) {
				const error = new Error(data.error || "Recycle Bin request failed");
				if (typeof data.code === "string") error.code = data.code;
				if (Array.isArray(data.activity)) error.activity = data.activity;
				if (data.retentionDays) error.retentionDays = data.retentionDays;
				throw error;
			}
			return data;
		}
		function binActivityLine(entry, t) {
			const items = Array.isArray(entry.items) ? entry.items : [];
			const n = items.length;
			const names = items.map(item => item.label ?? item.id).join(t("listSeparator"));
			const plural = n === 1 ? "one" : "other";
			switch (entry.kind) {
				case "turn": return t("turn");
				case "subagent": return t("subagents." + plural, { n, names });
				case "job": return t("jobs." + plural, { n, names });
				case "schedule": return t("schedules." + plural, { n, names });
				default: return t("other." + plural, { kind: entry.kind, n });
			}
		}
		function IconPowerOutlineMedium({ size = 16 }) {
			return React.createElement("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", xmlns: "http://www.w3.org/2000/svg", "aria-hidden": "true", stroke: "currentColor", strokeWidth: ICON_MEDIUM_STROKE, strokeLinecap: "round", strokeLinejoin: "round" },
				React.createElement("path", { d: "M4.25 3.75a5.75 5.75 0 1 0 7.5 0M8 1.5v5.75" }));
		}
		function registerRecycleBin(ctx) {
			const id = "dsh-enhanced-recycle-bin";
			ctx.effect(() => ctx.locale.register(BIN_NS, { en: binEn, zh: binZh }), "dsh-enhanced recycle-bin locale");
			// A sequence number lets the overlay replay identical notices.
			let request = null, notice = null, noticeSeq = 0;
			const listeners = new Set();
			const publish = () => { for (const listener of listeners) listener({ request, notice }); };
			const setRequest = next => { request = next; publish(); };
			const showNotice = next => { notice = { ...next, seq: ++noticeSeq }; publish(); };
			const dismissNotice = seq => { if (notice?.seq === seq) { notice = null; publish(); } };
			const refreshSessions = () => ctx.sessions.refresh().catch(error => console.warn("dsh-enhanced: session list refresh failed:", error));
			const undoDelete = sessionId => binRequest("restore", sessionId).then(refreshSessions,
				reason => showNotice({ kind: "undoFailed", message: reason.message }));
			// Ask before stopping work when the host rejects immediate deletion.
			const startDelete = async target => {
				try {
					await binRequest("delete", target.sessionId);
					showNotice({ kind: "moved", sessionId: target.sessionId });
					await refreshSessions();
				} catch (reason) {
					if (reason.code === "session-active" && reason.activity?.length) setRequest({ ...target, activity: reason.activity, days: reason.retentionDays });
					else showNotice({ kind: "deleteFailed", message: reason.message });
				}
			};
			openBinDelete = startDelete;
			ctx.effect(() => () => { if (openBinDelete === startDelete) openBinDelete = null; }, "dsh-enhanced recycle-bin delete opener");
			function DeleteOverlay(props) {
				const [state, setState] = React.useState({ request, notice });
				React.useEffect(() => { listeners.add(setState); setState({ request, notice }); return () => listeners.delete(setState); }, []);
				const { t } = props;
				const shown = state.notice;
				const toast = shown ? React.createElement(Toast, {
					key: shown.seq, holdMs: 6000, onDone: () => dismissNotice(shown.seq),
					...(shown.kind === "moved" || shown.kind === "stopped" ? {
						text: t(shown.kind === "moved" ? "moved" : "stoppedMoved"), tone: "success",
						actions: [{ label: t("undo"), onClick: () => { dismissNotice(shown.seq); undoDelete(shown.sessionId); } }]
					} : { text: t(shown.kind, { message: shown.message }), icon: React.createElement(IconWarningOutlineRegular, {}) })
				}) : null;
				return React.createElement(React.Fragment, null,
					state.request ? React.createElement(DeleteForm, { ...props, target: state.request, key: state.request.sessionId }) : null,
					toast);
			}
			function DeleteForm({ target, t }) {
				const [busy, setBusy] = React.useState(false);
				const [error, setError] = React.useState("");
				const close = () => { if (!busy) setRequest(null); };
				const confirm = async () => {
					setBusy(true); setError("");
					try {
						await binRequest("delete", target.sessionId, { stopActivity: true });
						setRequest(null);
						showNotice({ kind: "stopped", sessionId: target.sessionId });
						await refreshSessions();
					} catch (reason) { setError(reason.message); }
					finally { setBusy(false); }
				};
				return React.createElement(Modal, { open: true, onClose: close, closeLabel: t("close"), title: t("confirmTitle"), description: t("confirmDesc", { title: target.displayTitle, days: target.days }),
					footer: React.createElement(React.Fragment, null,
						React.createElement(Button, { variant: "outline", disabled: busy, onClick: close }, t("cancel")),
						React.createElement(Button, { variant: "primary", disabled: busy, onClick: confirm, style: DESTRUCTIVE_BUTTON }, t("confirm"))) },
					React.createElement("ul", { "aria-label": t("activity"), style: binStyle.activity },
						...target.activity.map((entry, index) => React.createElement("li", { key: entry.kind + "-" + index }, binActivityLine(entry, t)))),
					busy ? React.createElement("div", { role: "status", style: binStyle.status }, t("pending")) : null,
					error ? React.createElement("p", { role: "alert", style: binStyle.error }, error) : null);
			}
			function BinDate({ label, value }) {
				const date = new Date(value);
				return React.createElement("div", null,
					React.createElement("dt", null, label),
					React.createElement("dd", null, React.createElement("time", { dateTime: Number.isNaN(date.getTime()) ? undefined : date.toISOString() }, date.toLocaleString())));
			}
			function BinRow({ item, t, busy, restore }) {
				return React.createElement("li", { className: "bin-row" },
					React.createElement("div", { className: "bin-chat" },
						React.createElement("p", { className: "bin-title" }, item.title),
						React.createElement("dl", { className: "bin-dates" },
							React.createElement(BinDate, { label: t("deletedAt"), value: item.deletedAt }),
							React.createElement(BinDate, { label: t("expiresAt"), value: item.expiresAt })),
						item.error ? React.createElement("p", { className: "bin-cleanup", title: item.error }, t("cleanupError")) : null),
					React.createElement("div", { className: "bin-action" },
						item.recoverable ? React.createElement(Button, { variant: "outline", size: "sm", disabled: busy !== null, onClick: () => restore(item.sessionId) }, t(busy === item.sessionId ? "restoring" : "restore"))
							: React.createElement("span", { className: "bin-expired" }, t("expired"))));
			}
			function RecycleBinSection({ t }) {
				const [items, setItems] = React.useState(null);
				const [retention, setRetention] = React.useState(null), [saving, setSaving] = React.useState(false);
				const [error, setError] = React.useState("");
				const [notice, setNotice] = React.useState("");
				const [busy, setBusy] = React.useState(null);
				const [query, setQuery] = React.useState("");
				const alive = React.useRef(true);
				const serial = React.useRef(0);
				const load = async () => {
					const revision = ++serial.current;
					try { const data = await binRequest(); if (alive.current && revision === serial.current) { setItems(data.items); setRetention({ days: data.retentionDays, choices: data.retentionChoices }); setError(""); } }
					catch (reason) { if (alive.current && revision === serial.current) setError(reason.message); }
				};
				React.useEffect(() => {
					alive.current = true; load();
					const timer = setInterval(load, 60_000);
					return () => { alive.current = false; ++serial.current; clearInterval(timer); };
				}, []);
				const restore = async id => {
					setBusy(id); setError(""); setNotice("");
					try {
						await binRequest("restore", id); await ctx.sessions.refresh();
						if (alive.current) setNotice(t("recovered") + " " + t("archived"));
						await load();
					} catch (reason) { if (alive.current) setError(reason.message); }
					finally { if (alive.current) setBusy(null); }
				};
				const keepFor = async days => {
					++serial.current; // A list requested before the change carries the old value.
					setSaving(true); setError(""); setNotice("");
					try {
						await binRequest("retention", undefined, { days });
						++serial.current;
						if (alive.current) setRetention(value => ({ ...value, days }));
					} catch (reason) { if (alive.current) setError(reason.message); }
					finally { if (alive.current) setSaving(false); }
				};
				const term = query.trim().toLocaleLowerCase();
				const rows = (items ?? []).filter(item => (item.title + " " + item.sessionId).toLocaleLowerCase().includes(term));
				let listState;
				if (!error && rows.length === 0) {
					listState = items === null ? "loading" : items.length ? "noMatches" : "empty";
				}
				return React.createElement("div", { className: "dshe-bin" },
					React.createElement("style", null, BIN_SETTINGS_CSS),
					React.createElement("header", null,
						React.createElement("h2", null, t("nav")),
						React.createElement("p", { className: "bin-description" }, t("hint"))),
					retention?.choices ? React.createElement("div", { className: "bin-card" },
						React.createElement("div", { className: "bin-retention" },
							React.createElement("div", { className: "bin-chat" },
								React.createElement("p", { className: "bin-title" }, t("retention")),
								React.createElement("p", { className: "bin-row-description" }, t("retentionHint"))),
							React.createElement(MenuSelect, { label: t("retention"), value: retention.days, options: retention.choices, disabled: saving, onChange: keepFor, format: days => t("days", { days }) }))) : null,
					React.createElement("div", { className: "bin-card" },
						React.createElement("div", { className: "bin-toolbar" },
							React.createElement(Input, { className: "bin-search", type: "search", "aria-label": t("search"), placeholder: t("search"), value: query,
								onChange: event => setQuery(event.target.value), icon: React.createElement(IconSearchOutlineRegular, { "aria-hidden": true }) }),
							React.createElement(Button, { variant: "outline", onClick: load }, t("refresh"))),
						error ? React.createElement("p", { role: "alert", className: "bin-feedback" }, error) : null,
						notice ? React.createElement("p", { role: "status", className: "bin-feedback" }, notice) : null,
						listState ? React.createElement("p", { role: "status", className: "bin-state" }, t(listState)) : null,
						rows.length ? React.createElement("ul", { role: "list", className: "bin-list" },
							rows.map(item => React.createElement(BinRow, { key: item.sessionId, item, t, busy, restore }))) : null));
			}
			// Place Delete directly below Archive in the session menu.
			ctx.slots.inject("contextMenu.icon", () => ctx.slots.register({ name: "contextMenu.icon", key: "dsh-enhanced.delete" }, IconTrashOutlineRegular));
			ctx.inject?.(["contextMenus"], scope => scope.effect(() => scope.contextMenus.register({
				id: "dsh-enhanced.delete", target: "session", order: 650, observe: () => [ctx.locale],
				resolve: ({ sessionId, displayTitle }) => [{ id: "delete", label: ctx.locale.bind(BIN_NS)("delete"), icon: { key: "dsh-enhanced.delete" }, danger: true, afterContent: true,
					run: () => startDelete({ sessionId, displayTitle }) }]
			}), "dsh-enhanced recycle-bin delete menu"));
			ctx.slots.inject("shell.overlay", () => ctx.slots.register({ name: "shell.overlay", id: "dsh-enhanced.delete-confirm", order: 500, locale: BIN_NS }, DeleteOverlay));
			ctx.slots.inject("settings.section", () => ctx.slots.register({ name: "settings.section", id, order: 35, label: () => ctx.locale.bind(BIN_NS)("nav"), locale: BIN_NS }, RecycleBinSection));
			ctx.slots.inject("settings.section.icon", () => ctx.slots.register({ name: "settings.section.icon", id }, IconTrashOutlineMedium));
		}

		// Hide the login row before DSH measures its menu. Fall back to the text adapter for unknown icons.
		const LOGIN_ICON_PATH = "M1.5 14C1.5 10.75 4.75 9.5 8 9.5C11.25 9.5 14.5 10.75 14.5 14";
		const LOGIN_ROW_SELECTOR = '[role="menu"][class*="_signedOutMenu"] [class*="_itemWrap"]:has(>button[role="menuitem"] svg path[d="' + LOGIN_ICON_PATH + '"])';
		const LOGIN_ENTRY_CSS = '[data-dshe-hide-deepseek-login]{display:none!important}[data-dshe-hide-login-enabled] ' + LOGIN_ROW_SELECTOR + '{display:none!important}';
		// Keep keyboard and ARIA state in sync; only the brief opening watch
		// covers nested portal insertion. Streaming chat is never watched deeply.

		function createLoginEntryVisibility(doc, label) {
			const selector = '[role="menu"][class*="_signedOutMenu"]';
			const FLAG = "data-dshe-hide-login-enabled";
			const root = doc.documentElement ?? doc.body, originalFlag = root?.getAttribute(FLAG);
			const owner = Math.random().toString(36).slice(2);
			const records = new Map(), menus = new Map();
			let bodyObserver = null, openingObserver = null, openingTimer = null, enabled = false;
			const stopOpening = () => { openingObserver?.disconnect(); openingObserver = null; clearTimeout(openingTimer); openingTimer = null; };
			const restore = (button, record) => {
				record.row.removeAttribute("data-dshe-hide-deepseek-login");
				record.row.hidden = record.hidden; button.disabled = record.disabled;
				if (record.aria === null) button.removeAttribute("aria-hidden"); else button.setAttribute("aria-hidden", record.aria);
				records.delete(button);
			};
			const sync = () => {
				if (!enabled) return;
				let text;
				try { text = label(); } catch { text = null; }
				const open = new Set(doc.querySelectorAll?.(selector) ?? []);
				for (const [menu, observer] of menus) if (!open.has(menu)) { observer.disconnect(); menus.delete(menu); }
				for (const [button, record] of records) if (!open.has(record.menu) || button.textContent.trim() !== text) restore(button, record);
				for (const menu of open) {
					if (!menus.has(menu)) { const observer = new MutationObserver(sync); observer.observe(menu, { childList: true, subtree: true, characterData: true }); menus.set(menu, observer); }
					const buttons = [...menu.querySelectorAll('button[role="menuitem"]')];
					for (const button of buttons) {
						if (!text || button.textContent.trim() !== text || records.has(button)) continue;
						const row = button.parentElement?.querySelectorAll('button[role="menuitem"]').length === 1 ? button.parentElement : button;
						records.set(button, { row, menu, hidden: row.hidden, disabled: button.disabled, aria: button.getAttribute("aria-hidden") });
						row.setAttribute("data-dshe-hide-deepseek-login", ""); row.hidden = true; button.disabled = true; button.setAttribute("aria-hidden", "true");
					}
				}
				if (open.size) stopOpening();
			};
			const prepare = () => {
				if (!enabled || !doc.body || typeof MutationObserver !== "function") return;
				stopOpening(); openingObserver = new MutationObserver(sync);
				openingObserver.observe(doc.body, { childList: true, subtree: true });
				openingTimer = setTimeout(() => { sync(); stopOpening(); }, 500);
				sync();
			};
			const setHidden = value => {
				if (enabled === value) { if (value) sync(); return; }
				enabled = value;
				if (enabled && doc.body && typeof MutationObserver === "function") {
					root?.setAttribute(FLAG, owner);
					bodyObserver = new MutationObserver(sync); bodyObserver.observe(doc.body, { childList: true }); sync();
				} else {
					stopOpening(); bodyObserver?.disconnect(); bodyObserver = null;
					for (const observer of menus.values()) observer.disconnect(); menus.clear();
					for (const [button, record] of records) restore(button, record);
					if (root?.getAttribute(FLAG) === owner) { if (originalFlag === null) root.removeAttribute(FLAG); else root.setAttribute(FLAG, originalFlag); }
				}
			};
			return { setHidden, prepare, dispose: () => setHidden(false) };
		}
		let features = {};
		const featureListeners = new Set();
		function subscribeFeatures(listener) {
			featureListeners.add(listener);
			return () => featureListeners.delete(listener);
		}
		function setFeatures(next) {
			if (Object.keys(next).length === Object.keys(features).length && Object.keys(next).every(key => features[key] === next[key])) return;
			features = next;
			for (const listener of featureListeners) listener();
		}
		function useFeature(key) {
			return React.useSyncExternalStore(subscribeFeatures, () => features[key] !== false);
		}
		function watchFeature(key, install) {
			let active = false, cleanup;
			const sync = () => {
				const enabled = features[key] !== false;
				if (enabled === active) return;
				if (enabled) cleanup = install();
				else if (typeof cleanup === "function") cleanup();
				active = enabled;
			};
			sync();
			const unsubscribe = subscribeFeatures(sync);
			return () => {
				unsubscribe();
				if (active && typeof cleanup === "function") cleanup();
			};
		}
		function registerUiSettings(ctx) {
			const namespace = "dsh-enhanced-ui";
			ctx.effect(() => ctx.locale.register(namespace, {
				en: {
					featureTitle: "Enhanced features", featureDescription: "Choose interface improvements, media players, context helpers and agent tools for this profile.",
					featureInterface: "Chat and navigation", featureMedia: "Files and media", featureContext: "Context and checks", featureTools: "Agent tools",
					chatSwitcher: "Offer Chat on new Work conversations", chatSidebar: "Separate Chats and Workspaces in the sidebar",
					workspaceRecency: "Include conversation activity in workspace sorting", manualContinue: "Show Continue for interrupted replies",
					questionLayout: "Adapt question cards to narrow screens", phonePanel: "Keep the session count visible on phones", touchStop: "Keep the keyboard closed when tapping Stop",
					workTitle: "Agent work", workDescription: "Set up finish sounds, undo, project checks and reviews.",
					workSound: "When an agent finishes", workUndo: "Undo", workChecks: "After edits", workReview: "Review",
					completionSound: "Play a sound when an agent finishes", completionVolume: "Volume", completionVolume_quiet: "Quiet", completionVolume_normal: "Normal", completionVolume_loud: "Loud", playSound: "Play",
					completionTone: "Sound", completionTone_chime: "Chime", completionTone_bell: "Bell", completionTone_soft: "Soft",
					completionWhen: "When to play", completionWhen_always: "Always", completionWhen_background: "Only when DSH is in the background",
					completionAfter: "Only after work that took", completionAfter_0: "Any time", completionAfter_10: "10 seconds or more", completionAfter_30: "30 seconds or more", completionAfter_60: "1 minute or more", completionAfter_300: "5 minutes or more",
					completionErrors: "Also play when an agent stops with an error",
					undoDays: "Keep earlier versions for", undoDays_1: "1 day", undoDays_3: "3 days", undoDays_7: "7 days", undoDays_14: "14 days", undoDays_30: "30 days",
					undoStorage: "Storage limit", undoFileSize: "Largest file to keep", undoNotice: "Tell the agent when you undo or reapply changes",
					undoUsage: "Earlier versions use {size}.", undoUsageFailed: "Storage use could not be read.", undoClear: "Delete earlier versions", undoClearTitle: "Delete all earlier versions?", undoClearDesc: "Undo and Reapply stop working for every past turn in every chat. Your files are not changed. This cannot be undone.", undoClearConfirm: "Delete", cancel: "Cancel", close: "Close",
					checkTypes: "Type checkers and compilers", checkLint: "Linters", checkWhen: "Report errors", checkWhen_both: "After edits and before finishing", checkWhen_edits: "After edits only", checkWhen_finish: "Before finishing only",
					checkSeconds: "Time limit per check", checkSeconds_30: "30 seconds", checkSeconds_90: "90 seconds", checkSeconds_180: "3 minutes", checkSeconds_300: "5 minutes", checkShown: "Errors shown at once",
					reviewTarget: "Review by default", reviewTarget_auto: "Choose automatically", reviewTarget_changes: "Uncommitted changes", reviewTarget_branch: "This branch", reviewTarget_commit: "Last commit",
					reviewSeverity: "Findings to report", reviewSeverity_low: "All", reviewSeverity_medium: "Medium and high", reviewSeverity_high: "High only",
					reviewAfter: "After the review", reviewAfter_ask: "Ask which to fix", reviewAfter_fix: "Fix confirmed findings", reviewDiff: "Changes sent with the request", reviewDiff_small: "Less", reviewDiff_normal: "Normal", reviewDiff_large: "More",
					reviewShell: "Allow read-only commands", reviewInstructions: "Instructions for every review", reviewInstructionsHint: "For example: focus on security and missing tests", save: "Save", workReset: "Reset to Defaults",
					turnUndo: "Undo the file changes of a turn", projectChecks: "Report new type and lint errors after edits", editHints: "Show the closest text when an edit fails", reviewCommand: "Offer /review with a read-only reviewer",
					inlineImages: "Preview presented images", inlineAudio: "Play audio in the conversation", inlineVideo: "Play video in the conversation",
					mediaPanel: "Open audio and video in the side panel", imageGuidance: "Ask the agent to embed requested images in replies",
					restoreMessages: "Restore earlier user messages after compaction", imageRecovery: "Retry rejected image input with fewer images",
					editChecks: "Check syntax after file edits", editChecksOff: "Syntax checks disabled by profile", answeredNote: "Reminders for messages already answered",
					mode_profile: "Use profile", mode_off: "Off", mode_facts: "Facts only", mode_full: "Full reminder",
					read_pdf: "Read text from PDFs", inspect_images: "Compare images", verify_package: "Check ZIP contents", recall_result: "Recall tool results", restart_dsh: "Offer a DSH restart",
					featureHint: "Tools apply to future requests. Recall still needs /recall on. ZIP checks need delivery and archive review. Restarts require confirmation.",
					title: "Hide DeepSeek login", description: "Hide the DeepSeek sign-in entry in the sidebar’s More menu.", unavailable: "Could not load UI settings. Reopen Settings to try again.", failed: "Could not save this setting. Try again.",
					adaptiveRestore:"Use spare context for complete instructions after compaction",archiveReview:"Review ZIP directories during file inspection",archiveGuard:"Withhold presentation of ZIPs with sensitive or unsafe paths",completionReview:"One final reminder for unresolved checks",
					discovery:"Suggest checks from observed project files", deliveryChecks:"Inspect presented files for structural issues",
					recoveryHints:"Suggest safe next steps for uncertain results and errors",progressGuard:"Detect repeated tool sequences without progress",
					repeatFailures:"Detect recurring errors across different calls",excludePolling:"Skip polling, waiting and pagination",
					sensitivity:"Repetitions before a reminder",early:"2 · Early",balanced:"3 · Balanced",patient:"4 · Patient",
					protectActivity:"Protect active work during restart and shutdown",deferRestart:"Wait up to 20 seconds for idle before declining",
					idleSeconds:"Required quiet period (seconds)",reliabilityTitle:"Reliability", advancedChecks:"Advanced settings", checkDetails:"Evidence and output",
					result_uncertain:"Uncertain",result_timed_out:"Timed out",result_not_started:"Not started",result_cancelled:"Cancelled",result_blocked:"Blocked",
					result_unavailable:"Unavailable",result_reread_required:"Read again",result_invalid_input:"Invalid input",result_temporary_error:"Temporary error",
					taskTitle: "Tasks and verification", taskDescription: "Keep task status and check results available during long sessions.",
					verification:"Verification", refreshChecks:"Refresh", loadingChecks:"Checking evidence…", failedChecks:"Open this session and refresh to load its checks.", disabledChecks:"Enable verification in General settings to use this view.",
					checkCount:"criteria with passing scoped checks. Review subjective requirements separately.", addCriteria:"Add a requirement with /criteria set TEXT or /criteria add TEXT.",
					recentChecks:"Recent checks", linkHelp:"Select a check to inspect it. Use /criteria link C1 #42 with the appropriate numbers to link evidence.",
					result_check_passed:"Check passed", result_failed:"Failed", result_partial:"Partial", result_unlinked:"Unlinked", result_unknown:"Unknown", result_outdated:"Outdated",
					keepLinked:"Keep linked checks beyond the recent list", verificationView:"Show check details in the Verification tab",
					outputRecovery:"Include retained shell, terminal and job output with /recall on", adaptiveOutput:"Shorten recoverable shell output when context is limited",
					retryReads:"Retry temporary file metadata failures once", coverage:"Show evidence for individual criteria", checkNames: "Verification tool names (comma-separated)", checkSave: "Save names",
					taskHint: "Use /artifacts for revisions, /checks scope for dependencies, /checks add to label a project command and /recall on to allow future tool text recovery. Use /criteria add for each requirement. Link reported checks with /criteria link C1 #42. Use /criteria to review progress. Edit paths and recognized checks stay in the session. No commands run automatically.",
					readChanges:"Show changes on repeated whole-file reads", artifacts:"Track observed file revisions and check scopes", integrity:"Check pinned requirements and errors after compaction", differential:"Shorten repeated foreground check output",
					tasks: "Include goals, criteria and to-dos", evidence: "Track file edits and check exit codes", restore: "Restore task status after compaction", reminders: "Review progress at milestones",
					imagesTitle: "Image context", imagesDescription: "How screenshots and tool images are kept in long conversations.",
					imagesHint: "Repeated reads can reuse an identical visible image. Retire older tool images in batches when they exceed the visual budget. Original files and uploads stay intact.",
					cachePreview: "Show last prompt reuse before switching settings (32K+ input tokens)", batchReuse: "Reuse identical single images from the same tool in one step",
					cacheInfo: "Changing model or reasoning settings may require processing those cached tokens again. Actual reuse depends on the provider.",
					cacheRead: "cached input tokens",
					deduplicate: "Reuse exact image reads", adaptive: "Budget tool images in batches", cacheNotice: "Notify me when prompt cache reuse drops sharply",
					keep: "Recent captures to keep", share: "Extra visual context (%)", tile: "Pixels per comparison tile" },
				zh: {
					featureTitle: "增强功能", featureDescription: "为当前配置选择界面改进、媒体播放、上下文辅助和智能体工具。",
					featureInterface: "聊天和导航", featureMedia: "文件和媒体", featureContext: "上下文和检查", featureTools: "智能体工具",
					chatSwitcher: "在新工作会话中显示聊天选项", chatSidebar: "在侧边栏分开显示聊天和工作区",
					workspaceRecency: "工作区排序考虑会话活动", manualContinue: "为中断的回复显示继续按钮",
					questionLayout: "适配窄屏问题卡片", phonePanel: "在手机上保持会话计数可见", touchStop: "点按停止时不弹出键盘",
					inlineImages: "预览展示的图片", inlineAudio: "在会话中播放音频", inlineVideo: "在会话中播放视频",
					mediaPanel: "在侧栏中打开音视频", imageGuidance: "提示智能体在回复中嵌入用户请求的图片",
					restoreMessages: "压缩后恢复早期用户消息", imageRecovery: "图片输入被拒时减少图片并重试",
					workTitle: "智能体工作", workDescription: "设置完成提示音、撤销、项目检查和审查。",
					workSound: "智能体完成时", workUndo: "撤销", workChecks: "编辑之后", workReview: "审查",
					completionSound: "智能体完成时播放提示音", completionVolume: "音量", completionVolume_quiet: "轻", completionVolume_normal: "正常", completionVolume_loud: "响", playSound: "试听",
					completionTone: "提示音", completionTone_chime: "风铃", completionTone_bell: "铃声", completionTone_soft: "柔和",
					completionWhen: "播放时机", completionWhen_always: "始终", completionWhen_background: "仅当 DSH 在后台时",
					completionAfter: "仅当工作耗时达到", completionAfter_0: "不限", completionAfter_10: "10 秒以上", completionAfter_30: "30 秒以上", completionAfter_60: "1 分钟以上", completionAfter_300: "5 分钟以上",
					completionErrors: "智能体因错误停止时也播放",
					undoDays: "早期版本保留时间", undoDays_1: "1 天", undoDays_3: "3 天", undoDays_7: "7 天", undoDays_14: "14 天", undoDays_30: "30 天",
					undoStorage: "存储上限", undoFileSize: "可保留的最大文件", undoNotice: "撤销或重新应用更改时告知智能体",
					undoUsage: "早期版本占用 {size}。", undoUsageFailed: "无法读取存储用量。", undoClear: "删除早期版本", undoClearTitle: "删除所有早期版本？", undoClearDesc: "所有对话中过去各轮的撤销和重新应用都将失效。你的文件不会改变。此操作无法撤销。", undoClearConfirm: "删除", cancel: "取消", close: "关闭",
					checkTypes: "类型检查器和编译器", checkLint: "Lint 工具", checkWhen: "报告错误", checkWhen_both: "编辑后和完成前", checkWhen_edits: "仅编辑后", checkWhen_finish: "仅完成前",
					checkSeconds: "每次检查的时间限制", checkSeconds_30: "30 秒", checkSeconds_90: "90 秒", checkSeconds_180: "3 分钟", checkSeconds_300: "5 分钟", checkShown: "一次显示的错误数",
					reviewTarget: "默认审查范围", reviewTarget_auto: "自动选择", reviewTarget_changes: "未提交的更改", reviewTarget_branch: "当前分支", reviewTarget_commit: "最近一次提交",
					reviewSeverity: "报告的问题", reviewSeverity_low: "全部", reviewSeverity_medium: "中等和严重", reviewSeverity_high: "仅严重",
					reviewAfter: "审查之后", reviewAfter_ask: "询问要修复哪些", reviewAfter_fix: "修复已确认的问题", reviewDiff: "随请求发送的更改量", reviewDiff_small: "较少", reviewDiff_normal: "正常", reviewDiff_large: "较多",
					reviewShell: "允许只读命令", reviewInstructions: "每次审查的说明", reviewInstructionsHint: "例如：重点关注安全和缺失的测试", save: "保存", workReset: "恢复默认设置",
					turnUndo: "撤销一轮中的文件更改", projectChecks: "编辑后报告新的类型和 lint 错误", editHints: "编辑失败时显示最接近的文本", reviewCommand: "提供 /review 只读审查",
					editChecks: "编辑文件后检查语法", editChecksOff: "当前配置已禁用语法检查", answeredNote: "已回复消息提醒",
					mode_profile: "沿用配置", mode_off: "关闭", mode_facts: "仅事实", mode_full: "完整提醒",
					read_pdf: "读取 PDF 文本", inspect_images: "对比图片", verify_package: "检查 ZIP 内容", recall_result: "找回工具结果", restart_dsh: "提议重启 DSH",
					featureHint: "工具设置对后续请求生效。找回结果仍需 /recall on，ZIP 检查需启用交付和压缩包检查，重启需用户确认。",
					title: "隐藏 DeepSeek 登录", description: "隐藏侧边栏“更多”菜单中的 DeepSeek 登录入口。", unavailable: "无法加载界面设置。请重新打开设置重试。", failed: "无法保存此设置，请重试。",
					adaptiveRestore:"压缩后利用可用空间恢复完整指令",archiveReview:"检查交付文件中的 ZIP 目录",archiveGuard:"暂缓展示含敏感或不安全路径的 ZIP",completionReview:"在结束前提醒一次未解决的检查",
					discovery:"根据已读取的项目文件建议检查", deliveryChecks:"检查交付文件结构",
					recoveryHints:"在错误回顾中提供安全建议",progressGuard:"检测无进展的重复工具调用序列",
					repeatFailures:"检测不同调用中的重复错误",excludePolling:"跳过轮询、等待和分页操作",
					sensitivity:"提醒前的重复次数",early:"2 · 较早",balanced:"3 · 平衡",patient:"4 · 耐心",
					protectActivity:"重启和关闭时保护正在进行的工作",deferRestart:"最多等待 20 秒进入空闲状态",
					idleSeconds:"所需空闲时间（秒）",reliabilityTitle:"可靠性", advancedChecks:"高级设置", checkDetails:"证据与输出",
					result_uncertain:"结果不确定",result_timed_out:"已超时",result_not_started:"未启动",result_cancelled:"已取消",result_blocked:"已阻止",
					result_unavailable:"不可用",result_reread_required:"重新读取",result_invalid_input:"输入无效",result_temporary_error:"临时错误",
					taskTitle: "任务与验证", taskDescription: "在长对话中保留任务状态和检查结果。",
					verification:"验证", refreshChecks:"刷新", loadingChecks:"正在检查…", failedChecks:"请打开会话后刷新。", disabledChecks:"请在常规设置中启用验证。",
					checkCount:"项有已通过的范围检查。主观要求需单独审核。",addCriteria:"使用 /criteria set 或 /criteria add 添加验收条件。",recentChecks:"最近的检查",linkHelp:"点击查看检查详情，使用 /criteria link C1 #42 关联记录。",
					result_check_passed:"检查通过", result_failed:"失败", result_partial:"部分", result_unlinked:"未关联", result_unknown:"未知", result_outdated:"已过期",
					keepLinked:"保留已关联的检查记录",verificationView:"在验证选项卡显示检查详情",outputRecovery:"开启 /recall 后可检索保留的命令、终端和作业输出",adaptiveOutput:"上下文不足时缩短可恢复的命令输出",
					retryReads:"文件元数据读取临时失败时重试一次", coverage:"显示每条验收条件的验证记录", checkNames: "验证工具名称（逗号分隔）", checkSave: "保存名称",
					taskHint: "使用 /checks 标记项目命令，使用 /recall on 启用后续工具文本恢复。使用 /criteria add 添加验收条件，/criteria link C1 #42 关联验证记录，/criteria 查看进度。修改的路径和检查记录保留在会话中，不会自动运行命令。",
					readChanges:"再次读取整个文件时显示变化", artifacts:"跟踪文件版本和检查范围", integrity:"压缩后核对固定要求和错误", differential:"缩短重复的前台检查输出",
					tasks: "包含目标、验收条件和待办事项", evidence: "记录文件修改和检查退出码", restore: "压缩后恢复任务状态", reminders: "关键节点提醒检查进度",
					imagesTitle: "图像上下文", imagesDescription: "长对话中截图和工具图像的保留方式。",
					imagesHint: "重复读取可复用相同的可见图像。工具图像超出视觉预算时分批移除较早的图像。原始文件和上传内容保持不变。",
					cachePreview: "显示上次请求的缓存复用量（输入至少 32K 个词元）", batchReuse: "复用同一步骤中同一工具返回的完全相同的单张图像",
					cacheInfo: "更改模型或推理设置可能需要重新处理这些缓存词元。实际复用量取决于服务提供商。",
					cacheRead: "个输入词元来自缓存",
					deduplicate: "复用完全相同的图像读取", adaptive: "分批管理工具图像预算", cacheNotice: "提示缓存复用率大幅下降时通知我",
					keep: "保留的最近截图数", share: "额外视觉上下文（%）", tile: "每个比较图块的像素" }
			}), "dsh-enhanced UI settings locale");
			const cacheKey = "dsh-enhanced.hide-deepseek-login";
			let cached = false;
			try { cached = window.localStorage.getItem(cacheKey) === "1"; } catch { /* storage may be blocked */ }
			let state = { available: false, hideDeepseekLogin: cached }, alive = true, pending = null, mutationVersion = 0;
			const listeners = new Set();
			const visibility = typeof document !== "undefined" ? createLoginEntryVisibility(document, () => ctx.locale.bind("settings.account")("signIn")) : null;
			const accept = settings => {
				if (!alive || !settings || typeof settings.hideDeepseekLogin !== "boolean") return;
				state = settings.available ? settings : { ...settings, hideDeepseekLogin: state.hideDeepseekLogin }; visibility?.setHidden(state.hideDeepseekLogin);
				if (settings.available && settings.features) setFeatures(settings.features);
				if (settings.available) try { window.localStorage.setItem(cacheKey, settings.hideDeepseekLogin ? "1" : "0"); } catch { /* cosmetic cache only; host stays authoritative */ }
				for (const listener of listeners) listener(state);
			};
			const sendPreferences = async value => {
				const version = value === undefined ? mutationVersion : ++mutationVersion;
				const response = await fetch("/dsh-enhanced/ui-preferences", { method: value === undefined ? "GET" : "POST", cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(10000),
					headers: { "X-Dsh-Enhanced": "1", ...(value === undefined ? {} : { "Content-Type": "application/json" }) }, ...(value === undefined ? {} : { body: JSON.stringify(value) }) });
				const data = await response.json();
				if (!response.ok || !data.ok) throw new Error(data.error || "Could not update UI settings.");
				if (!data.settings || typeof data.settings.hideDeepseekLogin !== "boolean" || typeof data.settings.available !== "boolean") throw new Error("Could not load UI settings.");
				if (version === mutationVersion) accept(data.settings); return data.settings;
			};
			let writes;
			const request = value => {
				const task = writes ? writes.then(() => sendPreferences(value)) : sendPreferences(value);
				if (value !== undefined) writes = task.catch(() => {});
				return task;
			};
			const refresh = () => pending ?? (pending = request().finally(() => { pending = null; }));
			ctx.effect(() => {
				alive = true; visibility?.setHidden(state.hideDeepseekLogin); refresh().catch(() => {});
				const visible = () => { if (document.visibilityState !== "hidden") refresh().catch(() => {}); };
				const menuOpening = event => {
					const button = event.target?.closest?.('button[data-signed-out="true"][aria-haspopup="menu"]');
					if (event.type === "keydown" && !["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) return;
					if (button && button.getAttribute("aria-expanded") !== "true") { visibility?.prepare(); if (event.type !== "pointerdown") refresh().catch(() => {}); }
				};
				if (typeof document !== "undefined") { document.addEventListener("visibilitychange", visible); for (const type of ["pointerdown", "click", "keydown"]) document.addEventListener(type, menuOpening, true); }
				return () => { alive = false; visibility?.dispose(); setFeatures({}); if (typeof document !== "undefined") { document.removeEventListener("visibilitychange", visible); for (const type of ["pointerdown", "click", "keydown"]) document.removeEventListener(type, menuOpening, true); } listeners.clear(); };
			}, "dsh-enhanced sidebar login visibility");
			function CacheNotice({ turn, sessionId }) {
				const report = turn.data.get("dsh-enhanced-cache");
				const [hidden, dismiss] = React.useState(null);
				const [prefs, setPrefs] = React.useState(state.images);
				React.useEffect(() => {
					if (!report) return;
					const update = data => setPrefs(data.images);
					update(state);
					listeners.add(update);
					return () => listeners.delete(update);
				}, [!!report]);
				if (!report) return null;
				const { sample, drop } = report;
				if (!prefs?.cacheNotice || !drop || hidden === sessionId + "/" + drop.seq) {
					if (!prefs?.cachePreview || !sample?.read) return null;
					const t = ctx.locale.bind(namespace);
					return React.createElement("details", { style: { color: "var(--dsw-alias-label-secondary)", fontSize: 12 } },
						React.createElement("summary", { style: { cursor: "pointer" } },
							sample.read.toLocaleString() + " / " + sample.total.toLocaleString() + " " + t("cacheRead")),
						t("cacheInfo"));
				}
				return React.createElement("aside", { className: "dshe-media-failure", style: { color: "var(--dsw-alias-label-secondary)", marginBlockStart: 0 } },
					React.createElement(IconWarningOutlineRegular, { size: 14, "aria-hidden": true }),
					React.createElement("span", null, "Reported prompt reuse fell from " + drop.before + "% to " + drop.after + "% over " + drop.total.toLocaleString() +
						" input tokens. Changes to earlier context, model or reasoning settings can require reprocessing."),
					React.createElement(Button, { size: "sm", variant: "outline", onClick: () => dismiss(sessionId + "/" + drop.seq) }, "Dismiss"));
			}
			ctx.slots.inject("conversation.chat.turnTail", () => ctx.slots.register({
				name: "conversation.chat.turnTail", id: "dsh-enhanced.cache-notice", order: -7
			}, CacheNotice));
			// The native conversation view provides inspector navigation and owns
			// masking, disposal and session switching. Fetch only on view changes.
			function VerificationView({sessionId,useSession,inspectCall}) {
				const h=React.createElement, t=ctx.locale.bind(namespace);
				const running=useSession(s=>!!s.running);
				const [page,setPage]=React.useState(null), [reload,reloadNow]=React.useReducer(x=>x+1,0);
				const key=JSON.stringify([sessionId,running,reload]);
				React.useEffect(()=>{
					const controller=new AbortController();
					const timer=setTimeout(()=>controller.abort(),10000);
					let active=true;
					fetch("/dsh-enhanced/verification?session="+encodeURIComponent(sessionId),{
						cache:"no-store",credentials:"same-origin",headers:{"X-Dsh-Enhanced":"1"},signal:controller.signal
					}).then(r=>r.json()).then(data=>{if(active)setPage({key,data});})
						.catch(()=>{if(active)setPage({key,data:{ok:false}});}).finally(()=>clearTimeout(timer));
					return ()=>{active=false;clearTimeout(timer);controller.abort();};
				},[key]);
				const data=page?.key===key?page.data:null;
				const ref=r=>h(Button,{key:r.seq,size:"sm",style:{maxWidth:"100%",whiteSpace:"normal",height:"auto",overflowWrap:"anywhere"},variant:"outline",disabled:!inspectCall||!r.callId,
					onClick:()=>inspectCall?.(r.callId)},"#"+r.seq+" "+(r.name||t("verification")));
				const muted={opacity:.75,fontSize:13,lineHeight:1.55};
				const rows=data?.rows??[];
				const count=rows.filter(row=>row.status==="check passed").length;
				return h("section",{"aria-label":t("verification"),style:{boxSizing:"border-box",width:"100%",height:"100%",minHeight:0,overflowY:"auto",overscrollBehavior:"contain",padding:"16px clamp(12px, 4%, 40px)",overflowWrap:"anywhere"}},
					h("div",{style:{maxWidth:820,margin:"0 auto"}},
						h("div",{style:{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12}},
							h("h2",{style:{fontSize:18,fontWeight:600}},t("verification")),
							h(Button,{variant:"outline",size:"sm",disabled:!data,onClick:reloadNow},t("refreshChecks"))),
						!data || !data.ok || data.disabled ? h("p",{role:"status"},t(!data?"loadingChecks":data.disabled?"disabledChecks":"failedChecks")) :
						h(React.Fragment,null,
							h("p",{style:muted},rows.length?count+" / "+rows.length+" "+t("checkCount"):t("addCriteria")),
							...rows.map(row=>h("details",{key:row.id,style:{paddingBlock:12,borderBottom:"1px solid var(--dsw-alias-border-primary, #8884)"}},
								h("summary",{style:{cursor:"pointer",lineHeight:1.65}},h("strong",null,row.id+" · "),row.line,
									h("span",{style:{display:"inline-block",marginInlineStart:10,fontSize:12,borderRadius:6,padding:"1px 8px",background:({"check passed":"#20ac701f",failed:"#e2444426",outdated:"#e6952026"})[row.status]||"#8882"}},t("result_"+row.status.replace(" ","_")))),
								row.results.length?row.results.map(r=>h("div",{key:r.seq,style:{display:"flex",alignItems:"center",flexWrap:"wrap",gap:8,paddingTop:8}},
									ref(r),h("span",{style:muted},t("result_"+r.status.replace(" ","_"))+" · "+r.reason))):
								h("code",null,"/criteria link "+row.id+" #42"))),
							h("h3",{style:{fontSize:14,marginTop:24}},t("recentChecks")),
							h("p",{style:muted},t("linkHelp")),
							h("div",{style:{display:"flex",flexWrap:"wrap",gap:8,paddingBottom:24}},...data.recent.map(ref)))));
			}
			ctx.slots.inject("conversation.view",()=>ctx.slots.register({name:"conversation.view",id:"dsh-enhanced-verification",order:45,
				locale:namespace,label:()=>ctx.locale.bind(namespace)("verification")},VerificationView));
			function LoginVisibilityRow({ t }) {
				const [data, setData] = React.useState(state), [busy, setBusy] = React.useState(false), [message, setMessage] = React.useState(null);
				const mounted = React.useRef(true), locked = React.useRef(false);
				React.useEffect(() => {
					mounted.current = true; listeners.add(setData); setData(state);
					refresh().catch(() => { if (mounted.current) setMessage({ ok: false, text: t("unavailable") }); });
					return () => { mounted.current = false; listeners.delete(setData); };
				}, []);
				const change = async value => {
					if (locked.current) return; locked.current = true; setBusy(true); setMessage(null);
					try { await request(typeof value === "object" ? { hideDeepseekLogin: data.hideDeepseekLogin, images: value } : { hideDeepseekLogin: value }); }
					catch (error) { if (mounted.current) setMessage({ ok: false, text: error.message || t("failed") }); }
					finally { locked.current = false; if (mounted.current) setBusy(false); }
				};
				return React.createElement("div", { "data-dshe-login-visibility": "", "aria-busy": busy, style: { padding: "16px 0", borderBottom: ".5px solid var(--dsw-alias-border-l2)", color: "var(--dsw-alias-label-primary)" } },
					React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24 } },
						React.createElement("div", null, React.createElement("div", { style: { fontSize: 14, lineHeight: "22px" } }, t("title")), React.createElement("p", { style: { margin: "4px 0 0", fontSize: 12, lineHeight: "18px", color: "var(--dsw-alias-label-tertiary)" } }, t("description"))),
						React.createElement(Switch, { label: t("title"), checked: data.hideDeepseekLogin, disabled: !data.available, onChange: change })),
					message ? React.createElement("p", { role: "alert", style: { margin: "8px 0 0", fontSize: 12, lineHeight: "18px", color: "var(--dsw-alias-state-error-primary)" } }, message.text) : null);
			}
			ctx.effect(() => {
				if (typeof document === "undefined" || !document.head) return;
				const style = document.createElement("style"); style.setAttribute("data-dshe-login-style", "first-layout"); style.textContent = LOGIN_ENTRY_CSS; document.head.appendChild(style); return () => style.remove();
			}, "dsh-enhanced hidden account entry style");
			ctx.slots.inject("settings.general.item", () => ctx.slots.register({ name: "settings.general.item", id: "dsh-enhanced.hide-deepseek-login", order: 65, locale: namespace }, LoginVisibilityRow));
			const groups = {
				featureInterface: ["chatSwitcher", "chatSidebar", "workspaceRecency", "manualContinue", "questionLayout", "phonePanel", "touchStop"],
				featureMedia: ["inlineImages", "inlineAudio", "inlineVideo", "mediaPanel", "imageGuidance"],
				featureContext: ["restoreMessages", "imageRecovery", "editChecks", "answeredNote"],
				featureTools: ["read_pdf", "inspect_images", "verify_package", "recall_result", "restart_dsh"]
			};
			function FeaturesRow({ t }) {
				const [data, setData] = React.useState(state), [open, setOpen] = React.useState(false);
				const [busy, setBusy] = React.useState(false), [message, setMessage] = React.useState(null);
				const locked = React.useRef(false);
				React.useEffect(() => {
					listeners.add(setData);
					setData(state);
					return () => listeners.delete(setData);
				}, []);
				if (!data.features) return null;
				const change = async (key, value) => {
					if (locked.current) return;
					locked.current = true;
					setBusy(key);
					setMessage(null);
					try { await request({ features: { [key]: value } }); }
					catch (error) { setMessage(error.message || t("failed")); }
					finally { locked.current = false; setBusy(false); }
				};
				const row = key => {
					const profileOff = key === "editChecks" && data.editChecksAllowed === false;
					const disabled = (busy && busy !== key) || !data.available || profileOff || (key === "workspaceRecency" && !data.features.chatSidebar)
						|| (key === "verify_package" && (!data.quality?.deliveryChecks || !data.quality?.archiveReview));
					const props = { label: t(profileOff ? "editChecksOff" : key), disabled, onChange: value => change(key, value) };
					return React.createElement("div", { key, className: "dshe-settings-subrow", "aria-busy": busy === key },
						React.createElement("span", null, props.label),
						key === "answeredNote" ? React.createElement(MenuSelect, { ...props, value: data.features[key],
							options: ["profile", "off", "facts", "full"], format: value => t("mode_" + value) })
							: React.createElement(Switch, { ...props, checked: !profileOff && data.features[key] }));
				};
				return React.createElement("div", { "data-dshe-features": "", style: { padding: "16px 0", borderBottom: ".5px solid var(--dsw-alias-border-l2)" } },
					React.createElement(SettingsDisclosure, { title: t("featureTitle"), description: t("featureDescription"), open, onToggle: () => setOpen(!open) }),
					open ? React.createElement("div", { className: "dshe-settings-subrows" },
						...Object.entries(groups).map(([name, keys]) => React.createElement("div", { key: name, role: "group", "aria-label": t(name) },
							React.createElement("strong", null, t(name)),
							name === "featureTools" ? React.createElement("p", { className: "dshe-settings-subnote" }, t("featureHint")) : null,
							...keys.filter(key => Object.hasOwn(data.features, key)).map(row)))) : null,
					message ? React.createElement("p", { role: "alert" }, message) : null);
			}
			ctx.slots.inject("settings.general.item", () => ctx.slots.register({ name: "settings.general.item", id: "dsh-enhanced.features", order: 64, locale: namespace }, FeaturesRow));
			// Each feature: its switch first, then its options while it is on.
			const WORK = [
				["workSound", "completionSound", { completionTone: ["chime", "bell", "soft"], completionVolume: ["quiet", "normal", "loud"], completionWhen: ["always", "background"], completionAfter: [0, 10, 30, 60, 300], completionErrors: null }],
				["workUndo", "turnUndo", { undoDays: [1, 3, 7, 14, 30], undoStorage: [1, 2, 5, 10, 20], undoFileSize: [8, 32, 128], undoNotice: null }],
				["workChecks", "projectChecks", { checkTypes: null, checkLint: null, checkWhen: ["both", "edits", "finish"], checkSeconds: [30, 90, 180, 300], checkShown: [5, 10, 25, 50] }],
				["workReview", "reviewCommand", { reviewTarget: ["auto", "changes", "branch", "commit"], reviewSeverity: ["low", "medium", "high"], reviewAfter: ["ask", "fix"], reviewDiff: ["small", "normal", "large"], reviewShell: null }]
			];
			const WORK_UNITS = { undoStorage: " GB", undoFileSize: " MB", checkShown: "" };
			const sizeText = bytes => bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(1) + " GB" : bytes >= 1024 ** 2 ? Math.round(bytes / 1024 ** 2) + " MB" : Math.ceil(bytes / 1024) + " KB";
			function UndoStorage({ t, disabled }) {
				const [usage, setUsage] = React.useState(null), [asking, setAsking] = React.useState(false), [busy, setBusy] = React.useState(false), [error, setError] = React.useState(null);
				const alive = React.useRef(true);
				React.useEffect(() => {
					alive.current = true;
					undoUsage().then(value => { if (alive.current) setUsage(value); }, () => { if (alive.current) setError(t("undoUsageFailed")); });
					return () => { alive.current = false; };
				}, []);
				const clear = async () => {
					setBusy(true); setError(null);
					try { const value = await undoRequest(null, { action: "clear" }); for (const forget of undoCleared) forget(); if (alive.current) setUsage(value); }
					catch (reason) { if (alive.current) setError(reason.message || t("failed")); }
					finally { if (alive.current) { setBusy(false); setAsking(false); } }
				};
				return React.createElement(React.Fragment, null,
					React.createElement("div", { className: "dshe-settings-subrow" },
						React.createElement("span", { className: "dshe-settings-subnote" }, usage ? t("undoUsage", { size: sizeText(usage.bytes) }) : ""),
						React.createElement(Button, { variant: "outline", disabled: disabled || busy || !usage || !usage.bytes && !usage.turns, onClick: () => setAsking(true) }, t("undoClear"))),
					error ? React.createElement("p", { role: "alert", className: "dshe-work-alert" }, error) : null,
					asking ? React.createElement(Modal, { open: true, onClose: () => { if (!busy) setAsking(false); }, closeLabel: t("close"), title: t("undoClearTitle"), description: t("undoClearDesc"),
						footer: React.createElement(React.Fragment, null,
							React.createElement(Button, { variant: "outline", disabled: busy, onClick: () => setAsking(false) }, t("cancel")),
							React.createElement(Button, { variant: "primary", style: DESTRUCTIVE_BUTTON, disabled: busy, onClick: clear }, t("undoClearConfirm"))) }) : null);
			}
			function AgentWorkRow({ t }) {
				const [data, setData] = React.useState(state), [open, setOpen] = React.useState(false);
				const [busy, setBusy] = React.useState(false), [message, setMessage] = React.useState(null), [draft, setDraft] = React.useState(null);
				const locked = React.useRef(false);
				React.useEffect(() => { listeners.add(setData); setData(state); return () => listeners.delete(setData); }, []);
				const values = data.features;
				if (!values || !Object.hasOwn(values, "completionSound")) return null;
				const disabled = !!busy || !data.available;
				const change = async (patch, key = true) => {
					if (locked.current) return false;
					locked.current = true; setBusy(key); setMessage(null);
					try { await request({ features: patch }); return true; }
					catch (error) { setMessage(error.message || t("failed")); return false; }
					finally { locked.current = false; setBusy(false); }
				};
				const row = (key, options) => {
					const props = { label: t(key), disabled: !data.available || (busy && busy !== key), onChange: value => change({ [key]: value }, key) };
					return React.createElement("div", { key, className: "dshe-settings-subrow", "aria-busy": busy === key }, React.createElement("span", null, t(key)),
						options ? React.createElement(MenuSelect, { ...props, value: values[key], options, format: value => key in WORK_UNITS ? value + WORK_UNITS[key] : t(key + "_" + value) })
							: React.createElement(Switch, { ...props, checked: values[key] }));
				};
				const extra = {
					completionSound: () => React.createElement("div", { key: "play", className: "dshe-work-actions" },
						React.createElement(Button, { variant: "outline", onClick: () => { void chime.play("completed", values.completionVolume, values.completionTone); } }, t("playSound"))),
					turnUndo: () => React.createElement(UndoStorage, { key: "storage", t, disabled }),
					reviewCommand: () => React.createElement(React.Fragment, { key: "instructions" },
						React.createElement("label", { className: "dshe-work-text" }, t("reviewInstructions"),
							React.createElement("textarea", { rows: 3, maxLength: 1000, disabled, placeholder: t("reviewInstructionsHint"), value: draft ?? values.reviewInstructions, onChange: event => setDraft(event.target.value) })),
						React.createElement("div", { className: "dshe-work-actions" },
							React.createElement(Button, { variant: "outline", disabled: disabled || draft === null || draft === values.reviewInstructions,
								onClick: async () => { if (await change({ reviewInstructions: draft })) setDraft(null); } }, t("save"))))
				};
				const reset = async () => { if (await change(data.agentWorkDefaults)) setDraft(null); };
				const standard = data.agentWorkDefaults && Object.entries(data.agentWorkDefaults).every(([key, value]) => values[key] === value);
				return React.createElement("div", { "data-dshe-features": "", "data-dshe-work": "", style: { padding: "16px 0", borderBottom: ".5px solid var(--dsw-alias-border-l2)" } },
					React.createElement(SettingsDisclosure, { title: t("workTitle"), description: t("workDescription"), open, onToggle: () => setOpen(!open) }),
					open ? React.createElement("div", { className: "dshe-settings-subrows" },
						...WORK.map(([name, main, options]) => React.createElement("div", { key: name, role: "group", "aria-label": t(name) },
							React.createElement("strong", null, t(name)), row(main),
							values[main] ? React.createElement("div", { className: "dshe-work-options" }, ...Object.entries(options).map(([key, choices]) => row(key, choices)), extra[main]?.()) : null,
							name === "workChecks" ? row("editHints") : null)),
						React.createElement("div", { className: "dshe-work-actions" }, React.createElement(Button, { variant: "outline", disabled: disabled || standard, onClick: reset }, t("workReset")))) : null,
					message ? React.createElement("p", { role: "alert", className: "dshe-work-alert" }, message) : null);
			}
			ctx.slots.inject("settings.general.item", () => ctx.slots.register({ name: "settings.general.item", id: "dsh-enhanced.agent-work", order: 63, locale: namespace }, AgentWorkRow));
			function ImageContextRow({ t }) {
				const [data, setData] = React.useState(state), [busy, setBusy] = React.useState(false), [message, setMessage] = React.useState(null), [open, setOpen] = React.useState(false);
				const mounted = React.useRef(true), locked = React.useRef(false);
				React.useEffect(() => {
					mounted.current = true; listeners.add(setData); setData(state);
					return () => { mounted.current = false; listeners.delete(setData); };
				}, []);
				if (!data.images) return null;
				const change = async (images, key = true) => {
					if (locked.current) return; locked.current = true; setBusy(key); setMessage(null);
					try { await request({ hideDeepseekLogin: data.hideDeepseekLogin, images }); }
					catch (error) { if (mounted.current) setMessage(error.message || t("failed")); }
					finally { locked.current = false; if (mounted.current) setBusy(false); }
				};
				const range = (min, max, step) => Array.from({ length: (max - min) / step + 1 }, (_, i) => min + i * step);
				return React.createElement("div", { "data-dshe-image-context": "", style: { padding: "16px 0", borderBottom: ".5px solid var(--dsw-alias-border-l2)" } },
					React.createElement(SettingsDisclosure, { title: t("imagesTitle"), description: t("imagesDescription"), open, onToggle: () => setOpen(!open) }),
					open ? React.createElement("div", { className: "dshe-settings-subrows" },
						React.createElement("p", { className: "dshe-settings-subnote" }, t("imagesHint")),
						...[["deduplicate"], ["batchReuse"], ["adaptive"], ["cacheNotice"], ["cachePreview"], ["keep", 1, 12, 1], ["share", 1, 25, 1], ["tile", 128, 768, 32]].map(([key, min, max, step]) =>
							React.createElement("div", { key, className: "dshe-settings-subrow", "aria-busy": busy === key },
								React.createElement("span", null, t(key)),
								min ? React.createElement(MenuSelect, { label: t(key), value: data.images[key], options: range(min, max, step), disabled: !data.available || (busy && busy !== key),
									onChange: value => change({ ...data.images, [key]: value }, key) })
									: React.createElement(Switch, { label: t(key), checked: data.images[key], disabled: !data.available || (busy && busy !== key), onChange: value => change({ ...data.images, [key]: value }, key) })))) : null,
					message ? React.createElement("p", { role: "alert", style: { margin: "8px 0 0", fontSize: 12, lineHeight: "18px", color: "var(--dsw-alias-state-error-primary)" } }, message) : null);
			}
			ctx.slots.inject("settings.general.item", () => ctx.slots.register({ name: "settings.general.item", id: "dsh-enhanced.image-context", order: 66, locale: namespace }, ImageContextRow));
			function TaskQualityRow({ t }) {
				const [advanced, setAdvanced] = React.useState(false);
				const [names,setNames]=React.useState(null);
				const [data, setData] = React.useState(state), [busy, setBusy] = React.useState(false), [message, setMessage] = React.useState(null), [open, setOpen] = React.useState(false);
				const mounted = React.useRef(true), locked = React.useRef(false);
				React.useEffect(() => {
					mounted.current = true; listeners.add(setData); setData(state);
					return () => { mounted.current = false; listeners.delete(setData); };
				}, []);
				if (!data.quality) return null;
				const change = async (quality, key = true) => {
					if (locked.current) return; locked.current = true; setBusy(key); setMessage(null);
					try { await request({ hideDeepseekLogin: data.hideDeepseekLogin, quality }); return true; }
					catch (error) { if (mounted.current) setMessage(error.message || t("failed")); }
					finally { locked.current = false; if (mounted.current) setBusy(false); }
				};
				const disabled = !!busy || !data.available;
				const q = data.quality;
				const coverage = q.tasks && q.evidence && q.coverage;
				const artifacts = q.evidence && q.artifacts !== false;
				const blocked = {
					repeatFailures: q.progressGuard === false, excludePolling: q.progressGuard === false, sensitivity: q.progressGuard === false,
					idleSeconds: q.protectActivity === false, deferRestart: q.protectActivity === false,
					discovery: !artifacts, retryReads: !artifacts, artifacts: !q.evidence,
					adaptiveOutput: !q.outputRecovery, coverage: !q.tasks || !q.evidence, keepLinked: !coverage, verificationView: !coverage
				};
				const row = key => {
					const options = key === "sensitivity" ? ["early", "balanced", "patient"] : key === "idleSeconds" ? [2, 5, 10] : null;
					const props = { label: t(key), disabled: !data.available || (busy && busy !== key) || !!blocked[key], onChange: value => change({ ...q, [key]: value }, key) };
					return React.createElement("div", { key, className: "dshe-settings-subrow", "aria-busy": busy === key },
						React.createElement("span", null, t(key)),
						options ? React.createElement(MenuSelect, { ...props, value: q[key] ?? options[1], options, format: v => typeof v === "number" ? String(v) : t(v) })
							: React.createElement(Switch, { ...props, checked: q[key] ?? true }));
				};
				return React.createElement("div", { "data-dshe-quality": "", style: { padding: "16px 0", borderBottom: ".5px solid var(--dsw-alias-border-l2)" } },
					React.createElement(SettingsDisclosure, { title: t("taskTitle"), description: t("taskDescription"), open, onToggle: () => setOpen(!open) }),
					open ? React.createElement("div", { className: "dshe-settings-subrows" },
						...["tasks","evidence","coverage","verificationView","deliveryChecks","restore","reminders"].map(row),
						React.createElement("strong", null, t("reliabilityTitle")),
						...["recoveryHints","progressGuard","protectActivity"].map(row),
						React.createElement(SettingsDisclosure, { compact: true, title: t("advancedChecks"), open: advanced, onToggle: () => setAdvanced(!advanced) }),
						advanced ? React.createElement("div", { className: "dshe-settings-subrows" },
							...["adaptiveRestore","archiveReview","archiveGuard","completionReview","repeatFailures","excludePolling","sensitivity","deferRestart","idleSeconds"].map(row),
							React.createElement("strong", null, t("checkDetails")),
							...["keepLinked","artifacts","discovery","retryReads","integrity","readChanges","outputRecovery","adaptiveOutput","differential"].map(row),
							React.createElement("p", { className: "dshe-settings-subnote" }, t("taskHint")),
							React.createElement("label", {className:"dshe-settings-subrow dshe-check-names"}, t("checkNames"),
								React.createElement("input", {maxLength:640, disabled, value:names ?? data.quality.customChecks ?? "",
									onChange:e=>setNames(e.target.value), spellCheck:false,autoCapitalize:"none",autoComplete:"off"})),
							React.createElement(Button, {variant:"outline", disabled:disabled || names===null || names===(data.quality.customChecks??""),
								onClick:async()=>{if(await change({...data.quality,customChecks:names})) setNames(null);}}, t("checkSave"))
						) : null) : null,
					message ? React.createElement("p", { role: "alert", style: { margin: "8px 0 0", fontSize: 12, color: "var(--dsw-alias-state-error-primary)" } }, message) : null);
			}
			ctx.slots.inject("settings.general.item", () => ctx.slots.register({ name: "settings.general.item", id: "dsh-enhanced.task-quality", order: 67, locale: namespace }, TaskQualityRow));
		}

		async function continuationRequest(value) {
			const response = await fetch("/dsh-enhanced/continue", { method: value ? "POST" : "GET", credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(10000),
				headers: { "X-Dsh-Enhanced": "1", ...(value ? { "Content-Type": "application/json" } : {}) }, ...(value ? { body: JSON.stringify(value) } : {}) });
			const data = await response.json();
			if (!response.ok || !data.ok) throw Error(data.error || "Could not continue this response.");
			return data;
		}
		// Match turn starters by message ID because the collapsed header omits the source.
		// Other notices expose their source label. Native hidden rows preserve scroll anchors.
		const CONTINUE_NOTICE_ROW = "data-dshe-continue-notice";
		const continueNoticeIds = new Set();
		let showContinueNotices = false;
		const within = (root, selector) => root.matches?.(selector) ? [root] : [...(root.querySelectorAll?.(selector) ?? [])];
		function hideContinueNotice(row) {
			if (!row || row.hasAttribute(CONTINUE_NOTICE_ROW)) return;
			row.setAttribute(CONTINUE_NOTICE_ROW, ""); row.hidden = !showContinueNotices;
		}
		function markContinueNotices(root) {
			for (const label of within(root, "[data-context-source]")) if (label.textContent === "dsh-enhanced-continuation") hideContinueNotice(label.closest("[data-chat-flow-key]"));
			if (continueNoticeIds.size === 0) return;
			for (const node of within(root, '[data-chat-node-key]:is([data-chat-flow-kind="turn-trigger"], [data-chat-flow-kind="context"])')) {
				const key = node.getAttribute("data-chat-node-key");
				for (const id of continueNoticeIds) if (key.endsWith(id)) { hideContinueNotice(node.closest("[data-chat-flow-key]")); break; }
			}
		}
		function rememberContinueNotice(event) {
			const id = event.data?.id;
			if (event.type !== "user/message" || event.data?.source?.kind !== "dsh-enhanced-continuation" || typeof id !== "string" || id === "" || continueNoticeIds.has(id)) return;
			continueNoticeIds.add(id);
			// The row can mount before the id arrives; look again once it has.
			if (typeof document !== "undefined" && document.body) Promise.resolve().then(() => markContinueNotices(document.body));
		}
		function setContinueNoticesShown(value) {
			showContinueNotices = value === true;
			if (typeof document !== "undefined") for (const row of document.querySelectorAll?.("[" + CONTINUE_NOTICE_ROW + "]") ?? []) row.hidden = !showContinueNotices;
		}
		// A latest-turn accumulator uses the native history window. No polling or
		// per-message HTTP requests when opening a long remote conversation.
		const continuationRetryErrors = new Set(["SERVER", "TRANSPORT", "TIMEOUT", "RATE_LIMIT", "EMPTY_RESPONSE", "UNKNOWN", "PI_AI_ERROR"]);
		const continuationDefinition = {
			kind: "dsh-enhanced-continuation",
			// User messages have no turn field. One context follows turn boundaries
			// and publishes only the latest turn, including its failed input anchor.
			match: event => (rememberContinueNotice(event), event.type === "turn/start") ? { id: "latest", role: "start" }
				: ["assistant/message", "assistant/attempt", "tool/result", "turn/end"].includes(event.type)
					|| event.type === "user/message" && event.surfaceOp === "append" ? { id: "latest", role: "update" } : null,
			start: (_context, match) => ({ turn: match.event.data.turn }),
			update: (context, match) => {
				const { event } = match;
				if (event.type === "turn/start") return { turn: event.data.turn };
				if (event.type === "user/message") return event.data.source?.kind === "user" || event.data.source?.kind === "dsh-enhanced-continuation"
					? { ...context.state, inputId: event.data.id, inputCount: (context.state.inputCount ?? 0) + 1 } : context.state;
				if (event.data.turn !== context.state.turn) return context.state;
				if (event.type === "tool/result") return { ...context.state, activity: true };
				if (event.type === "assistant/message") return { ...context.state, activity: true, messageId: event.data.message.id, interrupted: event.data.interrupted,
					limited: event.data.stream?.some(record => record.type === "chunk" && record.chunk?.type === "finish" && record.chunk.reason?.kind === "max-tokens"),
					hasText: event.data.message.content.some(b => (b.type === "text" || b.type === "reasoning") && b.text?.trim()) };
				if (event.type === "assistant/attempt") {
					const stream = event.data.stream;
					const empty = Array.isArray(stream) && stream.length > 0 && stream.every(r => r.type === "chunk" && ["usage", "finish"].includes(r.chunk?.type))
						&& stream.some(r => r.chunk?.type === "finish" && r.chunk.reason?.kind === "error");
					return { ...context.state, attempts: true, activity: context.state.activity || !empty, messageId: undefined };
				}
				const reason = event.data.reason;
				if (reason.kind === "error") return { ...context.state, messageId: context.state.inputId, hasText: true,
					eligible: continuationRetryErrors.has(reason.error?.code) && context.state.inputCount === 1 && context.state.attempts && !context.state.activity };
				return { ...context.state, eligible: reason.kind === "max-tokens" && context.state.limited || reason.kind === "aborted" && reason.reason?.kind === "user" && context.state.interrupted };
			},
			buildLocationData: (context, scope, previous) => {
				if (scope !== "turn" || !context.state) return null;
				if (previous?.value === context.state) return previous;
				return { kind: "turn", turn: context.state.turn, key: "dsh-enhanced-continuation", value: context.state };
			}
		};
		const CONTINUE_PRIMARY_SELECTOR = 'button[class*="_primary"]:not([data-dshe-continue-play])';
		const CONTINUE_COMPOSER_CSS = `
[data-composer-card]:has([contenteditable="true"]) button[class*="_primary"]:has(~ button[data-dshe-continue-play]){display:none!important}
[data-composer-card]:not(:has([contenteditable="true"])) button[data-dshe-continue-play]{display:none!important}
`;
		function composerContinuation(chat) {
			const turn = chat.navigation.items().at(-1)?.turn;
			const value = chat.timeline.turns.get(turn)?.data.get("dsh-enhanced-continuation");
			// The initial/reconnecting history window has no turn or turn data.
			// undefined === undefined must not pass admission and crash the slot:
			// its error boundary would otherwise keep Play hidden after loading.
			return value && value.turn === turn && value.eligible && value.hasText && value.messageId ? value : null;
		}
		function continuationComposerEmpty(input) {
			return !!input && input.phase === "plain" && input.draft.trim() === "" && input.attachmentIds.length === 0 && input.queue.length === 0 && !input.claim && input.occurrences.length === 0;
		}
		// Reuse the native action container when recognized. Otherwise leave Send untouched.
		function continuationComposerSeat(marker) {
			const card = marker?.closest("[data-composer-card]");
			const editor = card?.querySelector('[contenteditable="true"]');
			if (!card?.isConnected || !editor || editor.textContent.replace(/\u200b/g, "").trim() !== "") return null;
			const buttons = [...card.querySelectorAll(CONTINUE_PRIMARY_SELECTOR)].filter(button => {
				const svg = button.querySelector("svg");
				return button.disabled && svg?.getAttribute("viewBox") === "0 0 16 16" && svg.querySelector("path")?.getAttribute("d")?.startsWith("M8.3125 0.980183") && !svg.querySelector("rect");
			});
			if (buttons.length !== 1) return null;
			const button = buttons[0];
			return { card, button, parent: button.parentElement, className: button.className };
		}
		// Prevent a tap on Stop from opening the keyboard. Mouse and pen keep native focus behavior.
		function composerStopButton(target) {
			const button = target?.closest?.(CONTINUE_PRIMARY_SELECTOR), svg = button?.querySelector("svg");
			return button?.closest("[data-composer-card]") && svg?.getAttribute("viewBox") === "0 0 16 16" && svg.querySelector("rect") && !svg.querySelector("path") ? button : null;
		}
		function createTouchStopGuard(doc) {
			let touch = false;
			return {
				pointerdown(event) { touch = event.pointerType === "touch"; },
				mousedown(event) {
					const button = touch && features.touchStop !== false ? composerStopButton(event.target) : null;
					if (!button || doc.activeElement === button.closest("[data-composer-card]").querySelector('[contenteditable="true"]')) return false;
					event.preventDefault(); event.stopPropagation(); return true;
				}
			};
		}
		function observeContinuationComposer(marker, update) {
			const card = marker?.closest("[data-composer-card]");
			if (!card) { update(null); return () => {}; }
			let previous;
			const refresh = () => {
				const next = continuationComposerSeat(marker);
				if (previous === undefined || next?.button !== previous?.button || next?.parent !== previous?.parent || next?.className !== previous?.className) { previous = next; update(next); }
			};
			const observer = new MutationObserver(refresh);
			observer.observe(card, { subtree: true, childList: true, attributes: true, characterData: true, attributeFilter: ["contenteditable", "class", "disabled"] });
			refresh();
			return () => observer.disconnect();
		}
		function registerContinuationUi(ctx) {
			const namespace = "dsh-enhanced-continuation";
			ctx.effect(() => ctx.locale.register(namespace, {
				en: { title: "Continue after output limit", description: "Automatically continue a reply cut short by its output limit. Each follow-up uses the normal model and compaction settings. Stop and queued prompts take priority.", limit: "Maximum follow-ups", limitDescription: "Allow 1–5 automatic follow-ups per chain. Repeated output and compaction failures stop the chain.", notices: "Show Continue notices", noticesDescription: "Show the note sent to the model when a reply is continued. Hidden notes are still sent; this only changes the conversation view.", resume: "Continue", continuing: "Continuing…", failed: "Could not load continuation settings. Reopen Settings to try again." },
				zh: { title: "达到输出上限后继续", description: "自动继续被输出上限截断的回复。每次继续均使用正常模型和压缩设置。停止和排队提示优先。", limit: "最多继续次数", limitDescription: "每轮允许自动继续 1–5 次。重复输出或压缩失败会停止继续。", notices: "显示继续提示", noticesDescription: "显示继续回复时发送给模型的提示。隐藏后提示仍会发送，只影响对话显示。", resume: "继续", continuing: "正在继续…", failed: "无法加载继续设置，请重新打开设置重试。" }
			}), "continuation UI locale");
			function Settings({ t }) {
				const [settings, setSettings] = React.useState(null), [error, setError] = React.useState(null), [busy, setBusy] = React.useState(false), [limitOpen, setLimitOpen] = React.useState(false);
				const mounted = React.useRef(true), locked = React.useRef(false);
				React.useEffect(() => { mounted.current = true; continuationRequest().then(data => { if (mounted.current) setSettings(data.settings); }).catch(() => { if (mounted.current) setError(t("failed")); }); return () => { mounted.current = false; }; }, []);
				const save = async patch => {
					if (locked.current || !settings) return; locked.current = true; setBusy(true); setError(null);
					try {
						const data = await continuationRequest({ action: "settings", settings: { autoContinue: settings.autoContinue, maxContinuations: settings.maxContinuations, showNotices: settings.showNotices === true, ...patch } });
						setContinueNoticesShown(data.settings.showNotices); if (mounted.current) setSettings(data.settings);
					}
					catch (e) { if (mounted.current) setError(e.message); }
					finally { locked.current = false; if (mounted.current) setBusy(false); }
				};
				const row = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24 }, description = { margin: "4px 0 0", fontSize: 12, lineHeight: "18px", color: "var(--dsw-alias-label-tertiary)" };
				return React.createElement("div", { "data-dshe-continuation-settings": "", style: { padding: "16px 0", borderBottom: ".5px solid var(--dsw-alias-border-l2)", fontSize: 14, lineHeight: "22px", color: "var(--dsw-alias-label-primary)" } },
					React.createElement("div", { style: row }, React.createElement("div", null, t("title"), React.createElement("p", { style: description }, t("description"))), React.createElement(Switch, { label: t("title"), checked: settings?.autoContinue ?? false, disabled: busy || !settings?.available, onChange: value => save({ autoContinue: value }) })),
					React.createElement("div", { style: { ...row, marginTop: 16 } }, React.createElement("div", null, t("limit"), React.createElement("p", { style: description }, t("limitDescription"))),
						React.createElement(Menu, { open: limitOpen, portal: true, align: "end", autoFocus: true, onClose: () => setLimitOpen(false), selectedId: String(settings?.maxContinuations ?? 2),
							items: [1, 2, 3, 4, 5].map(value => ({ id: String(value), label: String(value) })), onSelect: id => { setLimitOpen(false); return save({ maxContinuations: Number(id) }); },
							anchor: React.createElement(Button, { variant: "outline", disabled: busy || !settings?.available || !settings.autoContinue, "aria-label": t("limit"), "aria-haspopup": "menu", "aria-expanded": limitOpen, onClick: () => setLimitOpen(!limitOpen) }, String(settings?.maxContinuations ?? 2), React.createElement(IconChevronDownOutlineRegular, { size: 16, "aria-hidden": true })) })),
					React.createElement("div", { style: { ...row, marginTop: 16 } }, React.createElement("div", null, t("notices"), React.createElement("p", { style: description }, t("noticesDescription"))), React.createElement(Switch, { label: t("notices"), checked: settings?.showNotices === true, disabled: busy || !settings?.available, onChange: value => save({ showNotices: value }) })),
					error ? React.createElement("p", { role: "alert", style: { ...description, color: "var(--dsw-alias-state-error-primary)" } }, error) : null);
			}
			function ComposerContinue({ sessionId, useSession, useChat, useInput, t }) {
				const blocked = useSession(s => s.running || s.removed || s.pendingSubmissions.length > 0 || !!s.subagent);
				const empty = useInput(continuationComposerEmpty), matched = useChat(composerContinuation);
				const key = matched ? String(sessionId) + ":" + matched.messageId : null;
				const [busyKey, setBusyKey] = React.useState(null), [error, setError] = React.useState(null), [acceptedKey, setAcceptedKey] = React.useState(null), [seat, setSeat] = React.useState(null);
				const inFlight = React.useRef(new Set()), mounted = React.useRef(true), marker = React.useRef(null), current = React.useRef(null);
				const active = useFeature("manualContinue") && !!matched && !blocked && empty && acceptedKey !== key;
				current.current = { key, active };
				React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
				React.useLayoutEffect(() => {
					if (!active || typeof MutationObserver !== "function" || typeof CSS === "undefined" || !CSS.supports?.("selector(:has(*))")) { setSeat(null); return; }
					return observeContinuationComposer(marker.current, setSeat);
				}, [active, key]);
				const resume = async () => {
					if (!active || current.current.key !== key || !current.current.active || inFlight.current.has(key) || !continuationComposerSeat(marker.current)) return;
					inFlight.current.add(key); setBusyKey(key); setError(null);
					try { await continuationRequest({ action: "continue", sessionId: String(sessionId), messageId: String(matched.messageId) }); if (mounted.current && current.current.key === key) setAcceptedKey(key); }
					catch (e) { if (mounted.current && current.current.key === key) setError({ key, text: e.message }); }
					finally { inFlight.current.delete(key); if (mounted.current && current.current.key === key) setBusyKey(null); }
				};
				const busy = busyKey === key;
				return React.createElement(React.Fragment, null, React.createElement("span", { ref: marker, hidden: true, "data-dshe-continue-marker": "" }),
					active && seat?.parent.isConnected ? createPortal(React.createElement("button", { type: "button", className: seat.className, "data-dshe-continue-play": "", "aria-label": t(busy ? "continuing" : "resume"), "aria-busy": busy, title: t(busy ? "continuing" : "resume"), disabled: busy,
						onMouseDown: event => event.preventDefault(), onClick: resume }, React.createElement("svg", { viewBox: "0 0 16 16", width: 16, height: 16, "aria-hidden": true }, React.createElement("path", { d: "M4 2.5L13 8L4 13.5Z", fill: "currentColor", stroke: "currentColor", strokeWidth: 1.2, strokeLinejoin: "round" }))), seat.parent, "dshe-continue-" + key) : null,
					error?.key === key && seat ? React.createElement(Toast, { text: error.text, anchor: seat.card, onDone: () => setError(null) }) : null);
			}
			ctx.effect(() => {
				if (typeof document === "undefined" || !document.head) return;
				const style = document.createElement("style"); style.setAttribute("data-dshe-composer-continue-style", ""); style.textContent = CONTINUE_COMPOSER_CSS; document.head.appendChild(style); return () => style.remove();
			}, "continuation composer primary styling");
			ctx.effect(() => {
				if (typeof window === "undefined" || typeof window.addEventListener !== "function" || typeof document === "undefined") return;
				// Capture on window runs before React's root listener sees the mousedown.
				const guard = createTouchStopGuard(document), pointer = event => guard.pointerdown(event), mouse = event => { guard.mousedown(event); };
				window.addEventListener("pointerdown", pointer, true); window.addEventListener("mousedown", mouse, true);
				return () => { window.removeEventListener("pointerdown", pointer, true); window.removeEventListener("mousedown", mouse, true); };
			}, "touch Stop leaves the keyboard closed");
			ctx.effect(() => {
				if (typeof document === "undefined" || !document.body || typeof MutationObserver !== "function") return;
				let disposed = false;
				continuationRequest().then(data => { if (!disposed) setContinueNoticesShown(data.settings?.showNotices); }).catch(() => {});
				markContinueNotices(document.body);
				const observer = new MutationObserver(records => { for (const record of records) for (const node of record.addedNodes ?? []) if (node.nodeType === 1) markContinueNotices(node); });
				observer.observe(document.body, { childList: true, subtree: true });
				return () => {
					disposed = true; observer.disconnect();
					for (const row of document.querySelectorAll("[" + CONTINUE_NOTICE_ROW + "]")) { row.hidden = false; row.removeAttribute(CONTINUE_NOTICE_ROW); }
				};
			}, "continue notice visibility");
			ctx.slots.inject("settings.general.item", () => ctx.slots.register({ name: "settings.general.item", id: "dsh-enhanced.continuation", order: 75, locale: namespace }, Settings));
			ctx.inject?.(["uiConversation"], scope => {
				scope.slots.inject("conversation.input.overlay", () => {
					scope.uiConversation.events.register(continuationDefinition);
					scope.slots.register({ name: "conversation.input.overlay", id: "dsh-enhanced.continue", order: 90, locale: namespace }, ComposerContinue);
				});
			});
		}

		const LIMITS_NS = "dsh-enhanced-subagent-limits";
		const limitsEn = {
			title: "Agent limits", description: "Choose which models may use subagents, and how many agents can run at once in a chat, counting the main agent. The model is told only the number.",
			allow: "Allow subagents with {model}", max: "Maximum agents with {model}", standard: "DSH limit ({n})", alone: "1 (main agent only)", capped: "{n} (DSH allows {limit})",
			note: "DSH’s own limit is {n}: {sub} subagents, set under Plugins → Subagent, and the main agent. It always applies. With a maximum of 1, or when off, a model works alone and cannot start subagents. Changes take effect from the model’s next step; subagents already running finish.",
			unavailable: "Not available now", loading: "Loading models…", empty: "No models are available.", loadFailed: "Could not load the agent limits.", retry: "Try again"
		};
		const limitsZh = {
			title: "代理上限", description: "选择哪些模型可以使用子代理，以及每个对话可同时运行的代理数量（含主代理）。模型只会得知该数字。",
			allow: "允许 {model} 使用子代理", max: "{model} 的代理上限", standard: "DSH 上限（{n}）", alone: "1（仅主代理）", capped: "{n}（DSH 允许 {limit}）",
			note: "DSH 自身的上限为 {n}：主代理加上 {sub} 个子代理（可在“插件 → 子代理”中设置），且始终有效。上限为 1 或关闭时，模型只会独自工作，无法启动子代理。更改从模型的下一步起生效；已在运行的子代理会继续完成。",
			unavailable: "当前不可用", loading: "正在加载模型…", empty: "没有可用的模型。", loadFailed: "无法加载代理上限。", retry: "重试"
		};
		async function limitsRequest(value) {
			const response = await fetch("/dsh-enhanced/subagent-limits", {
				method: value ? "POST" : "GET", cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(20000),
				headers: { "X-Dsh-Enhanced": "1", ...(value ? { "Content-Type": "application/json" } : {}) }, ...(value ? { body: JSON.stringify(value) } : {})
			});
			const data = await response.json();
			if (!response.ok || !data.ok) throw new Error(data.error || "Could not update the agent limits.");
			return data;
		}
		function registerSubagentLimits(ctx) {
			ctx.effect(() => ctx.locale.register(LIMITS_NS, { en: limitsEn, zh: limitsZh }), "dsh-enhanced subagent limit locale");
			function SubagentLimitsCard({ t }) {
				const [open, setOpen] = React.useState(false), [data, setData] = React.useState(null), [busy, setBusy] = React.useState(false), [error, setError] = React.useState(null);
				const alive = React.useRef(true), locked = React.useRef(false);
				const send = async value => {
					if (locked.current) return;
					locked.current = true; setBusy(true); setError(null);
					try { const next = await limitsRequest(value); if (alive.current) setData(next); }
					catch (reason) { if (alive.current) setError(value ? reason.message : t("loadFailed")); }
					finally { locked.current = false; if (alive.current) setBusy(false); }
				};
				React.useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
				const toggle = () => { if (!open) void send(); setOpen(!open); };
				const row = (provider, model, name) => {
					const saved = data.saved.find(item => item.provider === provider && item.model === model), enabled = saved?.enabled ?? true, max = saved?.max ?? null;
					const limit = data.hostLimit, options = [0, ...Array.from({ length: Math.min(limit, 65) }, (_, i) => i + 1), ...(max > limit ? [max] : [])]; // 0: DSH's limit
					const change = patch => send({ provider, model, enabled, max, ...patch });
					return React.createElement("div", { key: provider + "/" + model, className: "dshe-settings-subrow" }, React.createElement("span", null, name),
						React.createElement("div", { className: "dshe-limit-controls" },
							enabled ? React.createElement(MenuSelect, { label: t("max", { model: name }), value: max ?? 0, options, disabled: busy, onChange: value => change({ max: value || null }),
								format: value => value === 0 ? t("standard", { n: limit }) : value === 1 ? t("alone") : value > limit ? t("capped", { n: value, limit }) : String(value) }) : null,
							React.createElement(Switch, { label: t("allow", { model: name }), checked: enabled, disabled: busy, onChange: value => change({ enabled: value }) })));
				};
				const group = (key, name, rows) => React.createElement("div", { key, role: "group", "aria-label": name }, React.createElement("strong", null, name), ...rows);
				const list = () => {
					const known = new Set(data.providers.flatMap(provider => provider.models.map(model => JSON.stringify([provider.id, model.id]))));
					const missing = data.saved.filter(item => !known.has(JSON.stringify([item.provider, item.model])));
					if (!known.size && !missing.length) return React.createElement("p", { className: "dshe-settings-subnote" }, t("empty"));
					return React.createElement(React.Fragment, null,
						...data.providers.map(provider => group(provider.id, provider.name, provider.models.map(model => row(provider.id, model.id, model.name)))),
						missing.length ? group("missing", t("unavailable"), missing.map(item => row(item.provider, item.model, item.model))) : null,
						React.createElement("p", { className: "dshe-settings-subnote" }, t("note", { n: data.hostLimit, sub: data.hostLimit - 1 })));
				};
				return React.createElement("div", { "data-dshe-features": "", "data-dshe-limits": "", style: { padding: "16px 0" } },
					React.createElement(SettingsDisclosure, { title: t("title"), description: t("description"), open, onToggle: toggle }),
					open ? React.createElement("div", { className: "dshe-settings-subrows" },
						data ? list() : error ? React.createElement("div", { className: "dshe-work-actions" }, React.createElement(Button, { variant: "outline", disabled: busy, onClick: () => send() }, t("retry")))
							: React.createElement("p", { role: "status", className: "dshe-settings-subnote" }, t("loading"))) : null,
					error ? React.createElement("p", { role: "alert", className: "dshe-work-alert" }, error) : null);
			}
			ctx.slots.inject("settings.models.footer", () => ctx.slots.register({ name: "settings.models.footer", id: "dsh-enhanced.subagent-limits", order: 50, locale: LIMITS_NS }, SubagentLimitsCard));
		}

		const COMPACTION_NS = "dsh-enhanced-compaction";
		const compactionEn = {
			enabled: "Smart compaction", enabledDesc: "Requires a preset with Enhanced compaction. Uses recent reply sizes to delay compaction. Turn off to use DSH’s standard scheduler and reserve the full output allowance.",
			title: "Compaction ceiling", description: "Maximum context usage before smart compaction. It can compact earlier to leave room for a reply. Applies to all smart-compaction presets on this server.",
			save: "Save", reset: "Use profile setting", loading: "Loading compaction settings…", unavailable: "Compaction settings are unavailable. Refresh after DSH has started.",
			range: "Choose a whole number from {min} (the profile threshold) to {max}.", rangeOnly: "Choose a whole number from {min} to {max}.",
			belowProfile: "The saved ceiling ({value}%) is below the profile threshold, so the profile setting applies.",
			noProfile: "No Enhanced compaction preset is currently loaded.",
			profile: "Using the profile ceiling:", custom: "Using a custom ceiling.", activity: "Compaction activity", since: "Since DSH last started.",
			evaluations: "Checks", deferrals: "Compactions delayed", nativeCompactions: "Compactions completed", nearCapacityStops: "Replies stopped near capacity", overflowSignals: "Context overflows", recoveries: "Successful recoveries", recoveryFailures: "Recoveries without a reduction",
			smallSpanPrunes: "Small spans resolved by pruning", smallSpanDeferrals: "Small spans delayed", checkpointRetries: "Checkpoint retries", checkpointRetryFailures: "Checkpoint retries that failed"
		};
		const compactionZh = {
			enabled: "智能压缩", enabledDesc: "需要已配置增强压缩的预设。根据最近的回复大小延后压缩。关闭后使用 DSH 标准调度器，为完整输出限额预留空间。",
			title: "压缩上限", description: "智能压缩前允许的最高上下文使用率。为回复预留空间时可能提前压缩。适用于此服务器的所有智能压缩预设。",
			save: "保存", reset: "使用配置文件设置", loading: "正在加载压缩设置…", unavailable: "压缩设置不可用。请在 DSH 启动后刷新。",
			range: "请输入 {min}（配置文件阈值）到 {max} 的整数。", rangeOnly: "请输入 {min} 到 {max} 的整数。",
			belowProfile: "已保存的上限（{value}%）低于配置文件阈值，因此使用配置文件设置。",
			noProfile: "当前未加载使用增强压缩的预设。",
			profile: "当前配置文件上限：", custom: "正在使用自定义上限。", activity: "压缩统计", since: "自 DSH 上次启动以来。",
			evaluations: "检查次数", deferrals: "延后压缩次数", nativeCompactions: "已完成压缩", nearCapacityStops: "接近容量时中断的回复", overflowSignals: "上下文溢出", recoveries: "成功恢复", recoveryFailures: "未能缩减的恢复",
			smallSpanPrunes: "通过裁剪解决的小片段", smallSpanDeferrals: "延后的小片段", checkpointRetries: "检查点重试", checkpointRetryFailures: "失败的检查点重试"
		};
		async function compactionRequest(value) {
			const response = await fetch("/dsh-enhanced/compaction", {
				method: value === undefined ? "GET" : "POST", cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(10000),
				headers: { "X-Dsh-Enhanced": "1", ...(value === undefined ? {} : { "Content-Type": "application/json" }) },
				...(value === undefined ? {} : { body: JSON.stringify(value) })
			});
			const data = await response.json();
			if (!response.ok || !data.ok) throw new Error(data.error || "Could not update compaction settings.");
			return data;
		}
		function registerCompactionSettings(ctx) {
			ctx.effect(() => ctx.locale.register(COMPACTION_NS, { en: compactionEn, zh: compactionZh }), "dsh-enhanced compaction locale");
			const css = `
.dshe-c-settings{padding:16px 0;border-bottom:.5px solid var(--dsw-alias-border-l2);min-width:0;color:var(--dsw-alias-label-primary);font-size:14px;line-height:22px}
.dshe-c-settings p{margin:4px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dshe-c-settings .dshe-c-row{display:flex;align-items:center;justify-content:space-between;gap:24px}
.dshe-c-settings .dshe-c-section{margin-top:20px;min-width:0}
.dshe-c-settings label,.dshe-c-settings .dshe-c-label{font-size:14px;line-height:22px;font-weight:400}
.dshe-c-settings .dshe-c-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:12px}
.dshe-c-settings input{width:72px;padding:7px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;box-sizing:border-box}
.dshe-c-settings .dshe-c-profile{margin-top:8px}
.dshe-c-settings .dshe-c-activity{margin-top:12px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dshe-c-activity dl{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 16px;margin:8px 0 0}.dshe-c-activity dd{margin:0;font-variant-numeric:tabular-nums}
@media(max-width:540px){.dshe-c-settings input{font-size:16px}.dshe-c-settings .dshe-c-row{gap:16px}}
`;
			function CompactionCeilingRow({ t }) {
				const [activityOpen, setActivityOpen] = React.useState(false);
				const [data, setData] = React.useState(null), [value, setValue] = React.useState("");
				const [busy, setBusy] = React.useState(false), [error, setError] = React.useState("");
				const alive = React.useRef(true), locked = React.useRef(false);
				const accept = (next, keepDraft = false) => {
					setData(next);
					if (!keepDraft) setValue(String(next.settings.ceilingPercent ?? next.settings.profileCeilings?.[0] ?? ""));
				};
				React.useEffect(() => {
					alive.current = true;
					compactionRequest().then(next => { if (alive.current) accept(next); }).catch(() => { if (alive.current) setError(t("unavailable")); });
					return () => { alive.current = false; };
				}, []);
				const submit = async next => {
					if (locked.current) return;
					locked.current = true; setBusy(true); setError("");
					try {
						const result = await compactionRequest(next);
						if (alive.current) { accept(result, next.ceilingPercent === undefined); }
					} catch (reason) { if (alive.current) setError(reason.message); }
					finally { locked.current = false; if (alive.current) setBusy(false); }
				};
				// Wait for the host’s answer, so the section never flashes where DSH schedules compaction itself.
				if (data ? data.settings.nativePressure : !error) return null;
				const min = data?.settings.min ?? 50, max = data?.settings.max ?? 95;
				const valid = /^\d{2,3}$/.test(value) && Number(value) >= min && Number(value) <= max;
				const disabled = busy || !data?.settings?.available;
				const saved = data?.settings.ceilingPercent ?? null;
				const ceilings = data?.settings.profileCeilings ?? [];
				const profileLabel = !ceilings.length ? t("noProfile")
					: saved === null ? t("profile") + " " + ceilings.map(value => value + "%").join(", ")
					: saved < min ? t("belowProfile").replace("{value}", saved) : t("custom");
				return React.createElement("div", { "data-dshe-compaction-settings": "", className: "dshe-c-settings" },
					React.createElement("style", null, css),
					React.createElement("div", { className: "dshe-c-row" },
						React.createElement("div", null,
							React.createElement("div", { className: "dshe-c-label" }, t("enabled")),
							React.createElement("p", { id: "dshe-compaction-enabled-description" }, t("enabledDesc"))),
						React.createElement(Switch, { label: t("enabled"), checked: data?.settings.enabled ?? true, disabled, onChange: enabled => submit({ enabled }) })),
					React.createElement("div", { className: "dshe-c-section" },
						React.createElement("div", null,
							React.createElement("label", { htmlFor: "dshe-compaction-ceiling" }, t("title")),
							React.createElement("p", { id: "dshe-compaction-description" }, t("description"))),
						React.createElement("div", { className: "dshe-c-actions" },
							React.createElement("input", { id: "dshe-compaction-ceiling", type: "number", inputMode: "numeric", min, max, step: 1, value, disabled,
								"aria-describedby": "dshe-compaction-description dshe-compaction-range", "aria-invalid": value !== "" && !valid,
								onChange: event => { setValue(event.target.value); } }),
							React.createElement("span", { "aria-hidden": true }, "%"),
							React.createElement(Button, { variant: "outline", disabled: disabled || !valid, onClick: () => submit({ ceilingPercent: Number(value) }) }, t("save")),
							React.createElement(Button, { variant: "outline", disabled: disabled || saved === null, onClick: () => submit({ ceilingPercent: null }) }, t("reset")))),
					React.createElement("p", { id: "dshe-compaction-range" }, t(ceilings.length ? "range" : "rangeOnly").replace("{min}", min + "%").replace("{max}", max + "%")),
					data ? React.createElement("p", { className: "dshe-c-profile" }, profileLabel) : null,
					// Keep feedback mounted to avoid layout shifts after saving.
					React.createElement("div", { "data-dshe-compaction-feedback": "" },
						React.createElement("p", { role: "status", "aria-live": "polite", "aria-atomic": true, style: { margin: 0 } },
							!data && !error ? t("loading") : data && !data.settings.available ? t("unavailable") : "")),
					error ? React.createElement("p", { role: "alert", style: binStyle.error }, error) : null,
					data?.metrics ? React.createElement("div", { className: "dshe-c-activity" },
						React.createElement(SettingsDisclosure, { title: t("activity"), compact: true, open: activityOpen, onToggle: () => setActivityOpen(!activityOpen) }),
						activityOpen ? React.createElement(React.Fragment, null,
							React.createElement("p", null, t("since")),
							React.createElement("dl", { style: { display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: "4px 16px", maxWidth: 420 } },
								...Object.entries(data.metrics).flatMap(([key, count]) => [React.createElement("dt", { key: key + "-label" }, t(key)), React.createElement("dd", { key, style: { margin: 0 } }, count)]))) : null) : null);
			}
			ctx.slots.inject("settings.general.item", () => ctx.slots.register({ name: "settings.general.item", id: "dsh-enhanced.compaction-ceiling", order: 70, locale: COMPACTION_NS }, CompactionCeilingRow));
		}

		const CONTROL_NS = "dsh-enhanced-controls";
		const controlEn = {
			nav: "DSH controls", hint: "Control the DSH server used by this browser and your remote devices.",
			restart: "Restart DSH", restartDesc: "Restart the server to load installed plugin updates. This page reconnects when DSH is ready.",
			shutdown: "Shut down DSH", shutdownDesc: "Stop the DSH server. Start DSH again on the host computer to reconnect.",
			restartTitle: "Restart DSH?", shutdownTitle: "Shut down DSH?", cancel: "Cancel", close: "Close",
			restartConfirm: "This disconnects all devices and may interrupt work in every chat. Check for work outside DSH before continuing. Saved chats remain available after the restart.",
			shutdownConfirm: "This disconnects all devices and may interrupt work in every chat. Check for work outside DSH before continuing. You must start DSH again on the host computer. The computer itself stays on.",
			checking: "Checking for active work before proceeding…", loading: "Connecting to DSH…", restarting: "Restarting DSH… This page will reconnect when the new server is ready.",
			stopping: "DSH is shutting down. Start DSH again on the host computer to reconnect.",
			unknown: "The connection closed before DSH confirmed shutdown. Check the host computer before starting DSH again.",
			timeout: "The replacement server has not answered yet. Check $DSH_HOME/logs/dsh-restart.log on the host, then refresh this page.",
			unavailable: "Could not reach DSH controls. Refresh this page after DSH has started.", retry: "Check connection",
			inFlight: "DSH is already restarting or shutting down. Reconnect after it finishes."
		};
		const controlZh = {
			checking: "正在检查活动任务…", nav: "DSH 控制", hint: "控制此浏览器和远程设备连接的 DSH 服务器。",
			restart: "重启 DSH", restartDesc: "重启服务器以加载已安装的插件更新。DSH 就绪后此页面会重新连接。",
			shutdown: "关闭 DSH", shutdownDesc: "停止 DSH 服务器。需要在主机上重新启动 DSH 才能连接。",
			restartTitle: "重启 DSH？", shutdownTitle: "关闭 DSH？", cancel: "取消", close: "关闭",
			restartConfirm: "这会断开所有设备，可能会中断所有对话的工作。请先检查 DSH 之外的任务。重启后仍可查看已保存的对话。",
			shutdownConfirm: "这会断开所有设备，可能会中断所有对话的工作。请先检查 DSH 之外的任务。必须在主机上重新启动 DSH；电脑本身不会关机。",
			loading: "正在连接 DSH…", restarting: "正在重启 DSH…新服务器就绪后此页面会重新连接。",
			stopping: "DSH 正在关闭。请在主机上重新启动 DSH 以连接。",
			unknown: "连接在 DSH 确认关闭前已断开。重新启动 DSH 前请检查主机。",
			timeout: "新服务器尚未响应。请在主机上查看 $DSH_HOME/logs/dsh-restart.log，然后刷新此页面。",
			unavailable: "无法连接 DSH 控制。DSH 启动后请刷新此页面。", retry: "检查连接",
			inFlight: "DSH 正在重启或关闭。请在完成后重新连接。"
		};
		async function processRequest(body) {
			const response = await fetch("/dsh-enhanced/process", {
				method: body ? "POST" : "GET", cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(body?35000:10000),
				headers: { "X-Dsh-Enhanced": "1", ...(body ? { "Content-Type": "application/json" } : {}) },
				...(body ? { body: JSON.stringify(body) } : {})
			});
			const data = await response.json();
			if (!response.ok || !data.ok) {
				const error = new Error(data.error || "DSH rejected the request.");
				error.rejected = true;
				throw error;
			}
			if (!Number.isInteger(data.pid) || !Number.isFinite(data.boot)) throw new Error("Invalid DSH process signature.");
			return data;
		}
		function registerProcessSettings(ctx) {
			ctx.effect(() => ctx.locale.register(CONTROL_NS, { en: controlEn, zh: controlZh }), "dsh-enhanced controls locale");
			function ProcessSection({ t }) {
				const [host, setHost] = React.useState(null);
				const [phase, setPhase] = React.useState("loading");
				const [error, setError] = React.useState("");
				const [confirm, setConfirm] = React.useState(null);
				const alive = React.useRef(true);
				const locked = React.useRef(false);
				const timer = React.useRef(null);
				const load = async () => {
					setError(""); setPhase("loading");
					try {
						const data = await processRequest();
						if (!alive.current) return;
						setHost(data); setPhase(data.inFlight ? "inFlight" : "ready");
					} catch { if (alive.current) { setPhase("failed"); setError(t("unavailable")); } }
				};
				React.useEffect(() => {
					alive.current = true; load();
					return () => { alive.current = false; clearTimeout(timer.current); };
				}, []);
				const waitForRestart = signature => {
					const deadline = Date.now() + 120000;
					const poll = async () => {
						if (!alive.current) return;
						if (Date.now() >= deadline) { setPhase("timeout"); return; }
						try {
							const data = await processRequest();
							if (!alive.current) return;
							if (data.pid !== signature.pid || data.boot !== signature.boot) { window.location.reload(); return; }
						} catch { /* The old server may have stopped before the new one binds. */ }
						if (alive.current) timer.current = setTimeout(poll, 700);
					};
					timer.current = setTimeout(poll, 900);
				};
				const submit = async () => {
					if (locked.current || !host || !confirm) return;
					locked.current = true;
					const action = confirm;
					setConfirm(null); setError(""); setPhase("checking");
					try {
						await processRequest({ action, pid: host.pid, boot: host.boot });
						if (alive.current) setPhase(action==="restart"?"restarting":"stopping");
						if (alive.current && action === "restart") waitForRestart(host);
					} catch (reason) {
						if (!alive.current) return;
						if (reason.rejected) { locked.current = false; setPhase("ready"); setError(reason.message); }
						else if (action === "restart") { setPhase("restarting"); waitForRestart(host); }
						else setPhase("unknown");
					}
				};
				const disabled = phase !== "ready";
				return React.createElement("div", { className: "dshe-bin dshe-controls" },
					React.createElement("style", null, BIN_SETTINGS_CSS),
					React.createElement("header", null,
						React.createElement("h2", null, t("nav")),
						React.createElement("p", { className: "bin-description" }, t("hint"))),
					React.createElement("div", { className: "bin-card" },
						React.createElement("ul", { role: "list", className: "bin-list" },
							...[["restart", IconRefreshOutlineMedium], ["shutdown", IconStopFillMedium]].map(([action, Icon]) => React.createElement("li", { key: action, className: "bin-row" },
								React.createElement("div", { className: "bin-chat" },
									React.createElement("p", { className: "bin-title" }, t(action)),
									React.createElement("p", { className: "bin-row-description" }, t(action + "Desc"))),
								React.createElement("div", { className: "bin-action" },
									React.createElement(Button, { variant: "outline", disabled, icon: React.createElement(Icon, { size: 16 }), onClick: () => setConfirm(action) }, t(action)))))),
						error ? React.createElement("p", { role: "alert", className: "bin-feedback" }, error) : null,
						phase !== "ready" && phase !== "failed" ? React.createElement("p", { role: "status", className: "bin-state" }, t(phase)) : null,
						phase === "failed" ? React.createElement("div", { className: "bin-state" }, React.createElement(Button, { variant: "outline", onClick: load }, t("retry"))) : null),
					confirm ? React.createElement(Modal, { open: true, title: t(confirm + "Title"), description: t(confirm + "Confirm"), closeLabel: t("close"), onClose: () => setConfirm(null),
						footer: React.createElement(React.Fragment, null,
							React.createElement(Button, { variant: "outline", onClick: () => setConfirm(null) }, t("cancel")),
							React.createElement(Button, { variant: "primary", style: confirm === "shutdown" ? DESTRUCTIVE_BUTTON : undefined,
								icon: React.createElement(confirm === "restart" ? IconRefreshOutlineMedium : IconStopFillMedium, { size: 16 }), onClick: submit }, t(confirm))) }) : null);
			}
			const id = "dsh-enhanced-controls";
			ctx.slots.inject("settings.section", () => ctx.slots.register({ name: "settings.section", id, order: 90, label: () => ctx.locale.bind(CONTROL_NS)("nav"), locale: CONTROL_NS }, ProcessSection));
			ctx.slots.inject("settings.section.icon", () => ctx.slots.register({ name: "settings.section.icon", id }, IconPowerOutlineMedium));
		}


		function embeddedImageUrls(blocks, resolve) {
			const urls = new Set();
			for (const block of blocks) {
				if (block.kind !== "text") continue;
				// Match the inline image form DSH teaches. Skip fenced and inline code.
				const text = block.text.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[ \t]*$|(?![\s\S]))/gm, "");
				const inline = /(`+)[^\n]*?\1|(?<!\\)!\[(?:\\.|[^\]\\\n])*\]\((?:<([^<>\n]+)>|([^<>()\s]+))(?:[ \t]+["'][^\n]*?["'])?[ \t]*\)/g;
				for (const match of text.matchAll(inline)) {
					const destination = match[2] ?? match[3];
					if (!destination) continue;
					try {
						const url = resolve(decodeURIComponent(destination.split("#")[0]));
						if (url) urls.add(url);
					} catch { /* A malformed destination cannot identify an image. */ }
				}
			}
			return urls;
		}

		const IMAGE_FILE = /\.(?:png|jpe?g|webp|gif|avif|svg)$/i;
		const IMAGE_MARKDOWN_LABELS = { code: { copyLabel: "Copy", copiedLabel: "Copied" }, footnotes: "Footnotes" };
		const presentedFiles = turn => new Map((turn.data.get("deliverables")?.presented ?? []).map(file => [file.path, file]));
		const presentedName = file => file.path.split(/[\\/]/).at(-1);
		const MEDIA_COPY = {
			en: { preview: "Preview in sidebar", previewAria: "Preview {name} in the sidebar", play: "Play {name}", pause: "Pause {name}",
				playOriginal: "Play original", playOriginalAria: "Play original {name}", loadingVideo: "Loading video", loadingAudio: "Loading audio",
				retry: "Retry", seek: "Playback position of {name}", player: "Media player", unavailable: "This file cannot be played here." },
			zh: { preview: "在侧边栏预览", previewAria: "在侧边栏预览 {name}", play: "播放 {name}", pause: "暂停 {name}",
				playOriginal: "播放原文件", playOriginalAria: "播放原文件 {name}", loadingVideo: "正在加载视频", loadingAudio: "正在加载音频",
				retry: "重试", seek: "{name} 的播放位置", player: "媒体播放器", unavailable: "无法在此播放此文件。" }
		};
		function mediaCopy(key, vars = {}) {
			const zh = /^zh/i.test(document.documentElement?.lang || navigator.language || "");
			return ((zh ? MEDIA_COPY.zh : MEDIA_COPY.en)[key] ?? MEDIA_COPY.en[key]).replace(/\{(\w+)\}/g, (_, name) => vars[name] ?? "");
		}
		function useFileMenu(useContextMenu, sessionId, path) {
			const menu = typeof useContextMenu === "function" ? useContextMenu() : null;
			return typeof menu?.getTriggerProps === "function" && sessionId ? menu.getTriggerProps({ kind: "file", value: { sessionId, path } }) : undefined;
		}
		function presentedMediaCard({ file, kind, openFile, menu }, ...content) {
			const name = presentedName(file);
			const description = file.description?.trim() || name.split(".").at(-1).toUpperCase();
			const identity = [
				React.createElement("span", { key: "icon", className: "dshe-media-file-icon", "aria-hidden": true },
					React.createElement(FileTypeIcon, { path: file.path, size: 20 })),
				React.createElement("span", { key: "copy", className: "dshe-media-file-copy" },
					React.createElement("span", { className: "dshe-media-file-name", title: name }, name),
					React.createElement("span", { className: "dshe-media-file-description", title: description }, description))];
			const head = typeof openFile === "function"
				? React.createElement(Tooltip, { label: mediaCopy("preview"), side: "bottom", delayMs: 500 },
					React.createElement("button", { type: "button", className: "dshe-media-file-identity", "data-dshe-media-open": "",
						"aria-label": mediaCopy("previewAria", { name }), ...menu, onClick: () => openFile(file.path) }, ...identity))
				: React.createElement("div", { className: "dshe-media-file-identity", ...menu }, ...identity);
			return React.createElement("figure", { className: `dshe-presented-media dshe-presented-${kind}` },
				React.createElement("figcaption", { className: "dshe-media-caption" }, head),
				...content);
		}
		function MediaFailure({ message, onRetry }) {
			return React.createElement("div", { className: "dshe-media-failure", role: "status" },
				React.createElement(IconWarningOutlineRegular, { size: 14, "aria-hidden": true }),
				React.createElement("span", null, message),
				onRetry ? React.createElement(Button, { size: "sm", variant: "outline", onClick: onRetry }, mediaCopy("retry")) : null);
		}
		function PresentedImage({ sessionId, file, openFile, useContextMenu }) {
			const [state, setState] = React.useState("loading");
			const key = mediaKey(sessionId, file.seq, file.index);
			const menu = useFileMenu(useContextMenu, sessionId, file.path);
			React.useEffect(() => state === "loaded" ? trackMediaPreview(key) : undefined, [state, key]);
			if (state === "failed") return null;
			const name = presentedName(file).replace(/[\\\[\]]/g, "\\$&").replace(/[\r\n]/g, " ");
			return presentedMediaCard({ file, kind: "image", openFile, menu },
				React.createElement("div", { className: "dshe-presented-image-content",
					onLoadCapture: event => { if (event.target.tagName === "IMG") setState("loaded"); },
					onErrorCapture: event => { if (event.target.tagName === "IMG") setState("failed"); } },
					React.createElement(MarkdownText, { text: `![${name}](<${encodeURIComponent(file.path)}>)`, labels: IMAGE_MARKDOWN_LABELS })));
		}
		function PresentedImages({ sessionId, turn, openFile, useContextMenu }) {
			const resolve = useMarkdownDelegate().fileImages?.resolve;
			if (!useFeature("inlineImages") || !resolve) return null;
			const seen = embeddedImageUrls(turn.data.get("turn-tail")?.closing?.blocks ?? [], resolve);
			const images = [];
			for (const file of presentedFiles(turn).values()) {
				if (!IMAGE_FILE.test(file.path)) continue;
				const url = resolve(file.path);
				if (!url || seen.has(url)) continue;
				seen.add(url);
				images.push(React.createElement(PresentedImage, { key: mediaKey(sessionId, file.seq, file.index), sessionId, file, openFile, useContextMenu }));
			}
			return images.length ? React.createElement(React.Fragment, null, ...images) : null;
		}

		const VIDEO_FILE = /\.(?:mp4|webm)$/i;
		const AUDIO_FILE = /\.(?:mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i;
		const AUDIO_DELIVERY_NODE = "dsh-enhanced-audio-delivery";
		// Native DSH reports disjoint token counters. Keep one observation per live
		// conversation window. Never add cache counters to prompts or instructions.
		function cacheObservation(previous, event) {
			if (event.type === "turn/start") return { sample: previous?.sample, turn: event.data.turn };
			if (event.type !== "assistant/message" || event.data.interrupted) return { turn: previous?.turn };
			const u = event.data.usage ?? (Array.isArray(event.data.stream)
				? event.data.stream.findLast(r => r.type === "chunk" && r.chunk?.type === "usage")?.chunk.usage : undefined);
			const prior = previous?.sample;
			const next = { turn: event.data.turn, drop: previous?.drop };
			if (!u || ![u.cacheReadTokens, u.inputTokens, u.cacheWriteTokens ?? 0].every(n => Number.isSafeInteger(n) && n >= 0)) return next;
			const total = u.inputTokens + u.cacheReadTokens + (u.cacheWriteTokens ?? 0);
			if (!Number.isSafeInteger(total) || total < 32768) return next;
			const percent = Math.round(100 * u.cacheReadTokens / total);
			next.sample = { percent, total, read: u.cacheReadTokens };
			next.hasUsage = true;
			if (prior && prior.percent >= 70 && prior.percent - percent >= 50 &&
				total >= prior.total * .75 && total <= prior.total * 1.25) {
				next.drop = { before: prior.percent, after: percent, total, seq: event.seq };
			}
			return next;
		}
		const cacheDefinition = {
			kind: "dsh-enhanced-cache",
			match: event => event.type === "turn/start" ? { id: "latest", role: "start" } :
				["assistant/message", "compaction/end"].includes(event.type) ? { id: "latest", role: "update" } : null,
			start: (_, { event }) => cacheObservation(null, event),
			update: ({ state }, { event }) => cacheObservation(state, event),
			buildLocationData: ({ state }, scope) => scope === "turn" && (state?.drop || state?.hasUsage && state.sample.read) ?
				{ kind: "turn", turn: state.turn, key: "dsh-enhanced-cache", value: { sample: state.sample, drop: state.drop } } : null
		};

		const LAST_QUESTION = "dsh-enhanced-last-delivery-question";

		const lastDeliveryQuestionDefinition = {
			kind: LAST_QUESTION,
			match: {
				"turn/start": event => ({ id: String(event.data.turn), role: "start" }),
				"tool/call": event => event.data.name === "ask_user_question" ? { id: String(event.data.turn), role: "update" } : null
			},
			start: () => -1,
			update: (_context, match) => match.event.seq,
			buildLocationData: ({ start, state }, scope) => scope === "turn" && start && state >= 0 ? {
				kind: "turn", turn: start.event.data.turn, key: LAST_QUESTION, value: state
			} : null
		};

		const audioDeliveryDefinition = {
			kind: AUDIO_DELIVERY_NODE, target: "chat",
			match: {
				"deliverables/presented": event => Array.isArray(event.data?.files) && event.data.files.some(file => typeof file?.path === "string" && AUDIO_FILE.test(file.path))
					? { id: String(event.seq), role: "start" } : null
			},
			start: (_context, { event }) => event.data.files.flatMap((file, index) =>
				typeof file?.path === "string" && AUDIO_FILE.test(file.path) ? [{ ...file, index, seq: event.seq }] : []),
			publication: () => "immediate",
			buildViewNode: ({ key, id, start, state }) => start && state?.length ? {
				key, id, kind: AUDIO_DELIVERY_NODE, target: "chat", anchorSeq: start.event.seq,
				location: start.location, visibility: "visible", groupTree: "turn", data: { files: state, turn: start.event.data.turn }
			} : null
		};

		function audioBelongsInFlow(turn, seq) {
			return turn?.status === "open" || seq < (turn?.data.get(LAST_QUESTION) ?? -1);
		}

		function InlinePresentedAudio({ node, sessionId, useChat, openFile, useContextMenu }) {
			const { files, turn } = node.data;
			const visible = useChat(snapshot => audioBelongsInFlow(snapshot.timeline.turns.get(turn), files[0].seq));
			if (!useFeature("inlineAudio") || !visible) return null;
			return React.createElement("div", { className: "dshe-inline-audio" }, ...files.map(file =>
				React.createElement(PresentedAudio, { key: mediaKey(sessionId, file.seq, file.index), sessionId, file, openFile, useContextMenu })));
		}

		const visibleMediaPreviews = new Map();
		const mediaPreviewListeners = new Set();
		const mediaKey = (sessionId, seq, index) => JSON.stringify([sessionId, String(seq), String(index)]);
		const subscribeMediaPreviews = listener => {
			mediaPreviewListeners.add(listener);
			return () => mediaPreviewListeners.delete(listener);
		};

		function trackMediaPreview(key) {
			const refs = visibleMediaPreviews.get(key) ?? 0;
			visibleMediaPreviews.set(key, refs + 1);
			if (!refs) for (const notify of mediaPreviewListeners) notify();
			return () => {
				const remaining = visibleMediaPreviews.get(key) - 1;
				if (remaining) visibleMediaPreviews.set(key, remaining);
				else {
					visibleMediaPreviews.delete(key);
					for (const notify of mediaPreviewListeners) notify();
				}
			};
		}

		function PresentedMediaCardMarker({ actionUrl }) {
			const url = new URL(actionUrl, "http://dsh/");
			const { searchParams: params } = url;
			const key = mediaKey(params.get("sessionId"), params.get("seq"), params.get("index"));
			const replaced = React.useSyncExternalStore(subscribeMediaPreviews, () => visibleMediaPreviews.has(key));
			return replaced ? React.createElement("span", { hidden: true, "data-dshe-media-replaced": "" }) : null;
		}
		function PresentedMediaGroupMarker({ sessionId, turn }) {
			const files = [...presentedFiles(turn).values()];
			const covered = React.useSyncExternalStore(subscribeMediaPreviews, () => files.length > 0 &&
				files.every(file => visibleMediaPreviews.has(mediaKey(sessionId, file.seq, file.index))));
			return covered ? React.createElement("span", { hidden: true, "data-dshe-all-media-replaced": "" }) : null;
		}

		const MEDIA_PREVIEW_CSS = `
			[data-presented-file]:has([data-dshe-media-replaced]),
			[data-presented-files-row][data-single]:has(> [data-presented-file] [data-dshe-media-replaced]) { display: none; }
			[data-turn-tail] > [data-slot="conversation.chat.turnTail"]:has(> [data-slot-item] > [data-dshe-all-media-replaced])
				> [data-slot-item] div:has(> [data-presented-files-row]) { display: none; }
			.dshe-presented-media { box-sizing: border-box; margin: 0; width: fit-content;
				min-width: min(100%, 320px); max-width: min(100%, 702px); padding: 8px 10px;
				border: .5px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-lg);
				background: var(--dsw-alias-card-fill); color: var(--dsw-alias-label-primary); }
			.dshe-presented-media + .dshe-presented-media { margin-block-start: 10px; }
			/* Turn-tail slots participate directly in DSH's 16px flex gap. Match the file grid's 10px gap between deliveries. */
			[data-turn-tail] > [data-slot="conversation.chat.turnTail"] > [data-slot-item] > .dshe-presented-media + .dshe-presented-media,
			[data-turn-tail] > [data-slot="conversation.chat.turnTail"] > [data-slot-item]:has(> .dshe-presented-media) ~ [data-slot-item]
				> :is(.dshe-presented-media:first-child, div:not([data-after-changes]):has(> [data-presented-files-row]:first-child)) {
				margin-block-start: -6px;
			}
			.dshe-media-caption { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; margin-block-end: 8px; }
			/* The file's identity; as a button it opens the side panel, like DSH's own file cards. */
			.dshe-media-file-identity { box-sizing: border-box; display: flex; align-items: center; flex: 1 1 145px; min-width: 0; gap: 10px;
				margin: -4px; padding: 4px; border: 0; border-radius: var(--dsw-radius-md, 8px); background: transparent;
				color: inherit; font: inherit; text-align: start; }
			button.dshe-media-file-identity { cursor: pointer; }
			@media (hover: hover) { button.dshe-media-file-identity:hover { background: var(--dsw-alias-interactive-bg-hover); } }
			button.dshe-media-file-identity:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: -2px; }
			.dshe-media-file-icon { box-sizing: border-box; display: grid; flex: none; place-items: center; width: 40px; height: 40px;
				border: .5px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-card-tile-fill); }
			.dshe-media-file-copy { display: flex; flex-direction: column; min-width: 0; gap: 2px; }
			.dshe-media-file-copy > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
			.dshe-media-file-name { font-size: 13px; font-weight: 500; line-height: 20px; }
			.dshe-media-file-description { font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
			.dshe-presented-image-content { width: fit-content; max-width: 100%; margin-inline: auto; }
			.dshe-presented-image-content img { display: block; max-width: 100%; }
			.dshe-inline-audio:empty { display: none; }
			.dshe-presented-audio { width: min(100%, 442px); }
			/* The <audio> element keeps its sources for playback and Remote Access; DSH-styled controls replace its own. */
			.dshe-presented-audio audio, .dshe-media-preview audio { display: none; }
			.dshe-audio-player { box-sizing: border-box; display: flex; align-items: center; gap: 8px; min-width: 0; height: 36px;
				padding-inline: 4px 12px; border: .5px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md, 8px);
				background: var(--dsw-alias-card-tile-fill); }
			.dshe-audio-toggle { display: grid; flex: none; place-items: center; width: 28px; height: 28px; padding: 0; border: 0;
				border-radius: var(--dsw-radius-sm, 6px); background: transparent; color: var(--dsw-alias-label-primary); cursor: pointer; }
			@media (hover: hover) { .dshe-audio-toggle:hover { background: var(--dsw-alias-interactive-bg-hover); } }
			.dshe-audio-toggle:focus-visible, .dshe-audio-seek:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 1px; }
			.dshe-audio-time { flex: none; color: var(--dsw-alias-label-secondary); font-family: var(--dsw-font, sans-serif); font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; }
			.dshe-audio-seek { flex: 1 1 auto; min-width: 48px; height: 16px; margin: 0; accent-color: var(--dsw-alias-state-business-primary); cursor: pointer; }
			.dshe-audio-seek:disabled { cursor: default; opacity: .4; }
			/* One failure line for every player: DSH's error tone and a Retry beside the message. */
			.dshe-media-failure { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-block-start: 8px;
				color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 18px; }
			.dshe-media-failure > svg { flex: none; }
			.dshe-media-failure > span { flex: 1 1 12rem; min-width: 0; overflow-wrap: anywhere; }
			/* Side-panel player. */
			.dshe-media-preview { box-sizing: border-box; display: grid; place-items: center; min-height: 100%; padding: 16px;
				font-family: var(--dsw-font, sans-serif); font-size: var(--dsh-content-font-size, 14px); }
			.dshe-media-preview video { display: block; max-width: 100%; max-height: calc(100vh - 160px); border-radius: var(--dsw-radius-md, 8px); background: #000; }
			.dshe-media-preview-audio .dshe-audio-player { width: min(100%, 442px); }
			/* Keep the poster's layout box as the playback frame, independent of the caption width. */
			.dshe-video-frame { position: relative; width: fit-content; max-width: 100%; margin-inline: auto; overflow: hidden; border-radius: 8px; background: #161616; }
			.dshe-video-frame :is(img, video) { display: block; max-width: 100%; max-height: min(54vh, 440px); }
			.dshe-video-frame img { width: auto; height: auto; }
			/* A known display size reserves the frame before the poster loads: the conversation does not jump. */
			.dshe-video-frame[data-shaped] { width: min(100%, calc(min(54vh, 440px) * var(--dshe-video-ratio))); aspect-ratio: var(--dshe-video-ratio); }
			.dshe-video-frame[data-shaped] :is(img, video) { width: 100%; height: 100%; max-height: none; object-fit: contain; }
			.dshe-video-frame[data-started] img { visibility: hidden; }
			.dshe-video-frame:has(img) video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
			.dshe-video-frame:has(img):not([data-started]) video { opacity: 0; pointer-events: none; }
			/* Over the picture: Play, then DSH's loading dot in the same disc while the video starts. */
			.dshe-video-play, .dshe-video-loading { position: absolute; inset: 0; display: grid; place-items: center; border: 0; padding: 0; color: white; background: transparent; }
			.dshe-video-play { cursor: pointer; }
			/* DSH's dot draws in the tertiary label color; over the picture it needs the disc's white. */
			.dshe-video-loading { pointer-events: none; --dsw-alias-label-tertiary: rgb(255 255 255 / 90%); }
			.dshe-media-disc { box-sizing: border-box; display: grid; place-items: center; width: 52px; height: 52px; border-radius: 50%;
				background: rgb(0 0 0 / 60%); color: white; transition: background-color .12s ease-out; }
			.dshe-video-play:has(small) { align-content: center; gap: 6px; }
			.dshe-video-play small { padding: 2px 8px; border-radius: var(--dsw-radius-sm, 6px); background: rgb(0 0 0 / 60%); font-size: 12px; line-height: 18px; }
			@media (hover: hover) { .dshe-video-play:hover .dshe-media-disc { background: rgb(0 0 0 / 78%); } }
			.dshe-video-play:focus-visible .dshe-media-disc { outline: 2px solid white; outline-offset: 2px; }
			@media (prefers-reduced-motion: reduce) { .dshe-media-disc { transition: none; } }
		`;
		function installMediaPreviewStyles() {
			if (typeof document === "undefined" || !document.head) return;
			const style = document.createElement("style");
			style.setAttribute("data-plugin-css", "dsh-enhanced/presented-media.css");
			style.textContent = MEDIA_PREVIEW_CSS;
			document.head.appendChild(style);
			return () => style.remove();
		}

		function presentedMediaUrl(sessionId, file) {
			return "api/dsh-enhanced.presented-media?" + new URLSearchParams({ sessionId, seq: file.seq, index: file.index });
		}

		// Display sizes of videos seen before, so a reopened conversation reserves each frame on its first paint.
		const VIDEO_SIZE_KEY = "dsh-enhanced.video-sizes";
		const videoSizes = (() => {
			let map = null;
			const load = () => {
				if (map) return map;
				try { map = new Map(JSON.parse(globalThis.localStorage?.getItem(VIDEO_SIZE_KEY) ?? "[]")); } catch { map = new Map(); }
				return map;
			};
			return {
				get: key => load().get(key),
				set(key, size) {
					const sizes = load();
					sizes.delete(key);
					sizes.set(key, size);
					while (sizes.size > 300) sizes.delete(sizes.keys().next().value);
					try { globalThis.localStorage?.setItem(VIDEO_SIZE_KEY, JSON.stringify([...sizes])); } catch { /* storage full or blocked */ }
				}
			};
		})();
		/** undefined while the HEAD check runs, false when the file is unavailable, else what the server reported. */
		function usePresentedMediaState(src, kind, check = true) {
			const [state, setState] = React.useState(undefined);
			React.useEffect(() => {
				if (!check) return;
				const controller = new AbortController();
				setState(undefined);
				fetch(src, { method: "HEAD", signal: controller.signal }).then(response => {
					if (controller.signal.aborted) return;
					const valid = response.ok && response.headers.get("content-type")?.startsWith(kind + "/");
					const width = Number(response.headers.get("x-media-width")), height = Number(response.headers.get("x-media-height"));
					setState(valid ? { bytes: Number(response.headers.get("content-length")) || undefined,
						...(width > 0 && height > 0 ? { width, height } : {}) } : false);
				}).catch(() => {});
				return () => controller.abort();
			}, [src, kind, check]);
			return check ? state : {};
		}
		function usePresentedMediaAvailability(src, kind, check = true) {
			return usePresentedMediaState(src, kind, check) || false;
		}

		function mediaPlaybackFailure(kind, mediaError, rejection = "") {
			const details = {
				1: "Playback was interrupted.",
				2: `The ${kind} connection dropped.`,
				3: `This browser could not decode the ${kind}.`,
				4: `The ${kind} could not be loaded or its format is unsupported.`
			};
			if (mediaError?.code) return details[mediaError.code] ?? "Playback is unavailable.";
			if (rejection === "NotAllowedError") return "The browser blocked playback. Tap Retry to play.";
			if (rejection === "AbortError") return details[1];
			return `The ${kind} could not start.`;
		}

		function PresentedVideo({ sessionId, file, openFile, useContextMenu }) {
			const src = presentedMediaUrl(sessionId, file);
			const key = mediaKey(sessionId, file.seq, file.index);
			const state = usePresentedMediaState(src, "video");
			const available = state || false;
			const menu = useFileMenu(useContextMenu, sessionId, file.path);
			// Reserve the frame from the reported size, or the size seen last time, before the poster arrives.
			const reported = available && available.width ? { width: available.width, height: available.height } : null;
			React.useEffect(() => { if (reported) videoSizes.set(key, reported); }, [key, reported?.width, reported?.height]);
			const shape = reported ?? videoSizes.get(key);
			const [noPoster, setNoPoster] = React.useState(false);
			const [original, setOriginal] = React.useState(false);
			const [started, setStarted] = React.useState(false);
			const [ready, setReady] = React.useState(false);
			const [failure, setFailure] = React.useState(null);
			const video = React.useRef(null);
			const attempt = React.useRef(0);
			const name = presentedName(file);

			// The card is drawn while the check runs, so DSH's own file row yields at once; only a missing file brings it back.
			const shown = state !== false;
			React.useEffect(() => shown ? trackMediaPreview(key) : undefined, [shown, key]);
			if (!shown) return null;

			const play = () => {
				const player = video.current;
				if (!player) return;
				const playAttempt = ++attempt.current;
				if (failure) {
					player.load();
					setReady(false);
				}
				setFailure(null);
				setStarted(true);
				player.play().catch(error => {
					if (attempt.current === playAttempt && video.current === player) {
						setFailure(mediaPlaybackFailure("video", player.error, error.name));
					}
				});
			};
			const loading = started && !ready && !failure;
			return presentedMediaCard({ file, kind: "video", openFile, menu },
				React.createElement("div", { className: "dshe-video-frame", "data-started": (ready && !failure) || undefined,
					"data-shaped": shape ? "" : undefined, style: shape ? { "--dshe-video-ratio": shape.width / shape.height } : undefined },
					!noPoster && React.createElement("img", { src: src + "&view=poster", alt: "", loading: "lazy", onError: () => setNoPoster(true) }),
					React.createElement("video", { ref: video, src, "data-original-bytes": available.bytes,
						"aria-label": name, controls: started || noPoster,
						playsInline: true, preload: noPoster ? "metadata" : "none",
						// Changing a preview source cancels the pending play promise. A
						// paused replacement needs a fresh play affordance over the poster.
						onEmptied: event => {
							if (event.currentTarget !== video.current) return;
							setOriginal(event.currentTarget.getAttribute("src") === src);
							setReady(false);
							if (event.currentTarget.paused) {
								attempt.current++;
								setStarted(false);
								setFailure(null);
							}
						},
						onLoadStart: () => setFailure(null), onPlay: () => setStarted(true), onPlaying: () => setReady(true),
						onError: event => { if (video.current === event.currentTarget) setFailure(mediaPlaybackFailure("video", event.currentTarget.error)); } }),
					!started && !noPoster && !failure && React.createElement("button", {
						className: "dshe-video-play", type: "button", onClick: play, "aria-label": original ? mediaCopy("playOriginalAria", { name }) : mediaCopy("play", { name })
					},
						React.createElement("span", { className: "dshe-media-disc", "aria-hidden": true },
							React.createElement("svg", { viewBox: "0 0 16 16", width: 20, height: 20, "aria-hidden": true },
								React.createElement("path", { d: "M5 2.8L13 8L5 13.2Z", fill: "currentColor", stroke: "currentColor", strokeWidth: 1.4, strokeLinejoin: "round" }))),
						original && React.createElement("small", null, mediaCopy("playOriginal"))),
					loading && React.createElement("span", { className: "dshe-video-loading", role: "status", "aria-label": mediaCopy("loadingVideo") },
						React.createElement("span", { className: "dshe-media-disc", "aria-hidden": true }, React.createElement(StateDot, { state: "ongoing", size: 24 })))),
				failure && React.createElement(MediaFailure, { message: failure, onRetry: play }));
		}

		function formatMediaTime(seconds) {
			if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
			const whole = Math.floor(seconds), hours = Math.floor(whole / 3600), minutes = Math.floor(whole % 3600 / 60);
			const rest = String(whole % 60).padStart(2, "0");
			return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
		}
		// Keep the underlying audio sources available to streaming proxies.
		function AudioControls({ audio, name, onPlay }) {
			const [state, setState] = React.useState({ playing: false, waiting: false, time: 0, duration: NaN });
			React.useEffect(() => {
				const player = audio.current;
				if (!player) return;
				const read = waiting => setState(previous => ({ playing: !player.paused && !player.ended,
					waiting: waiting ?? previous.waiting, time: player.currentTime, duration: player.duration }));
				const handlers = {
					play: () => read(player.readyState < 3), playing: () => read(false), waiting: () => read(true),
					pause: () => read(false), ended: () => read(false), error: () => read(false), emptied: () => read(false),
					timeupdate: () => read(), durationchange: () => read(), loadedmetadata: () => read(), seeked: () => read()
				};
				for (const [type, handler] of Object.entries(handlers)) player.addEventListener(type, handler);
				read();
				return () => { for (const [type, handler] of Object.entries(handlers)) player.removeEventListener(type, handler); };
			}, [audio]);
			const seekable = Number.isFinite(state.duration) && state.duration > 0;
			const toggle = () => {
				const player = audio.current;
				if (!player) return;
				if (player.paused || player.ended) onPlay(); else player.pause();
			};
			return React.createElement("div", { className: "dshe-audio-player" },
				React.createElement("button", { type: "button", className: "dshe-audio-toggle", onClick: toggle,
					"aria-label": mediaCopy(state.playing ? "pause" : "play", { name }), "aria-busy": state.waiting || undefined },
					state.waiting ? React.createElement(StateDot, { state: "ongoing", size: 16 })
						: React.createElement(state.playing ? IconPauseOutlineRegular : IconPlayOutlineRegular, { size: 16 })),
				React.createElement("span", { className: "dshe-audio-time" },
					formatMediaTime(state.time) + (seekable ? " / " + formatMediaTime(state.duration) : "")),
				React.createElement("input", { type: "range", className: "dshe-audio-seek", min: 0, max: seekable ? state.duration : 1, step: "any",
					value: seekable ? Math.min(state.time, state.duration) : 0, disabled: !seekable, "aria-label": mediaCopy("seek", { name }),
					onChange: event => { if (audio.current && seekable) audio.current.currentTime = Number(event.target.value); } }));
		}

		function PresentedAudio({ sessionId, file, openFile, useContextMenu }) {
			const src = presentedMediaUrl(sessionId, file);
			const key = mediaKey(sessionId, file.seq, file.index);
			const available = usePresentedMediaAvailability(src, "audio");
			const menu = useFileMenu(useContextMenu, sessionId, file.path);
			const [failure, setFailure] = React.useState(null);
			const audio = React.useRef(null);
			const name = presentedName(file);
			// A playback failure keeps this card (its name, file menu and actions still open the file), as the video card does.
			React.useEffect(() => available ? trackMediaPreview(key) : undefined, [available, key]);
			if (!available) return null;

			const play = () => {
				const player = audio.current;
				if (!player) return;
				if (failure) player.load();
				setFailure(null);
				player.play().catch(error => {
					if (audio.current === player && error.name !== "AbortError") setFailure(mediaPlaybackFailure("audio", player.error, error.name));
				});
			};
			return presentedMediaCard({ file, kind: "audio", openFile, menu },
				React.createElement("audio", { ref: audio, src, "aria-label": name, preload: "none",
					onCanPlay: () => setFailure(null),
					onError: event => { if (audio.current === event.currentTarget) setFailure(mediaPlaybackFailure("audio", event.currentTarget.error)); } }),
				React.createElement(AudioControls, { audio, name, onPlay: play }),
				failure && React.createElement(MediaFailure, { message: failure, onRetry: play }));
		}

		function PresentedMedia({ sessionId, turn, openFile, useContextMenu }) {
			const audio = useFeature("inlineAudio"), video = useFeature("inlineVideo");
			const media = [];
			for (const file of presentedFiles(turn).values()) {
				const Player = video && VIDEO_FILE.test(file.path) ? PresentedVideo : audio && AUDIO_FILE.test(file.path) && !audioBelongsInFlow(turn, file.seq) ? PresentedAudio : null;
				if (Player) media.push(React.createElement(Player, { key: mediaKey(sessionId, file.seq, file.index), sessionId, file, openFile, useContextMenu }));
			}
			return media.length ? React.createElement(React.Fragment, null, ...media) : null;
		}

		// Side-panel audio and video previews.
		const MEDIA_PREVIEW_ID = "dsh-enhanced/media-preview";
		const MEDIA_PREVIEW_EXTENSIONS = ["mp4", "webm", "mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac"];
		/** The session and path of a `dsh-resource://file/…` address, or null. */
		function mediaFileAddress(address) {
			const prefix = "dsh-resource://file/";
			if (typeof address !== "string" || !address.startsWith(prefix)) return null;
			try {
				const end = address.search(/[?#]/);
				const [scope, ...rest] = address.slice(prefix.length, end === -1 ? undefined : end).split("/");
				if (scope === "session" && rest.length > 1) return { sessionId: decodeURIComponent(rest[0]), path: rest.slice(1).map(decodeURIComponent).join("/") };
				if (scope === "absolute" && rest.length && rest[0] !== "") return { path: "/" + rest.map(decodeURIComponent).join("/") };
			} catch { /* A malformed escape names no file. */ }
			return null;
		}
		/** Streaming sources in order: dsh-enhanced's seekable workspace route, then DSH's own file route for absolute paths. */
		function sidePanelMediaSources(sessionId, file) {
			if (!file) return [];
			const owner = file.sessionId ?? sessionId, sources = [];
			if (owner) sources.push("api/dsh-enhanced.presented-media?" + new URLSearchParams({ sessionId: owner, path: file.path }));
			if (file.path.startsWith("/")) sources.push("api/file?" + new URLSearchParams({ path: file.path }));
			return sources;
		}
		function MediaPreviewBody({ resourceAddress, content, sessionId }) {
			const file = React.useMemo(() => mediaFileAddress(resourceAddress), [resourceAddress]);
			const sources = React.useMemo(() => sidePanelMediaSources(sessionId, file), [sessionId, file]);
			const revision = content?.kind === "renderer" ? content.revision : 0;
			const [attempt, setAttempt] = React.useState(0);
			const [failed, setFailed] = React.useState(false);
			const audio = React.useRef(null);
			React.useEffect(() => { setAttempt(0); setFailed(false); }, [resourceAddress, revision]);
			const path = file?.path ?? "";
			const name = path.split(/[\\/]/).at(-1) || resourceAddress;
			const src = sources[attempt];
			const loaded = () => { if (content?.kind === "renderer") content.loaded(String(revision)); };
			const fail = () => {
				if (attempt + 1 < sources.length) { setAttempt(attempt + 1); return; }
				setFailed(true);
				if (content?.kind === "renderer") content.failed();
			};
			const retry = () => { setAttempt(0); setFailed(false); };
			if (!src || failed) return React.createElement("div", { className: "dshe-media-preview" },
				React.createElement(MediaFailure, { message: mediaCopy("unavailable"), onRetry: src || sources.length ? retry : undefined }));
			if (VIDEO_FILE.test(path)) return React.createElement("div", { className: "dshe-media-preview" },
				React.createElement("video", { key: src, src, controls: true, playsInline: true, preload: "metadata", "aria-label": name,
					onLoadedMetadata: loaded, onError: fail }));
			const play = () => { audio.current?.play().catch(() => {}); };
			return React.createElement("div", { className: "dshe-media-preview dshe-media-preview-audio" },
				React.createElement("audio", { key: src, ref: audio, src, preload: "metadata", "aria-label": name, onLoadedMetadata: loaded, onError: fail }),
				React.createElement(AudioControls, { key: "controls:" + src, audio, name, onPlay: play }));
		}
		function registerMediaPreviews(ctx) {
			ctx.inject?.(["documentPreviews"], scope => {
				const register = () => scope.documentPreviews.register({
					id: MEDIA_PREVIEW_ID, extensions: MEDIA_PREVIEW_EXTENSIONS, binaryExtensions: MEDIA_PREVIEW_EXTENSIONS,
					priority: "extension", title: () => mediaCopy("player"), loading: "renderer", wrap: false
				});
				if (typeof scope.effect === "function") scope.effect(() => watchFeature("mediaPanel", register), "dsh-enhanced media preview metadata");
				else register();
			});
			ctx.slots.inject("sidebar.right.tab.document", () => ctx.slots.register({ name: "sidebar.right.tab.document", key: MEDIA_PREVIEW_ID }, MediaPreviewBody));
		}

		// Historical show_image cards.
		function imageUrl(path) {
			return "/show-image?path=" + encodeURIComponent(path);
		}
		// Resolve relative paths against the session workspace before the host sees them.
		function anchorPath(argsPath, cwd) {
			if (argsPath === null) return null;
			if (argsPath.charAt(0) === "/" || /^[a-zA-Z]:[\/\\]/.test(argsPath)) return argsPath;
			if (typeof cwd === "string" && cwd !== "" && cwd.charAt(0) === "/") return cwd + "/" + argsPath;
			return argsPath;
		}
		function extractArg(block, key) {
			if (block === null || block === undefined || typeof block !== "object") return null;
			let raw = null;
			if (block.kind === "tool-result") {
				const call = block.call;
				raw = call !== null && call !== undefined && typeof call === "object" && typeof call.argsRaw === "string" ? call.argsRaw : null;
			} else if (typeof block.argsRaw === "string") {
				raw = block.argsRaw;
			}
			if (raw === null || raw === "") return null;
			try {
				const parsed = JSON.parse(raw);
				if (parsed === null || typeof parsed !== "object") return null;
				const v = parsed[key];
				return typeof v === "string" && v !== "" ? v : null;
			} catch (err) {
				return null;
			}
		}
		function extractErrorText(block) {
			if (block === null || block === undefined || typeof block !== "object") return null;
			const content = block.content;
			if (!Array.isArray(content)) return null;
			for (let i = 0; i < content.length; i++) {
				const b = content[i];
				if (b !== null && typeof b === "object" && b.type === "text" && typeof b.text === "string" && b.text !== "") return b.text;
			}
			return null;
		}

		const S = {
			card: { boxSizing: "border-box", border: ".5px solid var(--dsw-alias-border-l1)", background: "var(--dsw-alias-card-fill)", borderRadius: "var(--dsw-radius-lg)", padding: "8px 10px", maxWidth: "100%", color: "var(--dsw-alias-label-primary)" },
			head: { display: "flex", alignItems: "baseline", gap: 8, marginBottom: 6, minWidth: 0 },
			tool: { color: "var(--dsw-alias-label-secondary)", fontSize: 12, flex: "none" },
			path: { color: "var(--dsw-alias-label-primary)", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis" },
			media: { minWidth: 0 },
			caption: { color: "var(--dsw-alias-label-secondary)", fontSize: 12, marginTop: 4 },
			muted: { color: "var(--dsw-alias-label-secondary)", fontSize: 12 },
			error: { color: "var(--dsw-alias-state-error-primary)", fontSize: 12 },
			errorText: { color: "var(--dsw-alias-state-error-primary)", fontSize: 12, lineHeight: "18px", overflowWrap: "anywhere" }
		};
		function ShowImageCard(props) {
			const block = props.block;
			const settled = block !== null && typeof block === "object" && block.kind === "tool-result";
			const isError = settled === true && block.isError === true;
			const path = anchorPath(extractArg(block, "path"), props.cwd);
			const caption = extractArg(block, "caption");
			const toolName = typeof props.toolName === "string" && props.toolName !== "" ? props.toolName : "show_image";
			let body;
			if (path === null) {
				body = React.createElement("div", { style: S.muted }, "No image path is available for this call.");
			} else if (settled === false) {
				body = React.createElement("div", { style: S.muted }, "displaying image\u2026");
			} else if (isError === true) {
				const message = extractErrorText(block);
				body = React.createElement("div", { style: S.error },
					React.createElement("span", { style: S.errorText }, message !== null ? message : "The image could not be displayed."));
			} else {
				body = React.createElement("div", { style: S.media },
					typeof props.renderFactorySlot === "function"
						? props.renderFactorySlot("conversation.images.content", {
							images: [{ preview: { url: imageUrl(path), name: path } }],
							loadImage: props.loadImage, align: "start"
						})
						: React.createElement("a", { href: imageUrl(path), target: "_blank", rel: "noopener" },
							React.createElement("img", { src: imageUrl(path), alt: path, style: { maxWidth: "100%" } })),
					caption !== null && React.createElement("div", { style: S.caption }, caption));
			}
			return React.createElement("div", { style: S.card },
				React.createElement("div", { style: S.head },
					React.createElement("span", { style: S.tool }, toolName),
					React.createElement("span", { style: S.path, title: path !== null ? path : undefined }, path !== null ? path : "path unavailable")),
				body);
		}

		// Restart cards are keyed by request ID and host boot. Persist the terminal state
		// before reloading so a restored conversation cannot trigger another restart.
		const RESTART_STATUS_ROUTE = "/dsh-enhanced/restart-status";
		const RESTART_ROUTE = "/dsh-enhanced/restart";
		const RESTART_LS_PREFIX = "dsh-enhanced.restart.";
		const RESTART_LS_CAP = 64;
		const RESTART_SIG_RE = /restart request ([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\s*\(host (\d+)\/(\d+)\)/i;

		function lsGet(key) {
			try {
				const s = window.localStorage;
				return s !== null && s !== undefined && typeof s.getItem === "function" ? s.getItem(key) : null;
			} catch (err) {
				return null;
			}
		}
		function lsSet(key, value) {
			try {
				const s = window.localStorage;
				if (s === null || s === undefined || typeof s.setItem !== "function") return;
				s.setItem(key, value);
				/* Bound the number of markers this plugin leaves behind. */
				const keys = [];
				for (let i = 0; i < s.length; i += 1) {
					const k = typeof s.key === "function" ? s.key(i) : null;
					if (typeof k === "string" && k.indexOf(RESTART_LS_PREFIX) === 0) keys.push(k);
				}
				keys.sort();
				for (let i = 0; i + RESTART_LS_CAP < keys.length; i += 1) {
					try { s.removeItem(keys[i]); } catch (err) { /* best effort */ }
				}
			} catch (err) { /* best effort */ }
		}
		function lsDel(key) {
			try {
				const s = window.localStorage;
				if (s !== null && s !== undefined && typeof s.removeItem === "function") s.removeItem(key);
			} catch (err) { /* best effort */ }
		}
		// Keep a per-tab fallback when the persistent marker cannot be confirmed.
		function memGet(key) {
			try {
				const s = window.sessionStorage;
				return s !== null && s !== undefined && typeof s.getItem === "function" ? s.getItem(key) : null;
			} catch (err) {
				return null;
			}
		}
		function memSet(key, value) {
			try {
				const s = window.sessionStorage;
				if (s !== null && s !== undefined && typeof s.setItem === "function") s.setItem(key, value);
			} catch (err) { /* best effort */ }
		}
		const RESTART_HANDLED_MEM_PREFIX = "dsh-enhanced.restart-handled.";
		const RESTART_NODE_KIND = "dsh-enhanced-restart";

		/* A toolview is inside its run_code parent, and may also be inside
		 * DSH's completed-turn process disclosure. Publish an independent Chat
		 * node at the Turn level instead. The assembler owns session isolation,
		 * replay, pagination and stable call identities; no DOM reparenting or
		 * second subscription to Session events is needed. */
		function restartCallMatch(event) {
			if (event.data?.name !== "restart_dsh") return null;
			const id = event.type === "tool/call" ? event.data.callId : event.data.subCallId;
			return typeof id === "string" && id !== "" ? { id, role: "start" } : null;
		}
		function restartResultMatch(event) {
			// Results carry only a callId: correlate them with the named start.
			// An update without a restart start has no state and publishes no row.
			if (event.surfaceOp !== "append") return null;
			const id = event.data?.message?.source?.callId;
			return typeof id === "string" && id !== "" ? { id, role: "update" } : null;
		}
		function restartEventBlock(event, previous) {
			const data = event.data;
			if (event.type === "tool/result") {
				const message = data.message;
				return {
					kind: "tool-result", callId: message.source.callId,
					call: { name: "restart_dsh", argsRaw: previous?.argsRaw ?? previous?.call?.argsRaw ?? "{}" },
					content: message.content ?? [], isError: message.isError === true
				};
			}
			const nested = event.type !== "tool/call";
			const callId = nested ? data.subCallId : data.callId;
			const argsRaw = nested ? JSON.stringify(data.arguments ?? {}) : data.arguments;
			if (event.type === "tool/ptc-dispatch") return {
				kind: "tool-result", callId, call: { name: "restart_dsh", argsRaw },
				content: data.content ?? [], isError: data.isError === true
			};
			return { phase: "start", callId, name: "restart_dsh", argsRaw };
		}
		const restartConversationDefinition = {
			kind: RESTART_NODE_KIND,
			target: "chat",
			match: {
				"tool/call": restartCallMatch,
				"tool/result": restartResultMatch,
				"tool/ptc-dispatch-start": restartCallMatch,
				"tool/ptc-dispatch": restartCallMatch
			},
			start: (_context, match) => restartEventBlock(match.event),
			update: (context, match) => restartEventBlock(match.event, context.state),
			buildViewNode: (context) => {
				if (context.state === undefined) return null;
				const first = context.start ?? context.matches[0];
				return {
					key: context.key, id: context.id, kind: RESTART_NODE_KIND, target: "chat",
					anchorSeq: first.event.seq + 0.01, location: first.location,
					visibility: "visible", groupTree: "turn", data: { block: context.state }
				};
			}
		};
		function RestartConversationCard(props) {
			return React.createElement(RestartCard, { block: props.node.data.block });
		}
		function RestartToolTrace() {
			return React.createElement("span", { "data-dsh-enhanced-restart-trace": "1" },
				"Restart controls are shown in the conversation.");
		}
		function restartInfoOf(block) {
			const text = extractErrorText(block);
			const m = typeof text === "string" ? RESTART_SIG_RE.exec(text) : null;
			if (m === null) return { request: null, pid: null, boot: null };
			return { request: m[1], pid: Number(m[2]), boot: Number(m[3]) };
		}

		const RS = {
			row: { display: "flex", gap: 8, marginTop: 8 }
		};

		function RestartCard(props) {
			const block = props !== null && typeof props === "object" ? props.block : null;
			const settled = block !== null && typeof block === "object" && block.kind === "tool-result";
			const isError = settled === true && block.isError === true;
			const reason = (settled === true ? extractArg(block, "reason") : null) || "to apply the latest changes";
			const info = settled === true ? restartInfoOf(block) : { request: null, pid: null, boot: null };

			const [ui, setUi] = React.useState({ phase: settled === true ? "loading" : "waiting", error: null });
			const actedRef = React.useRef(false);
			const timerRef = React.useRef(null);
			const mountedRef = React.useRef(true);
			React.useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; clearTimer(); }; }, []);

			const clearTimer = () => {
				if (timerRef.current !== null) {
					try { clearTimeout(timerRef.current); } catch (err) { /* ignore */ }
					timerRef.current = null;
				}
			};
			const later = (fn, ms) => {
				if (!mountedRef.current) return;
				clearTimer();
				try {
					timerRef.current = setTimeout(() => { timerRef.current = null; fn(); }, ms);
				} catch (err) { /* ignore */ }
			};
			const reloadPage = () => {
				try {
					if (typeof window.location === "object" && window.location !== null && typeof window.location.reload === "function") window.location.reload();
				} catch (err) { /* the user can reload manually */ }
			};

			/* Only an explicit click may navigate, and only after the status route
			 * identifies a different boot. Old HTML and history cards prove nothing.
			 * Unmount cancels navigation; a timeout leaves a useful error in place. */
			const beginReload = () => {
				let tries = 0;
				const tick = () => {
					tries += 1;
					if (tries > 120) {
						setUi({ phase: "failed", error: "The new DSH process has not answered yet. Check $DSH_HOME/logs/dsh-restart.log and restart from the terminal if necessary." });
						return;
					}
					fetch(RESTART_STATUS_ROUTE + "?request=" + encodeURIComponent(info.request || ""), { cache: "no-store", headers: { "X-Dsh-Enhanced": "1" }, signal: AbortSignal.timeout(5000) })
						.then(r => r.ok ? r.json() : null)
						.then(data => {
							if (!mountedRef.current) return;
							if (data && data.ok !== false && typeof data.boot === "number" && data.boot !== info.boot) {
								const key = info.request !== null ? RESTART_LS_PREFIX + info.request : null;
								if (key !== null) lsSet(key, "handled");
								if (info.request !== null) memSet(RESTART_HANDLED_MEM_PREFIX + info.request, String(data.boot));
								// Only the click that requested a restart can reload the document.
								if (key !== null && lsGet(key) === "handled") reloadPage();
								else setUi({ phase: "handled", error: null });
							} else later(tick, 700);
						}).catch(() => later(tick, 700));
				};
				later(tick, 900);
			};

			React.useEffect(() => {
				if (settled === false) return undefined;
				if (isError === true) {
					setUi({ phase: "error", error: extractErrorText(block) || "the restart offer could not be created" });
					return undefined;
				}
				const requestKey = info.request !== null ? RESTART_LS_PREFIX + info.request : null;
				const mark = requestKey !== null ? lsGet(requestKey) : null;
				if (mark === "dismissed") {
					setUi({ phase: "dismissed", error: null });
					return undefined;
				}
				if (mark === "handled" || (mark === null && info.request !== null && memGet(RESTART_HANDLED_MEM_PREFIX + info.request) !== null)) {
					/* A previous load already observed the new process serving —
					 * the restart completed; settle greyed-out without polling
					 * (and without reloading again). */
					setUi({ phase: "handled", error: null });
					return undefined;
				}
				if (mark === "restarted") {
					setUi({ phase: "handled", error: null });
					return undefined;
				}

				let cancelled = false;
				const qs = info.request !== null ? "?request=" + encodeURIComponent(info.request) : "";
				fetch(RESTART_STATUS_ROUTE + qs, { cache: "no-store", headers: { "X-Dsh-Enhanced": "1" } })
					.then((r) => (typeof r.json === "function" ? r.json() : Promise.resolve(null)))
					.then((data) => {
						if (cancelled === true) return;
						const state = data !== null && typeof data === "object" && typeof data.state === "string" ? data.state : "stale";
						setUi(state === "pending" ? { phase: "live", error: null } : { phase: "handled", error: null });
					})
					.catch(() => {
						if (cancelled === true) return;
						setUi({ phase: "live", error: "the host restart route is unreachable — a restart from the terminal may be needed" });
					});
				return () => { cancelled = true; clearTimer(); };
				/* Re-run when the tool call SETTLES: the card mounts while
				 * restart_dsh is still running (block has no kind yet) and
				 * this one-shot pass bails on `settled === false`; without
				 * these deps the card would stay frozen on the greyed
				 * "offering…" state until a full page refresh. All three
				 * values are primitives that change exactly once, on the
				 * running -> settled transition, so there is no re-run
				 * loop; the per-branch cleanups cancel any in-flight work. */
			}, [settled, isError, info.request]);

			const onRestart = () => {
				if (actedRef.current === true) return;
				actedRef.current = true;
				clearTimer();
				const requestKey = info.request !== null ? RESTART_LS_PREFIX + info.request : null;
				if (requestKey !== null) lsSet(requestKey, "restarted");
				setUi({ phase: "restarting", error: null });
				const body = { reason };
				if (info.request !== null) body.request = info.request;
				fetch(RESTART_ROUTE, {
					method: "POST",
					headers: { "Content-Type": "application/json", "X-Dsh-Enhanced": "1" },
					body: JSON.stringify(body)
				}).then((r) => {
					const parse = typeof r.json === "function" ? r.json() : Promise.resolve(null);
					return parse.then((data) => {
						if (r.ok === true && data !== null && typeof data === "object" && data.ok === true) {
							beginReload();
							return;
						}
						/* An HTTP error response: the process is alive and
						 * REFUSED — recoverable. Clear the marker so a later
						 * load (or this card) can try again. */
						const message = data !== null && typeof data === "object" && typeof data.error === "string" && data.error !== ""
							? data.error
							: "the host rejected the restart (HTTP " + (typeof r.status === "number" ? r.status : "unknown") + ")";
						if (requestKey !== null) lsDel(requestKey);
						actedRef.current = false;
						setUi({ phase: "error", error: message });
					}).catch(() => {
						if (requestKey !== null) lsDel(requestKey);
						actedRef.current = false;
						setUi({ phase: "error", error: "the host rejected the restart (unreadable response)" });
					});
				}).catch(() => {
					/* Network-level failure: most likely the connection was
					 * torn down while the process was shutting down — that IS
					 * a successful restart in progress. Grey out and start
					 * the reload poll. */
					setUi({ phase: "restarting", error: null });
					beginReload();
				});
			};
			const onDismiss = () => {
				if (actedRef.current === true) return;
				actedRef.current = true;
				clearTimer();
				const requestKey = info.request !== null ? RESTART_LS_PREFIX + info.request : null;
				if (requestKey !== null) lsSet(requestKey, "dismissed");
				setUi({ phase: "dismissed", error: null });
			};

			let title = "Restart DSH";
			let status = null;
			let note = null;
			let restartLabel = "Restart DSH";
			let restartDisabled = true;
			let dismissDisabled = true;
			switch (ui.phase) {
				case "waiting":
					status = React.createElement("div", { style: S.muted }, "offering the restart request\u2026");
					break;
				case "loading":
					status = React.createElement("div", { style: S.muted }, "checking the request\u2026");
					break;
				case "live":
					title = "Restart DSH to apply changes";
					status = React.createElement("div", { style: S.muted }, reason);
					note = React.createElement("div", null,
						React.createElement("div", { style: S.muted }, "You can ignore this and keep chatting \u2014 nothing happens until you click Restart."),
						ui.error !== null && ui.error !== "" && React.createElement("div", { style: S.error },
							React.createElement("span", { style: S.errorText }, ui.error)));
					restartDisabled = false;
					dismissDisabled = false;
					break;
				case "restarting":
					title = "Restart DSH to apply changes";
					status = React.createElement("div", { style: S.muted }, "Restarting \u2014 the page will disconnect for a moment and reload automatically\u2026");
					restartLabel = "Restarting\u2026";
					break;
				case "restarted":
					title = "Restart DSH to apply changes";
					status = React.createElement("div", { style: S.muted }, "Waiting for the new process \u2014 the page reloads automatically; if it does not, reload it manually.");
					restartLabel = "Restarted\u2026";
					break;
				case "dismissed":
					title = "Restart DSH to apply changes";
					status = React.createElement("div", { style: S.muted }, "Dismissed \u2014 DSH keeps running its current code. Nothing was restarted.");
					break;
				case "handled":
					title = "Restart DSH to apply changes";
					status = React.createElement("div", { style: S.muted }, "\u2713 This restart request has already been handled \u2014 no action needed.");
					restartLabel = "Handled";
					break;
				case "failed":
					title = "DSH has not returned";
					status = React.createElement("div", { style: S.errorText }, ui.error);
					break;
				case "error":
					title = "Restart DSH to apply changes";
					status = React.createElement("div", { style: S.error },
						React.createElement("span", { style: S.errorText, title: ui.error !== null ? ui.error : undefined }, ui.error !== null ? ui.error : "the restart could not be offered"));
					restartLabel = "Try again";
					restartDisabled = false;
					dismissDisabled = false;
					break;
				default:
					break;
			}
			return React.createElement("div", { style: S.card, "data-dsh-enhanced-restart": true },
				React.createElement("div", { style: S.head },
					React.createElement("span", { style: S.tool }, "restart_dsh"),
					React.createElement("span", { style: S.path }, title)),
				status,
				note,
				// DSH's own buttons: Restart is the primary action, Dismiss the outline one.
				React.createElement("div", { style: RS.row },
					React.createElement(Button, { size: "sm", variant: "primary", disabled: restartDisabled === true, onClick: onRestart }, restartLabel),
					React.createElement(Button, { size: "sm", variant: "outline", disabled: dismissDisabled === true, onClick: onDismiss }, "Dismiss"))
			);
		}


		/* Chat vs Work. Chat conversations run in the host's Chat folder and can read,
		 * browse and run commands that change nothing; the host enforces that. A new
		 * conversation chooses between them with the Chat | Work switch (the folder
		 * chip is hidden while Chat is chosen), Chat composers carry a "Chat · Read
		 * only" badge in place of the permission picker (the host enforces it anyway),
		 * and the sidebar lists Chat conversations in their own collapsible section
		 * above Workspaces instead of as a workspace. Work is every other workspace;
		 * the switch returns to the one last used. */
		const CHAT_NS = "dsh-enhanced-chat";
		const LAST_WORK_KEY = "dsh-enhanced.last-work-workspace";
		const CHAT_COLLAPSED_KEY = "dsh-enhanced.chat-collapsed";
		const CHAT_VIEW_KEY = "dsh-enhanced.chat-view";
		const WORKSPACES_COLLAPSED_KEY = "dsh-enhanced.workspaces-collapsed";
		const NATIVE_VIEW_KEY = "dsh.workspace.view.v5";
		const CHAT_ROWS = 5;
		const chatEn = {
			chat: "Chat", work: "Work", mode: "Conversation type",
			chatHint: "Chat: general questions and conversation. Reads files, runs commands that change nothing and browses the web, with any model.",
			workHint: "Work: a conversation in a project folder, with that project's permissions.",
			noWork: "Add a workspace in the sidebar to start Work conversations.",
			badge: "Chat · Read only",
			badgeHint: "Chat conversation, always read-only: it can read files, run commands that change nothing and browse the web. Start a Work conversation to make changes.",
			chats: "Chats", newChat: "New chat", untitled: "Untitled", collapse: "Collapse Chats", expand: "Expand Chats", more: "Show more", fewer: "Show fewer", empty: "No chats yet", now: "now",
			search: "Search chats", clear: "Clear search", noMatches: "No matching chats", viewOptions: "View options",
			orderBy: "Order by", orderUpdated: "Last updated", orderName: "Name", filterBy: "Filter chats",
			hideArchived: "Hide archived", showArchived: "All chats (show archived)", onlyArchived: "Archived only",
			collapseWorkspaces: "Collapse Workspaces", expandWorkspaces: "Expand Workspaces", actions: "Actions for {name}",
			pin: "Pin chat", unpin: "Unpin chat", pinned: "Pinned", rename: "Rename chat", fork: "Fork chat", archive: "Archive chat", unarchive: "Unarchive chat",
			copyId: "Copy Session ID", deleteChat: "Delete chat", renameTitle: "Rename chat", save: "Save", cancel: "Cancel", close: "Close",
			archiveActiveTitle: "Stop and archive this chat?", archiveActiveDesc: "This chat is still working. Archiving stops that work; you can unarchive the chat later.",
			archiveConfirm: "Stop and archive", failed: "That did not work: {reason}",
			running: "Running", subagentsOne: "1 subagent running", subagentsOther: "{n} subagents running", waitingApproval: "Waiting for approval", planReview: "Plan awaiting review",
			waitingAnswer: "Waiting for answer", compactApproval: "Approval", compactPlan: "Plan review", compactAnswer: "Answer", completed: "Completed"
		};
		const chatZh = {
			chat: "对话", work: "工作", mode: "会话类型",
			chatHint: "对话：一般问题与交流。可读取文件、运行不修改任何内容的命令并浏览网页，可使用任意模型。",
			workHint: "工作：在项目文件夹中进行的会话，使用该项目的权限。",
			noWork: "请先在侧边栏添加工作区，才能开始工作会话。",
			badge: "对话 · 只读",
			badgeHint: "对话会话，始终只读：可读取文件、运行不修改任何内容的命令并浏览网页。如需修改，请开始工作会话。",
			chats: "对话", newChat: "新对话", untitled: "未命名", collapse: "收起对话", expand: "展开对话", more: "显示更多", fewer: "收起", empty: "暂无对话", now: "刚刚",
			search: "搜索对话", clear: "清除搜索", noMatches: "没有匹配的对话", viewOptions: "视图选项",
			orderBy: "排序方式", orderUpdated: "最近更新", orderName: "名称", filterBy: "筛选对话",
			hideArchived: "隐藏已归档", showArchived: "全部对话（显示已归档）", onlyArchived: "仅显示已归档",
			collapseWorkspaces: "收起工作区", expandWorkspaces: "展开工作区", actions: "{name} 的操作",
			pin: "置顶对话", unpin: "取消置顶", pinned: "已置顶", rename: "重命名对话", fork: "分叉对话", archive: "归档对话", unarchive: "取消归档",
			copyId: "复制 Session ID", deleteChat: "删除对话", renameTitle: "重命名对话", save: "保存", cancel: "取消", close: "关闭",
			archiveActiveTitle: "停止并归档此对话？", archiveActiveDesc: "此对话仍在运行。归档会停止其工作，之后可取消归档。",
			archiveConfirm: "停止并归档", failed: "操作失败：{reason}",
			running: "运行中", subagentsOne: "1 个子代理运行中", subagentsOther: "{n} 个子代理运行中", waitingApproval: "等待批准", planReview: "计划待审阅",
			waitingAnswer: "等待回答", compactApproval: "批准", compactPlan: "计划审阅", compactAnswer: "回答", completed: "已完成"
		};
		const HERO_WORKSPACE_CHIP = '[class*="_heroWorkspaceRow"]:has([data-dshe-chat-switch])>button:first-child';
		const CHAT_MODE_HERO_CHIP = '[class*="_heroWorkspaceRow"]:has([data-dshe-chat-switch][data-mode="chat"])>button:first-child';
		const COMPOSER_PERMISSION_SLOT = '[data-slot="conversation.input.permission"]';
		// The native slot wrapper uses display:contents. The badge shares it with the permission picker.
		const COMPOSER_PERMISSION_CHIP = `[class*="_tools"]:has([data-dshe-chat-badge]) ${COMPOSER_PERMISSION_SLOT}>:not([data-dshe-chat-badge])`;
		const SHARED_SIDEBAR = '[data-sidebar-scrollport]:has([data-dshe-chat-section])';
		const SHARED_WORKSPACES = `${SHARED_SIDEBAR} :has(>[data-dshe-chat-section])`;
		const CHAT_CSS = `
[data-dshe-chat-switch]{position:relative;display:inline-grid;grid-template-columns:1fr 1fr;align-items:stretch;padding:2px;border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-2)}
[data-dshe-chat-switch]::before{content:"";position:absolute;inset-block:2px;inset-inline-start:2px;inline-size:calc((100% - 4px) / 2);border-radius:var(--dsw-radius-sm,6px);background:var(--dsw-alias-bg-layer-1);box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2);pointer-events:none;transform:translateX(0);transition:transform 160ms cubic-bezier(.2,.8,.3,1)}
[data-dshe-chat-switch][data-thumb="work"]::before{transform:translateX(100%)}
[data-dshe-chat-switch][data-thumb="work"]:dir(rtl)::before{transform:translateX(-100%)}
[data-dshe-chat-switch]>button{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:24px;padding:2px 10px;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary,inherit);font:inherit;font-size:12px;line-height:18px;cursor:pointer;white-space:nowrap;transition:color 100ms ease}
[data-dshe-chat-switch][data-thumb="chat"]>button:first-child,[data-dshe-chat-switch][data-thumb="work"]>button:last-child{color:var(--dsw-alias-label-primary,inherit)}
[data-dshe-chat-switch]>button:disabled{opacity:.5;cursor:default}
[data-dshe-chat-switch][aria-busy="true"]>button{cursor:progress}
@media (max-width:520px){[data-dshe-chat-switch]>button{padding-inline:8px}[data-dshe-chat-switch]>button svg{display:none}}
@media (pointer:coarse){[data-dshe-chat-switch]>button{min-height:30px}}
[data-dshe-chat-switch]>button:focus-visible,[data-dshe-chat-badge]:focus-visible{outline:2px solid var(--dsw-focus-ring-color,currentColor);outline-offset:1px}
[data-dshe-chat-badge]{display:inline-flex;align-items:center;gap:4px;height:28px;padding-block:0;padding-inline:12px 4px;border:none;border-radius:var(--dsw-radius-sm,6px);background:none;color:var(--dsw-alias-label-secondary,inherit);font-size:13px;font-weight:500;line-height:20px;white-space:nowrap;flex:none;cursor:default}
[data-dshe-chat-badge]>svg{flex:none}
@container (width<=460px){[data-dshe-chat-badge-label]{display:none}}
${HERO_WORKSPACE_CHIP},${COMPOSER_PERMISSION_CHIP},[data-dshe-chat-badge]{opacity:1;translate:0 0;transition:opacity 125ms ease-out,translate 125ms ease-out}
${HERO_WORKSPACE_CHIP}{transition:opacity 125ms ease-out,translate 125ms ease-out,display 125ms allow-discrete}
${CHAT_MODE_HERO_CHIP}{display:none!important;opacity:0;translate:0 2px;pointer-events:none;interactivity:inert}
[class*="_tools"]:has([data-dshe-chat-badge][data-mode="chat"]) ${COMPOSER_PERMISSION_SLOT}>:not([data-dshe-chat-badge]),
[data-dshe-chat-badge][data-mode="work"]{display:none!important;opacity:0;translate:0 2px}
@starting-style{
  ${HERO_WORKSPACE_CHIP},${COMPOSER_PERMISSION_CHIP},[data-dshe-chat-badge]{opacity:0;translate:0 2px}
}
@media (prefers-reduced-motion:reduce){
  [data-dshe-chat-switch]::before,[data-dshe-chat-switch]>button,${HERO_WORKSPACE_CHIP},${COMPOSER_PERMISSION_CHIP},[data-dshe-chat-badge]{transition:none}
}
/* Use the shell's viewport for navigation and both sections. Move the native
   scrollbar there and let the Workspaces seat size to its rows. */
${SHARED_SIDEBAR}{scrollbar-width:auto!important;scrollbar-gutter:stable;
  grid-template-columns:4px minmax(0,1fr) max(0px,calc(var(--dsh-sidebar-inline-padding,8px) - var(--dsh-scrollbar-width,5px) - 2px))}
${SHARED_SIDEBAR}::-webkit-scrollbar{display:block!important}
@supports not selector(::-webkit-scrollbar){
  ${SHARED_SIDEBAR}{scrollbar-width:thin!important}
}
${SHARED_WORKSPACES}:not([class*="_rail"]){max-height:none;height:auto}
${SHARED_WORKSPACES}>[data-sidebar-list-area]{flex:none;margin:0;padding:0;overflow-x:visible;overflow-y:clip;scrollbar-gutter:auto}
[data-dshe-chat-section]{flex:none;display:flex;flex-direction:column;min-height:0;margin-bottom:6px}
[class*="_rail"]>[data-dshe-chat-section],[data-dshe-chat-section]:empty{display:none}
[data-dshe-chat-head]{box-sizing:border-box;display:flex;flex:none;align-items:center;gap:4px;height:var(--workspace-toolbar-height,36px);margin-top:2px;padding-left:var(--dsh-sidebar-row-padding,12px);padding-right:1px;border-radius:var(--dsw-radius-md,8px);color:var(--dsw-alias-label-tertiary,inherit)}
[data-dshe-chat-head] button{display:inline-flex;align-items:center;border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;border-radius:var(--dsw-radius-sm,6px)}
[data-dshe-chat-toggle]{flex:1;gap:4px;min-width:0;height:28px;padding:0 4px 0 0;font-size:14px;line-height:20px;text-align:left}[data-dshe-chat-toggle] svg{flex:none;box-sizing:content-box;padding:0 2px;margin-right:2px}[data-dshe-chat-toggle]>span{position:relative;left:-1px;line-height:20px}
[data-dshe-chat-toggle] svg,[data-dshe-ws-toggle] svg{transition:transform 180ms var(--ds-ease-in-out,ease-in-out)}
[data-dshe-chat-toggle][aria-expanded="false"] svg{transform:rotate(-90deg)}
[data-dshe-chat-new]{justify-content:center;width:28px;height:28px;flex:none}
[data-dshe-chat-head] button:hover{color:var(--dsw-alias-label-secondary,inherit)}
[data-dshe-chat-new]:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
[data-dshe-chat-list]{display:flex;flex-direction:column;gap:2px;flex:none}
[data-dshe-chat-list],[data-dshe-ws-collapsed]:not([class*="_rail"])>[data-sidebar-list-area]{
  flex-basis:auto;min-block-size:0;overflow-y:clip;interpolate-size:allow-keywords;
  transition:block-size 180ms var(--ds-ease-in-out,ease-in-out),flex-grow 180ms var(--ds-ease-in-out,ease-in-out),visibility 180ms allow-discrete}
[data-dshe-chat-list][data-collapsed="true"],
[data-dshe-ws-collapsed="true"]:not([class*="_rail"]):not(:has([class*="_searchExpanded"]))>[data-sidebar-list-area]{
  flex-grow:0;block-size:0;visibility:hidden;interactivity:inert}
@media(prefers-reduced-motion:reduce){
  [data-dshe-chat-toggle] svg,[data-dshe-ws-toggle] svg{transition:none}
  [data-dshe-chat-list],[data-dshe-ws-collapsed]:not([class*="_rail"])>[data-sidebar-list-area]{transition:none}
}
[data-dshe-chat-row]{box-sizing:border-box;display:flex;align-items:center;width:100%;height:32px;flex:none;border-radius:var(--dsw-radius-md,8px);color:var(--dsw-alias-label-primary,inherit)}
[data-dshe-chat-open]{display:flex;align-items:center;gap:6px;flex:1;min-width:0;height:100%;padding:0 8px 0 6px;border:0;border-radius:inherit;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
[data-dshe-chat-actions]{display:none;align-items:center;gap:15px;flex:none;padding-right:8px;color:var(--dsw-alias-label-tertiary,inherit)}
[data-dshe-chat-row]:hover [data-dshe-chat-actions],[data-dshe-chat-row][data-menu-open] [data-dshe-chat-actions],[data-dshe-chat-row]:focus-within [data-dshe-chat-actions]{display:inline-flex}
[data-dshe-chat-row]:hover [data-dshe-chat-open]>span:last-child,[data-dshe-chat-row][data-menu-open] [data-dshe-chat-open]>span:last-child,[data-dshe-chat-row]:focus-within [data-dshe-chat-open]>span:last-child{display:none}
[data-dshe-chat-actions] button{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;padding:0;border:0;border-radius:var(--dsw-radius-xs,4px);background:transparent;color:var(--dsw-alias-label-tertiary,inherit);cursor:pointer}
[data-dshe-chat-actions] button:hover{color:var(--dsw-alias-label-primary,inherit)}
[data-dshe-chat-status]{display:inline-flex;align-items:center;justify-content:center;flex:none;width:16px;height:20px}
[data-dshe-visually-hidden]{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
[data-dshe-chat-pin]{display:inline-flex;flex:none;color:var(--dsw-alias-label-caption,inherit)}
[data-dshe-chat-row]:hover [data-dshe-chat-pin],[data-dshe-chat-row][data-menu-open] [data-dshe-chat-pin]{display:none}
[data-dshe-chat-rename]{box-sizing:border-box;width:100%;height:44px;padding:7px 14px;border:.5px solid var(--dsw-alias-border-l4,rgba(127,127,127,.4));border-radius:var(--dsw-radius-lg,10px);background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:14px;outline:none}
[data-dshe-chat-row]:hover,[data-dshe-chat-row][aria-current="true"],[data-dshe-chat-row][data-menu-open]{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
[data-dshe-chat-open]>span:nth-child(2){flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;line-height:20px}
[data-dshe-chat-open]>span:last-child{flex:none;color:var(--dsw-alias-label-tertiary,inherit);font-size:10px;line-height:16px}
[data-dshe-chat-more],[data-dshe-chat-empty]{height:28px;flex:none;padding:0 12px 0 28px;border:0;background:transparent;color:var(--dsw-alias-label-tertiary,inherit);font:inherit;font-size:12px;text-align:left}
[data-dshe-chat-more]{cursor:pointer}
[data-dshe-chat-more]:hover{color:var(--dsw-alias-label-secondary,inherit)}
[data-dshe-chat-head] button:focus-visible,[data-dshe-chat-open]:focus-visible,[data-dshe-chat-actions] button:focus-visible,[data-dshe-chat-more]:focus-visible{outline:2px solid var(--dsw-focus-ring-color,currentColor);outline-offset:-2px}
[data-dshe-chat-icon]{justify-content:center;width:28px;height:28px;flex:none}[data-dshe-chat-head] [data-dshe-chat-icon]{color:var(--dsw-alias-label-secondary,inherit)}
[data-dshe-chat-icon]:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
[data-dshe-chat-search]{flex:1;display:flex;align-items:center;min-width:0;height:30px;border:.5px solid var(--dsw-alias-border-l4,rgba(127,127,127,.4));border-radius:var(--dsw-radius-md,8px);padding:0 2px 0 6px;color:var(--dsw-alias-label-caption,inherit)}
[data-dshe-chat-search] input{flex:1;min-width:0;border:0;outline:none;background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:13px;line-height:18px;margin-left:4px}
[data-dshe-chat-search] input::placeholder{color:var(--dsw-alias-label-tertiary,inherit)}
[data-dshe-chat-row][data-archived] [data-dshe-chat-open]>span:nth-child(2){color:var(--dsw-alias-label-caption,inherit)}
[data-dshe-ws-toggle]{display:inline-flex;align-items:center;justify-content:center;flex:none;width:16px;height:28px;margin-right:2px;border:0;background:transparent;color:inherit;cursor:pointer}
[data-dshe-ws-toggle] svg{flex:none;width:12px;min-width:12px;height:12px}
[data-dshe-ws-toggle][aria-expanded="false"] svg{transform:rotate(-90deg)}
[class*="_sectionHeader"]:has([class*="_sectionLabelHidden"])>[data-dshe-ws-toggle-seat],[class*="_rail"] [data-dshe-ws-toggle-seat]{display:none}
[data-dshe-ws-toggle-seat]{display:inline-flex;flex:none}
@media (hover:none), (pointer:coarse){
  [data-dshe-chat-actions]{display:inline-flex;gap:0;padding-right:0}
  [data-dshe-chat-actions] button:not([aria-haspopup="menu"]){display:none}
  [data-dshe-chat-actions] button[aria-haspopup="menu"]{width:32px;height:32px}
  /* A 32px target without moving the chevron: the extra width sits in negative margins, so the
     Workspaces label stays in line with Chats above it */
  [data-dshe-ws-toggle]{width:32px;height:32px;margin-inline:-8px -6px}
  [data-dshe-chat-row]:is(:hover,:focus-within,[data-menu-open]) [data-dshe-chat-open]>span:last-child,
  [data-dshe-chat-row]:is(:hover,[data-menu-open]) [data-dshe-chat-pin]{display:inline-flex}
}
[class*="_sectionHeader"]:has(>[data-dshe-ws-toggle-seat])>[class*="_sectionLabel"]{cursor:pointer}
`;
		const CHAT_CURRENT_CSS = '[data-row-key^="workspace:"] [class*="_folderActive"]{color:var(--dsw-alias-label-tertiary,inherit)!important}';
		const NO_STORE = { subscribe: () => () => {}, getSnapshot: () => undefined };
		/** DSH's stores are class instances: call their methods on them, never detached. */
		function boundStore(store) {
			return store && typeof store.subscribe === "function" && typeof store.getSnapshot === "function"
				? { subscribe: listener => store.subscribe(listener), getSnapshot: () => store.getSnapshot() } : NO_STORE;
		}
		function NameGlyph({ size = 16 }) {
			return React.createElement("svg", { viewBox: "0 0 16 16", width: size, height: size, "aria-hidden": true, fill: "currentColor" },
				React.createElement("text", { x: 1, y: 12, fontSize: 9.5, fontWeight: 600, fontFamily: "system-ui, sans-serif" }, "Az"));
		}
		function ChatGlyph({ size = 16 }) {
			return React.createElement("svg", { viewBox: "0 0 16 16", width: size, height: size, "aria-hidden": true, fill: "none", stroke: "currentColor", strokeWidth: 1.3, strokeLinejoin: "round" },
				React.createElement("path", { d: "M3 3.5h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7.5L4.5 14v-2.5H3a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z" }));
		}
		/** Whether a path is the Chat folder or inside it. */
		function inChatFolder(path, home) {
			return typeof path === "string" && typeof home === "string" && home !== "" && (path === home || path.startsWith(home.replace(/[/\\]+$/, "") + "/"));
		}
		/** The Chat folder's path from the host, loaded once per page. */
		function createChatHomeStore() {
			let value = null, loading = null;
			const listeners = new Set();
			const load = () => loading ??= fetch("/dsh-enhanced/chat", { cache: "no-store", credentials: "same-origin", headers: { "X-Dsh-Enhanced": "1" }, signal: AbortSignal.timeout(10000) })
				.then(response => response.json()).then(data => {
					if (data?.ok && typeof data.path === "string") { value = data.path; for (const listener of listeners) listener(); }
					else loading = null;
				}, () => { loading = null; });
			return { subscribe(listener) { listeners.add(listener); load(); return () => listeners.delete(listener); }, getSnapshot: () => value, load };
		}
		// Prioritize waiting for input, running work and unread completions in that order.
		function chatStatuses(session, status, runningSubagents, t) {
			const subagents = runningSubagents > 0 ? { state: "ongoing", label: t(runningSubagents === 1 ? "subagentsOne" : "subagentsOther", { n: runningSubagents }) } : undefined;
			const kind = status?.pendingInteraction?.kind;
			const pending = kind === "approval" ? { state: "warning", label: t("waitingApproval"), trailing: t("compactApproval") }
				: kind === "plan-review" ? { state: "warning", label: t("planReview"), trailing: t("compactPlan") }
				: kind === "question" ? { state: "warning", label: t("waitingAnswer"), trailing: t("compactAnswer") } : undefined;
			if (pending) return subagents ? [pending, subagents] : [pending];
			if (status?.running ?? session.running) return subagents ? [{ state: "ongoing", label: t("running") }, subagents] : [{ state: "ongoing", label: t("running") }];
			if (subagents) return [subagents];
			if (status?.completionUnread === true) return [{ state: "done", label: t("completed") }];
			return [{ state: "idle", label: "" }];
		}
		function runningSubagentCount(projectionsBySession, byId, parentId, statuses) {
			return projectionsBySession?.[parentId]?.values?.subagentCatalog?.reduce((count, child) => count + ((statuses?.get?.(child.id)?.running ?? byId?.[child.id]?.running) === true ? 1 : 0), 0) ?? 0;
		}
		function shortAge(time, now, t) {
			const seconds = Math.max(0, (now - time) / 1000);
			if (!Number.isFinite(seconds) || !time) return "";
			if (seconds < 60) return t("now");
			if (seconds < 3600) return Math.floor(seconds / 60) + "m";
			if (seconds < 86400) return Math.floor(seconds / 3600) + "h";
			if (seconds < 7 * 86400) return Math.floor(seconds / 86400) + "d";
			return new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" });
		}
		// Show only the current blank conversation and omit it from search.
		function chatRows(byId, home, current, archivedIds, { orderBy = "updated", archivedFilter = "default", query = "", pinnedIds = [] } = {}) {
			const archived = new Set(archivedIds ?? []), pinned = new Set(pinnedIds ?? []);
			const needle = query.trim().toLocaleLowerCase();
			const name = session => session.title?.trim() || "";
			return Object.entries(byId ?? {}).map(([id, session]) => ({ ...session, id, archived: archived.has(id) }))
				.filter(session => inChatFolder(session.cwd, home) && session.origin !== "subagent")
				.filter(session => session.blank ? session.id === current && !needle && archivedFilter !== "only"
					: archivedFilter === "only" ? session.archived : archivedFilter === "show" || !session.archived)
				.filter(session => !needle || name(session).toLocaleLowerCase().includes(needle))
				.sort((a, b) => (b.blank === true) - (a.blank === true)
					|| (pinned.has(b.id) && !b.archived) - (pinned.has(a.id) && !a.archived)
					|| (orderBy === "name" ? (name(a) === "") - (name(b) === "") || name(a).localeCompare(name(b), undefined, { sensitivity: "base", numeric: true }) : 0)
					|| (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
		}
		// Ignore placeholders, subagents and archived chats when computing workspace recency.
		function workspaceRecency(item, byId, archived) {
			let latest = -Infinity;
			for (const id of item.sessionIds ?? []) {
				const session = byId?.[id];
				if (!session || session.blank || session.origin === "subagent" || archived.has(id)) continue;
				latest = Math.max(latest, session.updatedAt ?? 0);
			}
			return latest === -Infinity ? Date.parse(item.createdAt) || 0 : latest;
		}
		// CSS ordering preserves manual order and breaks recency ties using the saved order.
		function workspaceOrderCss(items, byId, home, view, archivedIds) {
			if (view?.orderBy !== "updated" || view?.groupBy === "flat") return "";
			const safe = id => String(id).replace(/["\\]/g, "");
			const archived = new Set(archivedIds ?? []);
			const ranked = items.filter(item => !inChatFolder(item.path, home)).map((item, index) => ({ id: item.workspaceId, time: workspaceRecency(item, byId, archived), index }))
				.sort((a, b) => b.time - a.time || a.index - b.index);
			if (ranked.length < 2) return "";
			const list = '[class*="_list"]:has(>[class*="_groupSection"])';
			return `${list}{display:flex;flex-direction:column;gap:4px}${list}>*{flex:none}${list}>[class*="_groupSection"]{order:100000;margin-top:0!important}`
				+ ranked.map((workspace, index) => `${list}>[class*="_groupSection"]:has(>*>[data-row-key="workspace:${safe(workspace.id)}"],>[data-row-key="workspace:${safe(workspace.id)}"]){order:${index}}`).join("");
		}
		function readNativeView() {
			try { const view = JSON.parse(localStorage.getItem(NATIVE_VIEW_KEY) ?? "null"); return { orderBy: view?.orderBy ?? "updated", groupBy: view?.groupBy ?? "workspace" }; }
			catch { return { orderBy: "updated", groupBy: "workspace" }; }
		}
		function readChatView() {
			try { const view = JSON.parse(localStorage.getItem(CHAT_VIEW_KEY) ?? "null");
				return { orderBy: view?.orderBy === "name" ? "name" : "updated", archivedFilter: ["show", "only"].includes(view?.archivedFilter) ? view.archivedFilter : "default" }; }
			catch { return { orderBy: "updated", archivedFilter: "default" }; }
		}
		function writeChatView(view) { try { localStorage.setItem(CHAT_VIEW_KEY, JSON.stringify(view)); } catch { /* per-browser convenience only */ } }
		function readFlag(key) { try { return localStorage.getItem(key) === "1"; } catch { return false; } }
		function writeFlag(key, value) { try { localStorage.setItem(key, value ? "1" : "0"); } catch { /* per-browser convenience only */ } }
		const SIDEBAR_MOTION_ID = "dsh-enhanced-sidebar-collapse";
		function sidebarMotion(list) {
			return list.getAnimations?.().find(animation => animation.id === SIDEBAR_MOTION_ID);
		}
		function setSidebarListCollapsed(list, marker, attribute, collapsed) {
			const oldValue = marker.getAttribute(attribute), value = String(collapsed);
			if (oldValue === value) return;
			const animate = oldValue !== null && typeof list.animate === "function"
				&& !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
			const from = animate ? list.getBoundingClientRect().height : 0;
			sidebarMotion(list)?.cancel();
			marker.setAttribute(attribute, value);
			if (!animate) return;
			const to = list.getBoundingClientRect().height;
			if (from === to) return;
			const easing = getComputedStyle(list).getPropertyValue("--ds-ease-in-out").trim() || "ease-in-out";
			const keyframes = [from, to].map(height => ({
				blockSize: height + "px", flexGrow: 0, overflow: "clip", visibility: "visible"
			}));
			list.animate(keyframes, { duration: 180, easing, fill: "backwards" }).id = SIDEBAR_MOTION_ID;
		}
		function workspacesHeader() {
			return [...document.querySelectorAll('[class*="_sectionHeader"]')].find(candidate => [...(candidate.parentElement?.children ?? [])].some(child => child.matches('[class*="_listArea"]')));
		}
		/** Keep the Workspaces collapse toggle's seat first in the native header; false while there is none. */
		function placeWorkspacesToggle(seat) {
			if (seat.isConnected && seat.parentElement?.matches('[class*="_sectionHeader"]') && seat.parentElement.firstElementChild === seat) return true;
			const header = workspacesHeader();
			if (!header) return false;
			header.insertBefore(seat, header.firstElementChild);
			return true;
		}
		/** CSS that keeps the Chat workspace and its conversations out of the Workspaces list (grouped, tree and flat views). */
		function chatHiddenCss(workspaceId, sessionIds) {
			if (!workspaceId) return "";
			const safe = id => String(id).replace(/["\\]/g, "");
			const rows = [`[data-row-key="workspace:${safe(workspaceId)}"]`, `[data-row-key="overflow:${safe(workspaceId)}"]`, ...sessionIds.map(id => `[data-row-key="session:${safe(id)}"]`)];
			return `[class*="_groupSection"]:has(>*>[data-row-key="workspace:${safe(workspaceId)}"]),[class*="_groupSection"]:has(>[data-row-key="workspace:${safe(workspaceId)}"]),${rows.join(",")}{display:none!important}`;
		}
		/** Keep the Chat section's container just above the Workspaces header; false while there is none. */
		function placeChatSection(container) {
			const next = container.nextElementSibling;
			if (container.isConnected && next?.matches('[class*="_sectionHeader"]')) return true;
			const header = workspacesHeader();
			if (!header) return false;
			header.parentElement.insertBefore(container, header);
			return true;
		}
		function readLastWork() { try { return localStorage.getItem(LAST_WORK_KEY); } catch { return null; } }
		function rememberWork(workspaceId) { try { if (workspaceId && readLastWork() !== workspaceId) localStorage.setItem(LAST_WORK_KEY, workspaceId); } catch { /* per-browser convenience only */ } }
		function workTarget(items, byId, home) {
			const work = items.filter(item => !inChatFolder(item.path, home));
			const remembered = readLastWork();
			if (remembered && work.some(item => item.workspaceId === remembered)) return remembered;
			let best, bestTime = -Infinity;
			for (const item of work) {
				let time = Date.parse(item.createdAt) || 0;
				for (const id of item.sessionIds ?? []) time = Math.max(time, byId?.[id]?.updatedAt ?? 0);
				if (best === undefined || time > bestTime) { best = item.workspaceId; bestTime = time; }
			}
			return best;
		}
		/** A mode/folder change moves one new-session draft, never an existing conversation. */
		function createDraftNavigation(scope) {
			let busy = false, disposed = false;
			const listeners = new Set();
			const state = { subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }, getSnapshot: () => busy };
			const publish = value => { busy = value; for (const listener of listeners) listener(); };
			const inputFor = binding => scope.conversation.input.for(binding.ctx);
			const editable = input => ["plain", "claimed"].includes(input.state.getSnapshot().phase);
			const occupied = input => !!input.state.getSnapshot().draft || input.state.getSnapshot().attachmentIds.length > 0;
			const projection = (binding, key) => binding.session.projections.faceOf(key).getSnapshot();
			const sameModel = (a, b) => a?.provider === b?.provider && a?.model === b?.model && a?.reasoningEffort === b?.reasoningEffort;
			async function move(sourceId, workspaceId) {
				if (disposed || busy || !workspaceId) return false;
				if (sourceId === undefined) { scope.uiWorkspace.startSession(workspaceId); return true; }
				publish(true);
				const navigation = scope.layout.beginNavigation();
				const current = () => !disposed && !navigation.aborted && scope.uiWorkspace.selection.getSnapshot().sessionId === sourceId;
				try {
					return await scope.sessions.using(sourceId, { source: "workspaceOperation" }, async source => {
						const from = inputFor(source.binding);
						const check = () => {
							if (!current()) return false;
							if (!source.binding.session.getSnapshot().blank || !editable(from)) throw new Error("Finish sending the current prompt before switching conversation type or workspace.");
							return true;
						};
						if (!check()) return false;
						const agentPreset = projection(source.binding, "agentPreset");
						const options = typeof agentPreset === "string" ? { agentPreset } : {};
						const targetId = await scope.uiWorkspace.connectWorkspace(workspaceId, options);
						async function adopt(id, fresh = false) {
							if (!check() || id === sourceId) return false;
							// Hold the composer facet before selecting the destination. The main view
							// takes over that reference below, with the draft and controls already ready.
							return scope.sessions.using(id, { source: "workspaceOperation", facets: { conversation: true } }, async target => {
								if (!check()) return false;
								const to = inputFor(target.binding);
								if (!target.binding.session.getSnapshot().blank || !editable(to) || occupied(to)) {
									// A reusable blank can hold somebody else's unsent prompt. Leave it alone.
									if (fresh) throw new Error("The destination draft is already in use. Please try again.");
									return adopt(await scope.sessions.create({ workspaceId, ...options }), true);
								}
								const directory = scope.modelDirectories.directoryFor(sourceId);
								const modelState = directory.store.getSnapshot();
								if (modelState.status === "selecting") throw new Error("Wait for the model selection to finish before switching.");
								const model = modelState.current ?? projection(source.binding, "modelSelection")?.next ?? projection(source.binding, "modelSelection")?.lastUsed;
								if (model) {
									const result = await scope.modelDirectories.directoryFor(id).select(model);
									if (!result.ok) throw new Error(result.error.message);
								}
								if (!check()) return false;
								const latestModel = directory.store.getSnapshot();
								const latest = latestModel.current ?? projection(source.binding, "modelSelection")?.next ?? projection(source.binding, "modelSelection")?.lastUsed;
								if (latestModel.status === "selecting" || !sameModel(latest, model) || projection(source.binding, "agentPreset") !== agentPreset) throw new Error("Your session settings changed while switching. Your original prompt has been kept; please try again.");
								if (!target.binding.session.getSnapshot().blank || !editable(to) || occupied(to)) throw new Error("The destination draft changed while switching. Your original prompt has been kept.");
								// Use the same semantic document and attachment rebinding as DSH's native
								// workspace switch: plain text alone would discard quotes and @ references.
								const draft = from.draftSnapshot;
								if (!draft || typeof draft.text !== "string") throw new Error("This DSH version cannot transfer the draft safely.");
								const attachments = [...from.state.getSnapshot().attachmentIds];
								if (!to.addAttachments(attachments)) throw new Error("The destination cannot accept the draft yet.");
								try {
									scope.conversation.rebindDraftFiles(id, attachments, true);
									to.setDraft(draft);
									scope.uiWorkspace.openSession(id);
								} catch (error) {
									to.setDraft("");
									for (const attachment of attachments) to.removeAttachment(attachment);
									scope.conversation.rebindDraftFiles(sourceId, attachments, true);
									throw error;
								}
								from.setDraft("");
								for (const attachment of attachments) from.removeAttachment(attachment);
								return true;
							});
						}
						return adopt(targetId);
					});
				} finally { publish(false); }
			}
			return { state, move, dispose() { disposed = true; listeners.clear(); } };
		}
		function registerChatWork(scope) {
			const chatHome = createChatHomeStore();
			const navigation = createDraftNavigation(scope);
			scope.effect(() => () => navigation.dispose(), "dsh-enhanced new-session navigation");
			const workspaceStore = boundStore(scope.workspaces?.list), sessionStore = boundStore(scope.sessions?.list);
			const useStore = store => react.useSyncExternalStore(store.subscribe, store.getSnapshot);
			const changeWorkspace = (sessionId, workspaceId) => navigation.move(sessionId, workspaceId).catch(error => {
				const binding = scope.sessions.binding(sessionId);
				if (binding) scope.conversation.input.for(binding.ctx).notify("error", error.message);
				else console.warn("dsh-enhanced: could not switch new-session workspace", error);
			});
			/** Keep DSH's native searchable picker and its in-page Add workspace flow, and route picks
			 * through the draft-preserving move. The picker reads its folder list from DSH's own store
			 * (`useWorkspaces`) and DSH refuses a second copy of that prop (a SlotAssemblyError that
			 * blanks the whole page), so the list cannot be filtered here. Picking the internal Chat
			 * folder, or a folder inside it, switches to Chat instead. */
			function chatTarget(workspaceId, home) {
				const items = workspaceStore.getSnapshot()?.items ?? [];
				const picked = items.find(item => item.workspaceId === workspaceId);
				if (!home || !picked || !inChatFolder(picked.path, home)) return workspaceId;
				return (items.find(item => item.path === home) ?? picked).workspaceId;
			}
			function WorkspacesPicker({ renderFactorySlot, open, anchorRef, selectedId, onClose }) {
				const home = useStore(chatHome);
				const selection = useStore(selectionStore);
				const busy = useStore(navigation.state);
				react.useEffect(() => { if (busy && open) onClose(); }, [busy, open, onClose]);
				return renderFactorySlot("workspace.picker", { open: open && !busy, anchorRef, selectedId, onClose,
					onPick: workspaceId => { onClose(); void changeWorkspace(selection?.sessionId, chatTarget(workspaceId, home)); } });
			}
			function useChatState(sessionId) {
				const home = useStore(chatHome);
				const workspaces = useStore(workspaceStore);
				const sessions = useStore(sessionStore);
				const items = workspaces?.phase === "ready" ? workspaces.items ?? [] : [];
				const chatWorkspace = items.find(item => inChatFolder(item.path, home));
				const isChat = sessionId !== undefined && inChatFolder(sessions?.byId?.[sessionId]?.cwd, home);
				const workspaceOf = sessionId === undefined ? undefined : items.find(item => item.sessionIds?.includes(sessionId))?.workspaceId;
				react.useEffect(() => { if (home && !isChat && workspaceOf) rememberWork(workspaceOf); }, [home, isChat, workspaceOf]);
				return { home, items, byId: sessions?.byId, projections: sessions?.projectionsBySession, archived: workspaces?.archivedSessionIds, pinned: workspaces?.pinnedSessionIds, chatWorkspace, isChat };
			}
			const start = workspaceId => { if (workspaceId) scope.uiWorkspace?.startSession(workspaceId); };
			function ChatWorkSwitch({ sessionId, t }) {
				const { home, items, byId, chatWorkspace, isChat } = useChatState(sessionId);
				const busy = useStore(navigation.state);
				const [pendingMode, setPendingMode] = react.useState(null);
				if ((!useFeature("chatSwitcher") && !isChat) || !home || !chatWorkspace) return null;
				const work = workTarget(items, byId, home);
				const mode = isChat ? "chat" : "work";
				const select = async (nextMode, workspaceId) => {
					if (navigation.state.getSnapshot() || mode === nextMode || !workspaceId) return;
					setPendingMode(nextMode);
					try { await changeWorkspace(sessionId, workspaceId); }
					finally { setPendingMode(null); }
				};
				return React.createElement("div", { "data-dshe-chat-switch": "", "data-mode": mode, "data-thumb": pendingMode ?? mode, role: "group", "aria-label": t("mode"), "aria-busy": busy },
					React.createElement("button", { type: "button", "aria-pressed": isChat, "aria-disabled": busy || undefined, title: t("chatHint"), onClick: () => select("chat", chatWorkspace.workspaceId) },
						React.createElement(ChatGlyph, { size: 13 }), t("chat")),
					React.createElement("button", { type: "button", "aria-pressed": !isChat, "aria-disabled": busy || undefined, disabled: isChat && !work, title: isChat && !work ? t("noWork") : t("workHint"), onClick: () => select("work", work) },
						React.createElement(IconFolderCloseRegular, { size: 13 }), t("work")));
			}
			function ChatBadge({ sessionId, t }) {
				const { isChat } = useChatState(sessionId);
				const [seat, setSeat] = react.useState(null);
				const findSeat = react.useCallback(marker => {
					if (!marker) return;
					const tools = marker.closest('[data-slot="conversation.input.left"]')?.parentElement;
					setSeat(tools?.querySelector(COMPOSER_PERMISSION_SLOT) ?? null);
				}, []);
				const badge = React.createElement("span", { "data-dshe-chat-badge": "", "data-mode": isChat ? "chat" : "work", inert: !isChat,
					title: t("badgeHint"), "aria-label": t("badgeHint"), tabIndex: isChat ? 0 : undefined },
					React.createElement(ChatGlyph, { size: 16 }), React.createElement("span", { "data-dshe-chat-badge-label": "" }, t("badge")));
				return React.createElement(React.Fragment, null,
					React.createElement("span", { ref: findSeat, hidden: true }),
					seat?.isConnected ? createPortal(badge, seat) : badge);
			}
			const selectionStore = boundStore(scope.uiWorkspace?.selection);
			/** A style element owned by one effect: replaced when its text changes, removed on unmount. */
			function useStyle(name, text) {
				react.useEffect(() => {
					if (!text || typeof document === "undefined") return;
					const style = document.createElement("style");
					style.setAttribute("data-plugin-css", "dsh-enhanced/" + name + ".css");
					style.textContent = text;
					document.head.appendChild(style);
					return () => style.remove();
				}, [text]);
			}
			/**
			 * One Chats row with the same actions as a Workspaces session row: a "..."
			 * menu (pin, rename, fork, archive, copy ID, delete to the Recycle Bin) and
			 * archive/pin buttons on hover. DSH owns those menu slots under its own
			 * Workspaces list, so the actions call the same services directly.
			 */
			function ChatRow({ session, current, now, pinned, statuses, act, t }) {
				const [menuOpen, setMenuOpen] = react.useState(false);
				const title = session.blank ? t("newChat") : session.title?.trim() || t("untitled");
				const archived = session.archived;
				const items = [
					...(archived ? [] : [{ id: pinned ? "unpin" : "pin", label: t(pinned ? "unpin" : "pin"), icon: React.createElement(IconPinOutlineRegular, {}) }]),
					{ id: "rename", label: t("rename"), icon: React.createElement(IconEditOutlineRegular, {}) },
					{ id: "fork", label: t("fork"), icon: React.createElement(IconBranchOutlineRegular, {}) },
					{ id: archived ? "unarchive" : "archive", label: t(archived ? "unarchive" : "archive"), icon: React.createElement(archived ? IconUnarchiveOutlineRegular : IconArchiveOutlineRegular, {}) },
					{ id: "copy-id", label: t("copyId"), icon: React.createElement(IconCopyOutlineRegular, {}) },
					...(openBinDelete ? [{ type: "separator", id: "delete-separator" }, { id: "delete", label: t("deleteChat"), icon: React.createElement(IconTrashOutlineRegular, {}), danger: true }] : [])
				];
				const hover = (id, label, icon) => React.createElement("button", { type: "button", "aria-label": label, title: label, onClick: () => act(id, session) }, React.createElement(icon, {}));
				return React.createElement("div", { role: "listitem", "data-dshe-chat-row": "", "data-session-id": session.id, "aria-current": session.id === current,
					...(archived ? { "data-archived": "" } : {}), ...(menuOpen ? { "data-menu-open": "" } : {}) },
					React.createElement("button", { type: "button", "data-dshe-chat-open": "", title, onClick: () => scope.uiWorkspace?.openSession(session.id) },
						React.createElement("span", { "data-dshe-chat-status": "", title: statuses.map(status => status.label).filter(Boolean).join(" · ") || undefined },
							statuses[0].state !== "idle" && !(archived && statuses[0].state === "done") ? React.createElement(StateDot, { state: statuses[0].state }) : null,
							...statuses.filter(status => status.label).map(status => React.createElement("span", { key: status.label, "data-dshe-visually-hidden": "" }, status.label))),
						React.createElement("span", null, title),
						pinned && !archived ? React.createElement("span", { "data-dshe-chat-pin": "", "aria-label": t("pinned") }, React.createElement(IconPinFillRegular, { size: 12 })) : null,
						React.createElement("span", null, session.blank ? "" : statuses[0].trailing ?? shortAge(session.updatedAt, now, t))),
					session.blank ? null : React.createElement("span", { "data-dshe-chat-actions": "", onClick: event => event.stopPropagation() },
						React.createElement(Menu, { open: menuOpen, onClose: () => setMenuOpen(false), portal: true, closeOnPointerLeave: true, items,
							onSelect: id => { setMenuOpen(false); act(id, session); },
							anchor: React.createElement("button", { type: "button", "aria-label": t("actions", { name: title }), title: t("actions", { name: title }), "aria-haspopup": "menu", "aria-expanded": menuOpen, onClick: () => setMenuOpen(value => !value) },
								React.createElement(IconEllipsisOutlineRegular, {})) }),
						archived ? hover("unarchive", t("unarchive"), IconUnarchiveOutlineRegular) : hover("archive", t("archive"), IconArchiveOutlineRegular),
						archived ? null : hover(pinned ? "unpin" : "pin", t(pinned ? "unpin" : "pin"), pinned ? IconPinFillRegular : IconPinOutlineRegular)));
			}
			/** The rename and stop-and-archive dialogs for Chats rows, in DSH's own Modal. */
			function ChatDialog({ dialog, close, t }) {
				const [value, setValue] = react.useState(dialog.kind === "rename" ? dialog.title : "");
				const [busy, setBusy] = react.useState(false);
				const [error, setError] = react.useState("");
				const run = async work => {
					setBusy(true); setError("");
					try { await work(); close(); } catch (reason) { setError(t("failed", { reason: reason?.message ?? String(reason) })); } finally { setBusy(false); }
				};
				const rename = () => run(async () => {
					const result = await scope.sessions.using(dialog.sessionId, { source: "workspaceOperation" }, reference => reference.binding.session.rename(value.trim()));
					if (result && result.ok === false) throw new Error(result.error?.message ?? "rename failed");
				});
				const stopAndArchive = () => run(() => scope.uiWorkspace.archiveSession(dialog.sessionId, { stopActivity: true }));
				const renaming = dialog.kind === "rename";
				return React.createElement(Modal, { open: true, onClose: () => { if (!busy) close(); }, closeLabel: t("close"),
					title: t(renaming ? "renameTitle" : "archiveActiveTitle"), description: renaming ? undefined : t("archiveActiveDesc"),
					footer: React.createElement(React.Fragment, null,
						React.createElement(Button, { variant: "outline", disabled: busy, onClick: close }, t("cancel")),
						React.createElement(Button, { variant: "outline", disabled: busy || (renaming && !value.trim()), onClick: renaming ? rename : stopAndArchive }, t(renaming ? "save" : "archiveConfirm"))) },
					renaming ? React.createElement("input", { type: "text", value, autoFocus: true, "aria-label": t("renameTitle"), "data-dshe-chat-rename": "", maxLength: 200,
						onChange: event => setValue(event.target.value), onKeyDown: event => { if (event.key === "Enter" && value.trim() && !busy) rename(); } })
						: React.createElement("strong", { style: { overflowWrap: "anywhere" } }, dialog.title),
					error ? React.createElement("p", { role: "alert", style: binStyle.error }, error) : null);
			}
			/**
			 * The sidebar additions, mounted from the sidebar footer and portalled into
			 * the native sidebar: the Chat section above Workspaces (search, order and
			 * archived filter like Workspaces), a collapse toggle in the Workspaces
			 * header, and workspaces ordered by their latest conversation in "Last updated".
			 */
			function SidebarSections({ wide, useSessionStatus, t }) {
				const { home, items, byId, projections, archived, pinned, chatWorkspace } = useChatState(undefined);
				// DSH's live per-session status (running, waiting, unread completion), as Workspaces rows use it.
				const statusMap = typeof useSessionStatus === "function" ? useSessionStatus(snapshot => snapshot) : undefined;
				const current = useStore(selectionStore)?.sessionId;
				const enabled = useFeature("chatSidebar"), recency = useFeature("workspaceRecency");
				const [nodes] = react.useState(() => {
					if (typeof document === "undefined") return null;
					const section = document.createElement("div"), seat = document.createElement("span");
					section.setAttribute("data-dshe-chat-section", "");
					seat.setAttribute("data-dshe-ws-toggle-seat", "");
					return { section, seat };
				});
				const [placed, setPlaced] = react.useState({ section: false, seat: false, workspaceList: null });
				const chatList = react.useRef(null);
				const [nativeView, setNativeView] = react.useState(readNativeView);
				const [collapsed, setCollapsed] = react.useState(() => readFlag(CHAT_COLLAPSED_KEY));
				const [workspacesCollapsed, setWorkspacesCollapsed] = react.useState(() => readFlag(WORKSPACES_COLLAPSED_KEY));
				const [view, setView] = react.useState(readChatView);
				const [query, setQuery] = react.useState(null);
				const [menuOpen, setMenuOpen] = react.useState(false);
				const [limit, setLimit] = react.useState(CHAT_ROWS);
				const [dialog, setDialog] = react.useState(null);
				const ready = enabled && !!home && !!chatWorkspace;
				const searching = query !== null;
				const listCollapsed = collapsed && !searching;
				const workspaceListCollapsed = workspacesCollapsed && !placed.searching;
				react.useEffect(() => {
					if (!nodes || !enabled) return;
					let frame = 0;
					const schedule = () => { if (!frame) frame = setTimeout(place, 16); };
					const observer = new MutationObserver(schedule);
					const place = () => {
						frame = 0;
						const section = placeChatSection(nodes.section), seat = placeWorkspacesToggle(nodes.seat);
						const workspaceList = seat ? nodes.seat.parentElement?.parentElement?.querySelector(":scope > [data-sidebar-list-area]") : null;
						const header = seat && nodes.seat.parentElement;
						const searching = !!header && !!header.querySelector('[class*="_searchExpanded"]');
						setPlaced(value => value.section === section && value.seat === seat && value.workspaceList === workspaceList && value.searching === searching
							? value : { section, seat, workspaceList, searching });
						// Follow the header and its ancestors for search, replacement and
						// remount. Streamed conversation children are outside this scope.
						observer.disconnect();
						if (header) {
							observer.observe(header, { childList: true, subtree: true, attributeFilter: ["class"] });
							for (let parent = header.parentElement; parent; parent = parent.parentElement) observer.observe(parent, { childList: true });
						} else observer.observe(document.body, { childList: true, subtree: true });
						const next = readNativeView();
						setNativeView(value => value.orderBy === next.orderBy && value.groupBy === next.groupBy ? value : next);
					};
					place();
					// The native options menu is portaled. Re-read the saved choice
					// after selection, including keyboard clicks, and on cross-tab changes.
					const storage = event => { if (event.key === NATIVE_VIEW_KEY) schedule(); };
					window.addEventListener("storage", storage);
					// The native "Workspaces" label also toggles the section.
					const onClick = event => {
						const label = event.target?.closest?.('[class*="_sectionLabel"]');
						if (event.target?.closest?.('[role^="menuitem"],[role="menu"]')) schedule();
						if (label && label.parentElement === nodes.seat.parentElement && !label.parentElement.querySelector('[class*="_searchExpanded"]')) setWorkspacesCollapsed(value => { writeFlag(WORKSPACES_COLLAPSED_KEY, !value); return !value; });
					};
					document.addEventListener("click", onClick, true);
					// The native search shortcut focuses without scrolling. Reveal the
					// toolbar if the shared viewport has scrolled it out of view.
					const onFocus = event => {
						const header = nodes.seat.parentElement;
						if (!event.target?.matches?.("input") || !header?.contains(event.target)) return;
						const viewport = header.closest("[data-sidebar-scrollport]");
						if (!viewport) return;
						const bounds = header.getBoundingClientRect(), visible = viewport.getBoundingClientRect();
						if (bounds.top < visible.top || bounds.bottom > visible.bottom) viewport.scrollTop += bounds.top - visible.top;
					};
					document.addEventListener("focusin", onFocus);
					// "Last updated" is an automatic order: workspaces and conversations cannot be dragged
					// (DSH would switch to "Manual"); choose "Manual" to arrange them by hand.
					const onDragStart = event => {
						if (features.workspaceRecency !== false && event.target?.closest?.('[data-row-key^="workspace:"],[data-row-key^="session:"]') && readNativeView().orderBy === "updated") { event.preventDefault(); event.stopPropagation(); }
					};
					document.addEventListener("dragstart", onDragStart, true);
					return () => { observer.disconnect(); window.removeEventListener("storage", storage); document.removeEventListener("click", onClick, true); document.removeEventListener("focusin", onFocus); document.removeEventListener("dragstart", onDragStart, true); clearTimeout(frame); nodes.section.remove(); nodes.seat.remove(); };
				}, [nodes, enabled]);
				react.useLayoutEffect(() => {
					const list = placed.workspaceList, root = list?.parentElement;
					if (!enabled || !root) return;
					return () => { sidebarMotion(list)?.cancel(); root.removeAttribute("data-dshe-ws-collapsed"); };
				}, [placed.workspaceList, enabled]);
				react.useLayoutEffect(() => {
					const list = placed.workspaceList;
					if (enabled && list?.parentElement) setSidebarListCollapsed(list, list.parentElement, "data-dshe-ws-collapsed", workspaceListCollapsed);
				}, [placed.workspaceList, workspaceListCollapsed, enabled]);
				react.useLayoutEffect(() => {
					if (chatList.current) setSidebarListCollapsed(chatList.current, chatList.current, "data-collapsed", listCollapsed);
				}, [placed.section, ready, wide, listCollapsed]);
				useStyle("chat-hidden", ready ? chatHiddenCss(chatWorkspace.workspaceId, Object.entries(byId ?? {}).filter(([, session]) => inChatFolder(session?.cwd, home)).map(([id]) => id)) : "");
				useStyle("workspace-order", enabled && recency && home ? workspaceOrderCss(items, byId, home, nativeView, archived) : "");
				// In Workspace Tree, DSH highlights the folders above the open conversation's
				// workspace. A chat belongs to none of them, so nothing is highlighted then.
				useStyle("chat-current", ready && inChatFolder(byId?.[current]?.cwd, home) ? CHAT_CURRENT_CSS : "");
				if (!enabled || !nodes || wide === false) return null;
				const toggleWorkspaces = () => setWorkspacesCollapsed(value => { writeFlag(WORKSPACES_COLLAPSED_KEY, !value); return !value; });
				const seat = placed.seat ? createPortal(React.createElement("button", { type: "button", "data-dshe-ws-toggle": "", "aria-expanded": !workspaceListCollapsed, disabled: placed.searching,
					"aria-label": t(workspaceListCollapsed ? "expandWorkspaces" : "collapseWorkspaces"), title: t(workspaceListCollapsed ? "expandWorkspaces" : "collapseWorkspaces"), onClick: toggleWorkspaces },
					React.createElement(IconChevronDownOutlineRegular, { size: 12 })), nodes.seat) : null;
				if (!placed.section || !ready) return seat;
				const toggle = () => setCollapsed(value => { writeFlag(CHAT_COLLAPSED_KEY, !value); return !value; });
				const pickView = id => {
					const next = id === "updated" || id === "name" ? { ...view, orderBy: id } : { ...view, archivedFilter: { "hide-archived": "default", "show-archived": "show", "only-archived": "only" }[id] ?? view.archivedFilter };
					setView(next); writeChatView(next); setMenuOpen(false);
				};
				const rows = chatRows(byId, home, current, archived, { ...view, query: query ?? "", pinnedIds: pinned });
				const pinnedSet = new Set(pinned ?? []);
				const failed = (what, reason) => console.warn("dsh-enhanced: chat " + what + " failed:", reason);
				const act = (id, session) => {
					const title = session.title?.trim() || t("untitled");
					const ui = scope.uiWorkspace;
					if (id === "pin") ui?.pinSession(session.id).catch(reason => failed("pin", reason));
					else if (id === "unpin") ui?.unpinSession(session.id).catch(reason => failed("unpin", reason));
					else if (id === "unarchive") ui?.unarchiveSession(session.id).catch(reason => failed("unarchive", reason));
					else if (id === "archive") ui?.archiveSession(session.id).catch(reason => {
						// A chat with running work: ask before stopping it, as Workspaces does.
						if (reason?.name === "WorkspaceArchiveError" && reason.rpcError?.code === "workspace/session-active") setDialog({ kind: "archive", sessionId: session.id, title });
						else failed("archive", reason);
					});
					else if (id === "rename") setDialog({ kind: "rename", sessionId: session.id, title: session.title?.trim() ?? "" });
					else if (id === "fork") ui?.forkSession(session.id, undefined, { allowMigration: false }).catch(reason => failed("fork", reason));
					else if (id === "copy-id") navigator.clipboard?.writeText(session.id).catch(reason => failed("copy", reason));
					else if (id === "delete") openBinDelete?.({ sessionId: session.id, displayTitle: title });
				};
				const now = Date.now();
				const shown = searching ? rows : rows.slice(0, limit);
				const closeSearch = () => setQuery(null);
				const head = React.createElement("div", { "data-dshe-chat-head": "" },
					searching
						? React.createElement("label", { "data-dshe-chat-search": "" },
							React.createElement(IconSearchOutlineRegular, { size: 14 }),
							React.createElement("input", { type: "text", enterKeyHint: "search", value: query, autoFocus: true, placeholder: t("search"), "aria-label": t("search"),
								onChange: event => setQuery(event.target.value), onKeyDown: event => { if (event.key === "Escape") closeSearch(); } }),
							React.createElement("button", { type: "button", "data-dshe-chat-icon": "", "aria-label": t("clear"), title: t("clear"), onClick: closeSearch }, React.createElement(IconCloseFillRegular, { size: 14 })))
						: React.createElement("button", { type: "button", "data-dshe-chat-toggle": "", "aria-expanded": !collapsed, "aria-label": t(collapsed ? "expand" : "collapse"), onClick: toggle },
							React.createElement(IconChevronDownOutlineRegular, { size: 12 }), React.createElement("span", null, t("chats"))),
					searching ? null : React.createElement("button", { type: "button", "data-dshe-chat-icon": "", "aria-label": t("search"), title: t("search"), onClick: () => { setQuery(""); setCollapsed(false); } },
						React.createElement(IconSearchOutlineRegular, { size: 14 })),
					React.createElement(Menu, { open: menuOpen, onClose: () => setMenuOpen(false), portal: true, dense: true, align: "end",
						items: [
							{ type: "label", id: "order-by", text: t("orderBy") },
							{ id: "updated", label: t("orderUpdated"), icon: React.createElement(IconClockOutlineRegular, {}) },
							{ id: "name", label: t("orderName"), icon: React.createElement(NameGlyph, {}) },
							{ type: "separator", id: "filter-separator" },
							{ type: "label", id: "filter-by", text: t("filterBy") },
							{ id: "hide-archived", label: t("hideArchived"), icon: React.createElement(IconQueueOutlineRegular, {}) },
							{ id: "show-archived", label: t("showArchived"), icon: React.createElement(IconArchiveOffOutlineRegular, {}) },
							{ id: "only-archived", label: t("onlyArchived"), icon: React.createElement(IconArchiveCheckOutlineRegular, {}) }],
						selectedIds: [view.orderBy, { default: "hide-archived", show: "show-archived", only: "only-archived" }[view.archivedFilter]],
						onSelect: pickView,
						anchor: React.createElement("button", { type: "button", "data-dshe-chat-icon": "", "aria-label": t("viewOptions"), title: t("viewOptions"), "aria-haspopup": "menu", "aria-expanded": menuOpen, onClick: () => setMenuOpen(value => !value) },
							React.createElement(IconSlidersTwoOutlineRegular, { size: 16 }))}),
					React.createElement("button", { type: "button", "data-dshe-chat-icon": "", "data-dshe-chat-new": "", "aria-label": t("newChat"), title: t("newChat"), onClick: () => start(chatWorkspace.workspaceId) },
						React.createElement(ChatGlyph, { size: 16 })));
				const list = React.createElement("div", { ref: chatList, "data-dshe-chat-list": "",
					inert: listCollapsed, role: "list", "aria-label": t("chats") },
					shown.length === 0 ? React.createElement("div", { "data-dshe-chat-empty": "" }, t(searching ? "noMatches" : "empty")) : null,
					...shown.map(session => React.createElement(ChatRow, { key: session.id, session, current, now, pinned: pinnedSet.has(session.id), act, t,
						statuses: chatStatuses(session, statusMap?.get?.(session.id), runningSubagentCount(projections, byId, session.id, statusMap), t) })),
					!searching && rows.length > CHAT_ROWS ? React.createElement("button", { type: "button", "data-dshe-chat-more": "", onClick: () => setLimit(value => rows.length > value ? value + 10 : CHAT_ROWS) },
						t(rows.length > limit ? "more" : "fewer")) : null);
				return React.createElement(React.Fragment, null, seat, createPortal(React.createElement(React.Fragment, null, head, list), nodes.section),
					dialog ? React.createElement(ChatDialog, { key: dialog.kind + dialog.sessionId, dialog, close: () => setDialog(null), t }) : null);
			}
			scope.effect(() => scope.locale.register(CHAT_NS, { en: chatEn, zh: chatZh }), "dsh-enhanced chat locale");
			scope.effect(() => {
				if (typeof document === "undefined" || !document.head) return;
				const style = document.createElement("style");
				style.setAttribute("data-plugin-css", "dsh-enhanced/chat.css");
				style.textContent = CHAT_CSS;
				document.head.appendChild(style);
				return () => style.remove();
			}, "dsh-enhanced chat styles");
			scope.slots.inject("conversation.hero.options", () => scope.slots.register({ name: "conversation.hero.options", id: "dsh-enhanced.chat-work", order: -10, locale: CHAT_NS }, ChatWorkSwitch));
			scope.slots.inject("conversation.hero.workspace", () => scope.slots.register({ name: "conversation.hero.workspace", priority: -100 }, WorkspacesPicker));
			scope.slots.inject("conversation.input.left", () => scope.slots.register({ name: "conversation.input.left", id: "dsh-enhanced.chat-badge", order: -10, locale: CHAT_NS }, ChatBadge));
			scope.slots.inject("sidebar.footer.action", () => scope.slots.register({ name: "sidebar.footer.action", id: "dsh-enhanced.chat-section", order: -100, locale: CHAT_NS }, SidebarSections));
		}

		// A short tone made in the browser: rising when an agent finished, falling when it failed.
		const CHIME_NOTES = {
			chime: { completed: [[659.25, 0], [987.77, .13]], failed: [[440, 0], [329.63, .17]] },
			bell: { completed: [[1046.5, 0], [1318.51, .1], [1567.98, .2]], failed: [[783.99, 0], [523.25, .2]] },
			soft: { completed: [[392, 0], [523.25, .2]], failed: [[329.63, 0], [261.63, .24]] }
		};
		const CHIME_GAIN = { quiet: .05, normal: .14, loud: .32 };
		function createChime(Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext) {
			let audio = null, idle;
			const open = () => audio ??= typeof Audio === "function" ? new Audio() : null;
			const rest = () => { clearTimeout(idle); idle = setTimeout(() => { audio?.suspend?.().catch?.(() => {}); }, 1500); };
			return {
				// Browsers allow sound only after a click or key press, so prepare it on the first one.
				unlock() { try { const ready = open()?.resume?.(); ready?.then?.(rest, () => {}); } catch { /* no audio device */ } },
				async play(kind, volume, tone = "chime") {
					try {
						const context = open();
						if (!context) return false;
						clearTimeout(idle);
						// A blocked resume can stay pending, so do not wait for it forever.
						if (context.state !== "running") await Promise.race([context.resume(), new Promise(done => setTimeout(done, 1000))]);
						if (context.state !== "running") return false;
						const start = context.currentTime + .02, peak = CHIME_GAIN[volume] ?? CHIME_GAIN.normal;
						for (const [frequency, delay] of (CHIME_NOTES[tone] ?? CHIME_NOTES.chime)[kind === "failed" ? "failed" : "completed"]) {
							const note = context.createOscillator(), gain = context.createGain(), at = start + delay;
							note.type = "sine"; note.frequency.value = frequency;
							gain.gain.setValueAtTime(0, at);
							gain.gain.linearRampToValueAtTime(peak, at + .012);
							gain.gain.exponentialRampToValueAtTime(.0001, at + .55);
							note.connect(gain).connect(context.destination);
							note.start(at); note.stop(at + .6);
						}
						rest();
						return true;
					} catch { return false; }
				},
				close() { clearTimeout(idle); audio?.close?.().catch?.(() => {}); audio = null; }
			};
		}
		const chime = createChime();
		const SOUND_CLAIM = "dsh-enhanced:last-sound";
		// Tabs of one browser share storage; the last one to claim a turn plays its sound.
		async function claimSound(id, storage, wait = 60) {
			const mine = JSON.stringify([id, Math.random()]);
			try {
				if (JSON.parse(storage.getItem(SOUND_CLAIM) ?? "[]")[0] === id) return false;
				storage.setItem(SOUND_CLAIM, mine);
				await new Promise(done => setTimeout(done, wait));
				return storage.getItem(SOUND_CLAIM) === mine;
			} catch { return true; }
		}
		/** Take a turn's sound without playing it: DSH is in front here, so no other tab should play either. */
		function muteSound(id, storage) {
			const take = () => { try { storage.setItem(SOUND_CLAIM, JSON.stringify([id, "seen"])); } catch { /* no storage to share */ } };
			take(); setTimeout(take, 30);
		}
		/** Watch chats stop running and play once the host confirms that the work is finished. */
		function watchCompletions(status, { settle = 1200, ask, play, claim, wants = () => true }) {
			const running = new Set(), timers = new Map();
			const check = async id => {
				timers.delete(id);
				let state;
				try { state = await ask(id); } catch { return; }
				if (!state?.finished || state.outcome === "stopped" || running.has(id)) return;
				if (!wants(state, id + ":" + state.turn)) return;
				if (await claim(id + ":" + state.turn)) await play(state.outcome);
			};
			const sync = () => {
				for (const [id, { running: active }] of status.getSnapshot()) {
					if (active === true) { running.add(id); clearTimeout(timers.get(id)); timers.delete(id); }
					// A goal or queued message starts the next turn at once, so give it a moment.
					else if (active === false && running.delete(id)) timers.set(id, setTimeout(check, settle, id));
				}
			};
			sync();
			const stop = status.subscribe(sync);
			return () => { stop(); for (const timer of timers.values()) clearTimeout(timer); };
		}
		function registerCompletionSound(ctx) {
			ctx.effect(() => watchFeature("completionSound", () => {
				const events = ["pointerdown", "keydown"], unlock = () => { for (const name of events) document.removeEventListener(name, unlock, true); chime.unlock(); };
				for (const name of events) document.addEventListener(name, unlock, true);
				const stop = watchCompletions(ctx.uiSession.sessionStatus, {
					ask: async id => {
						const response = await fetch("/dsh-enhanced/completion?session=" + encodeURIComponent(id), { cache: "no-store", credentials: "same-origin", headers: { "X-Dsh-Enhanced": "1" } });
						return response.ok ? response.json() : null;
					},
					play: outcome => chime.play(outcome, features.completionVolume, features.completionTone),
					wants: (state, turn) => {
						if (state.outcome === "failed" && features.completionErrors === false || state.seconds < features.completionAfter) return false;
						if (features.completionWhen !== "background" || document.visibilityState === "hidden" || !document.hasFocus()) return true;
						muteSound(turn, localStorage);
						return false;
					},
					claim: id => claimSound(id, localStorage)
				});
				return () => { stop(); for (const name of events) document.removeEventListener(name, unlock, true); };
			}), "dsh-enhanced completion sound");
		}

		// Undo and redo the files of one turn, below its reply.
		const UNDO_NS = "dsh-enhanced-undo";
		const undoEn = {
			undo: "Undo changes", redo: "Reapply changes", "files.one": "{n} file", "files.other": "{n} files", cancel: "Cancel", close: "Close", done: "Done",
			undoTitle: "Undo this turn’s file changes?", redoTitle: "Reapply this turn’s file changes?",
			undoDesc: "Selected files go back to how they were when the turn started, including changes you made during it. Commits and commands are not undone. You can reapply the changes later.",
			redoDesc: "Selected files go back to how they were when the turn ended.",
			"undo.edited": "restore", "undo.created": "delete", "undo.deleted": "bring back", "redo.edited": "change again", "redo.created": "create again", "redo.deleted": "delete again",
			unavailable_large: "too large to restore", unavailable_unlisted: "earlier version not saved", unavailable: "cannot be restored", more: "and {n} more files",
			working: "Changing files…", changed: "Changed since then, left as is: {files}", moved: "Folder moved or linked elsewhere, left as is: {files}", failed: "Could not be changed: {files}", error: "The change could not be completed.",
			separator: ", "
		};
		const undoZh = {
			undo: "撤销更改", redo: "重新应用更改", "files.one": "{n} 个文件", "files.other": "{n} 个文件", cancel: "取消", close: "关闭", done: "完成",
			undoTitle: "撤销本轮的文件更改？", redoTitle: "重新应用本轮的文件更改？",
			undoDesc: "所选文件将恢复到本轮开始时的状态，包括你在此期间所做的更改。提交和已运行的命令不会撤销。之后可以重新应用这些更改。",
			redoDesc: "所选文件将恢复到本轮结束时的状态。",
			"undo.edited": "恢复", "undo.created": "删除", "undo.deleted": "找回", "redo.edited": "再次更改", "redo.created": "再次创建", "redo.deleted": "再次删除",
			unavailable_large: "文件过大，无法恢复", unavailable_unlisted: "未保存之前的版本", unavailable: "无法恢复", more: "另有 {n} 个文件",
			working: "正在更改文件…", changed: "之后又有改动，保持不变：{files}", moved: "文件夹已移动或指向别处，保持不变：{files}", failed: "无法更改：{files}", error: "无法完成更改。",
			separator: "、"
		};
		const UNDO_CSS = `
.dshe-undo { display: flex; margin-top: 4px; }
.dshe-undo-files { list-style: none; margin: 0; padding: 0; max-height: min(40vh, 320px); overflow-y: auto; font-size: 13px; line-height: 20px; }
.dshe-undo-files label { display: flex; align-items: baseline; gap: 8px; padding: 6px 0; min-width: 0; }
.dshe-undo-files input { flex: none; accent-color: var(--dsw-alias-state-business-primary); transform: translateY(2px); }
.dshe-undo-files span:first-of-type { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; color: var(--dsw-alias-label-primary); }
.dshe-undo-files span:last-of-type { flex: none; max-width: 45%; color: var(--dsw-alias-label-tertiary); }
.dshe-undo-status { margin: 12px 0 0; font-size: 13px; line-height: 20px; overflow-wrap: anywhere; color: var(--dsw-alias-label-secondary); }
.dshe-undo-status[role="alert"] { color: var(--dsw-alias-state-error-primary); }`;
		const undoCleared = new Set();
		async function undoUsage() {
			const response = await fetch("/dsh-enhanced/undo?usage=1", { cache: "no-store", credentials: "same-origin", headers: { "X-Dsh-Enhanced": "1" } });
			const data = await response.json();
			if (!response.ok || !data.ok) throw Error(data.error);
			return data;
		}
		/** Undo records per chat, loaded once and again when a newer turn closes. */
		function createUndoStore(request, delay = 30) {
			const chats = new Map(), listeners = new Set();
			const publish = () => { for (const listener of listeners) listener(); };
			const chatOf = id => { let chat = chats.get(id); if (!chat) chats.set(id, chat = { turns: null, newest: -1, timer: null }); return chat; };
			const load = async id => {
				const chat = chatOf(id);
				chat.timer = null;
				try { const data = await request(id); chat.turns = new Map(data.turns.map(turn => [turn.turn, turn])); publish(); } catch { /* the button stays hidden */ }
			};
			return {
				subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
				get: (id, turn) => chats.get(id)?.turns?.get(turn),
				seen(id, turn) {
					const chat = chatOf(id);
					if (turn <= chat.newest) return;
					chat.newest = turn;
					chat.timer ??= setTimeout(load, delay, id);
				},
				forget() { for (const chat of chats.values()) chat.turns = null; publish(); },
				replace(id, record) { const chat = chatOf(id); chat.turns = new Map(chat.turns).set(record.turn, record); publish(); }
			};
		}
		async function undoRequest(id, body) {
			const response = await fetch("/dsh-enhanced/undo" + (body ? "" : "?session=" + encodeURIComponent(id)), { method: body ? "POST" : "GET", cache: "no-store", credentials: "same-origin",
				headers: { "X-Dsh-Enhanced": "1", ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify({ session: id, ...body }) } : {}) });
			const data = await response.json().catch(() => ({}));
			if (!response.ok || !data.ok) throw new Error(data.error);
			return data;
		}
		function registerTurnUndoUi(ctx) {
			const store = createUndoStore(id => undoRequest(id));
			ctx.effect(() => { undoCleared.add(store.forget); return () => undoCleared.delete(store.forget); }, "dsh-enhanced deleted undo versions");
			ctx.effect(() => ctx.locale.register(UNDO_NS, { en: undoEn, zh: undoZh }), "dsh-enhanced undo locale");
			ctx.effect(() => installResponsiveStyle("turn-undo", UNDO_CSS), "dsh-enhanced undo styles");
			const h = React.createElement, countOf = (t, n) => t("files." + (n === 1 ? "one" : "other"), { n });
			function UndoDialog({ sessionId, record, action, close, t }) {
				// Keep the list as it was when the dialog opened, also after the files changed.
				const [files] = React.useState(() => record.files.filter(file => file.undone === (action === "redo")));
				const [chosen, setChosen] = React.useState(() => new Set(files.filter(file => !file.unavailable).map(file => file.index)));
				const [busy, setBusy] = React.useState(false), [result, setResult] = React.useState(null), [error, setError] = React.useState("");
				const toggle = index => setChosen(previous => { const next = new Set(previous); if (!next.delete(index)) next.add(index); return next; });
				const hidden = record.total - record.files.length, all = files.filter(file => !file.unavailable).every(file => chosen.has(file.index));
				const run = async () => {
					setBusy(true); setError("");
					try {
						// Everything selected includes files beyond the listed ones.
						const data = await undoRequest(sessionId, { turn: record.turn, action, ...(all ? {} : { files: [...chosen] }) });
						store.replace(sessionId, data.record);
						if (data.skipped.length || data.failed.length) setResult(data); else close();
					} catch (reason) { setError(reason.message || t("error")); }
					finally { setBusy(false); }
				};
				const names = list => list.slice(0, 12).map(file => file.path).join(t("separator")) + (list.length > 12 ? "…" : "");
				const notes = result ? [["changed", result.skipped.filter(file => file.reason !== "moved")], ["moved", result.skipped.filter(file => file.reason === "moved")], ["failed", result.failed]].filter(([, list]) => list.length) : [];
				return h(Modal, { open: true, onClose: () => { if (!busy) close(); }, closeLabel: t("close"), title: t(action + "Title"), description: t(action + "Desc"),
					footer: result ? h(Button, { variant: "primary", onClick: close }, t("done")) : h(React.Fragment, null,
						h(Button, { variant: "outline", disabled: busy, onClick: close }, t("cancel")),
						h(Button, { variant: "primary", disabled: busy || !chosen.size, onClick: run }, t(action) + " · " + countOf(t, all ? chosen.size + hidden : chosen.size))) },
					result ? null : h("ul", { className: "dshe-undo-files" }, files.map(file => h("li", { key: file.index }, h("label", null,
						h("input", { type: "checkbox", checked: chosen.has(file.index), disabled: busy || !!file.unavailable, onChange: () => toggle(file.index) }),
						h("span", null, file.path),
						h("span", null, file.unavailable ? t(["large", "unlisted"].includes(file.unavailable) ? "unavailable_" + file.unavailable : "unavailable") : t(action + "." + file.kind)))))),
					!result && hidden > 0 ? h("p", { className: "dshe-undo-status" }, t("more", { n: hidden })) : null,
					busy ? h("p", { role: "status", className: "dshe-undo-status" }, t("working")) : null,
					...notes.map(([kind, list]) => h("p", { key: kind, role: "status", className: "dshe-undo-status" }, t(kind, { files: names(list) }))),
					error ? h("p", { role: "alert", className: "dshe-undo-status" }, error) : null);
			}
			function TurnUndo({ sessionId, turn, t }) {
				const enabled = useFeature("turnUndo"), closed = turn.status === "closed";
				const record = React.useSyncExternalStore(store.subscribe, () => store.get(sessionId, turn.turn));
				const [action, setAction] = React.useState(null);
				React.useEffect(() => { if (enabled && closed) store.seen(sessionId, turn.turn); }, [enabled, closed, sessionId, turn.turn]);
				if (!enabled || !closed || !record) return null;
				const usable = record.files.filter(file => !file.unavailable), next = usable.some(file => !file.undone) ? "undo" : "redo";
				if (!usable.length) return null;
				return h("div", { className: "dshe-undo", "data-dshe-undo": next },
					h(Button, { variant: "outline", size: "sm", onClick: () => setAction(next) }, t(next) + " · " + countOf(t, next === "undo" ? usable.filter(file => !file.undone).length + record.total - record.files.length : usable.length)),
					action ? h(UndoDialog, { key: action, sessionId, record, action, close: () => setAction(null), t }) : null);
			}
			ctx.slots.inject("conversation.chat.turnTail", () => ctx.slots.register({ name: "conversation.chat.turnTail", id: "dsh-enhanced.turn-undo", order: 500, locale: UNDO_NS }, TurnUndo));
		}

		function apply(ctx) {
			if (typeof ctx.inject === "function") ctx.inject(["uiSession", "uiSession.sessionStatus"], registerCompletionSound);
			if (typeof ctx.inject === "function") ctx.inject(["locale"], registerTurnUndoUi);
			if (typeof ctx.effect === "function") {
				ctx.effect(() => watchFeature("questionLayout", installQuestionCardStyles), "dsh-enhanced question card on narrow screens");
				ctx.effect(() => watchFeature("phonePanel", () => installResponsiveStyle("session-panel", SESSION_PANEL_TOGGLE_CSS)), "dsh-enhanced session panel on phones");
				ctx.effect(() => installResponsiveStyle("settings-controls", SETTINGS_CONTROLS_CSS), "dsh-enhanced settings disclosures");
			}
			if (typeof ctx.effect === "function") ctx.effect(installMediaPreviewStyles, "dsh-enhanced presented media styles");
			if (typeof ctx.inject === "function") ctx.inject(["sessions", "locale"], registerRecycleBin);
			if (typeof ctx.inject === "function") ctx.inject(["locale"], registerProcessSettings);
			if (typeof ctx.inject === "function") ctx.inject(["locale"], registerCompactionSettings);
			if (typeof ctx.inject === "function") ctx.inject(["locale"], registerUiSettings);
			if (typeof ctx.inject === "function") ctx.inject(["locale"], registerSubagentLimits);
			if (typeof ctx.inject === "function") ctx.inject(["locale"], registerContinuationUi);
			if (typeof ctx.inject === "function") ctx.inject(["locale", "sessions", "workspaces", "uiWorkspace", "conversation", "modelDirectories", "layout"], registerChatWork);
			ctx.slots.inject("tool.call.toolview", () => {
				ctx.slots.register({ name: "tool.call.toolview", key: "show_image" }, ShowImageCard);
				ctx.slots.register({ name: "tool.call.toolview", key: "restart_dsh", priority: 100 }, RestartCard);
			});
			ctx.slots.inject("conversation.chat.turnTail", () => {
				ctx.slots.register({ name: "conversation.chat.turnTail", id: "dsh-enhanced.presented-images", order: -10 }, PresentedImages);
				ctx.slots.register({ name: "conversation.chat.turnTail", id: "dsh-enhanced.presented-media", order: -9 }, PresentedMedia);
				ctx.slots.register({ name: "conversation.chat.turnTail", id: "dsh-enhanced.media-group-replacement", order: -8 }, PresentedMediaGroupMarker);
			});
			ctx.slots.inject("deliverables.file.actions", () => ctx.slots.register({
				name: "deliverables.file.actions", id: "dsh-enhanced.media-replacement"
			}, PresentedMediaCardMarker));
			registerMediaPreviews(ctx);
			if (typeof ctx.inject === "function") ctx.inject(["uiConversation"], (scope) => {
				scope.slots.inject("conversation.chat.node", () => {
					scope.uiConversation.events.register(lastDeliveryQuestionDefinition);
					scope.uiConversation.events.register(cacheDefinition);
					scope.uiConversation.events.register(audioDeliveryDefinition);
					scope.slots.register({ name: "conversation.chat.node", key: AUDIO_DELIVERY_NODE }, InlinePresentedAudio);
					scope.uiConversation.events.register(restartConversationDefinition);
					scope.slots.register({ name: "conversation.chat.node", key: RESTART_NODE_KIND }, RestartConversationCard);
					scope.slots.inject("tool.call.toolview", () => {
						scope.slots.register({ name: "tool.call.toolview", key: "restart_dsh", priority: 0 }, RestartToolTrace);
					});
				});
			});

		}
		exports.apply = apply;
		exports.inject = ["slots"];
		exports.__testing = {
			completionSound: { createChime, claimSound, muteSound, watchCompletions }, createUndoStore, registerTurnUndoUi,
			continuationDefinition, registerContinuationUi, composerContinuation, continuationComposerEmpty, continuationComposerSeat, observeContinuationComposer, CONTINUE_COMPOSER_CSS, setContinueNoticesShown, createTouchStopGuard,
			createLoginEntryVisibility, registerUiSettings, LOGIN_ENTRY_CSS, LOGIN_ROW_SELECTOR, LOGIN_ICON_PATH,
			questionCard: { selector: QUESTION_CARD, css: QUESTION_CARD_CSS, install: installQuestionCardStyles },
			restartConversationDefinition,
			chatWork: { inChatFolder, workTarget, chatRows, chatHiddenCss, workspaceOrderCss, workspaceRecency, chatStatuses, runningSubagentCount, shortAge, createDraftNavigation, setSidebarListCollapsed, CHAT_CSS, CHAT_CURRENT_CSS }
		};
		return module.exports;
	}
});
