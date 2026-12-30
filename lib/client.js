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
		const { Menu, Modal, ImageLightbox, Button, Input, Switch, Toast, StateDot, IconEllipsisOutlineRegular, IconPinOutlineRegular, IconPinFillRegular, IconEditOutlineRegular, IconBranchOutlineRegular, IconArchiveOutlineRegular, IconUnarchiveOutlineRegular, IconCopyOutlineRegular, IconChevronDownOutlineRegular, IconFolderCloseRegular, IconSearchOutlineRegular, IconSlidersTwoOutlineRegular, IconClockOutlineRegular, IconQueueOutlineRegular, IconArchiveOffOutlineRegular, IconArchiveCheckOutlineRegular, IconCloseFillRegular, IconTrashOutlineRegular, IconTrashOutlineMedium, IconWarningOutlineRegular, IconRefreshOutlineMedium, IconStopFillMedium, ICON_MEDIUM_STROKE, Tooltip, IconPlayOutlineRegular, IconPauseOutlineRegular, IconDownloadOutlineRegular } = require("@deepseek-ai/dsh-client-ui-primitives/client");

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
.dshe-settings-feature { display: flex; align-items: center; justify-content: space-between; gap: 24px; }
.dshe-settings-feature > :last-child { flex: none; }
.dshe-settings-feature + .dshe-settings-disclosure { margin-top: 10px; }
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
			hint: "Deleted chats can be recovered until their deadline. Expired chats are removed automatically while DSH is running, or when it next starts. A Chat conversation’s own folder is removed with it; project files stay. Recovery does not resume stopped work.",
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
			hint: "已删除的对话可在截止时间前恢复。到期后会在 DSH 运行期间或下次启动时自动删除。“对话”会话自己的文件夹会一并删除，项目文件不受影响。恢复不会重新启动已停止的工作。",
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
					workTitle: "Agent work", workDescription: "Set up undo, project checks and reviews.",
					workUndo: "Undo", workChecks: "After edits", workReview: "Review",
					completionSound: "Play a sound when an agent finishes", completionSoundHint: "Choose the sound, its volume and when it plays.", moreOptions: "Options", completionVolume: "Volume", completionVolume_quiet: "Quiet", completionVolume_normal: "Normal", completionVolume_loud: "Loud", playSound: "Play",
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
					visuals: "Draw diagrams and sketches in replies", visualsHint: "Agents can explain with drawings and sliders next to the text.",
					tabCount: "Show unread sessions in the tab name", tabCountHint: "Counts sessions that finished or are waiting for you.",
					restoreMessages: "Restore earlier user messages after compaction", imageRecovery: "Retry rejected image input with fewer images", brokenCalls: "Ask again when a tool call breaks off",
					editChecks: "Check syntax after file edits", editChecksOff: "Syntax checks disabled by profile", answeredNote: "Reminders for messages already answered",
					mode_profile: "Use profile", mode_off: "Off", mode_facts: "Facts only", mode_full: "Full reminder",
					read_pdf: "Read text from PDFs", restart_dsh: "Offer a DSH restart",
					featureHint: "Tools apply to future requests. Restarts require confirmation.",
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
					noChecks:"No checks recorded for the current work yet. Tests, linters and builds that the agent runs appear here.", checksHint:"Select a check to see its output. A check is outdated once a file changes after it.",
					result_check_passed:"Check passed", result_failed:"Failed", result_partial:"Partial", result_unknown:"Unknown", result_outdated:"Outdated",
					verificationView:"Show check details in the Verification tab",
					retryReads:"Retry temporary file metadata failures once", checkNames: "Verification tool names (comma-separated)", checkSave: "Save names",
					taskHint: "Edited paths and recognized checks stay in the session. No commands run automatically.",
					readChanges:"Show changes on repeated whole-file reads", artifacts:"Track observed file revisions", integrity:"Check the goal and errors after compaction", differential:"Shorten repeated foreground check output",
					tasks: "Include goals and to-dos", evidence: "Track file edits and check exit codes", restore: "Restore task status after compaction", reminders: "Review progress at milestones",
					imagesTitle: "Image context", imagesDescription: "How screenshots and tool images are kept in long conversations.",
					imagesHint: "Repeated reads can reuse an identical visible image. Retire older tool images in batches when they exceed the visual budget. Original files and uploads stay intact.",
					cachePreview: "Show last prompt reuse before switching settings (32K+ input tokens)", batchReuse: "Reuse identical single images from the same tool in one step",
					cacheInfo: "Changing model or reasoning settings may require processing those cached tokens again. Actual reuse depends on the provider.",
					cacheRead: "cached input tokens",
					deduplicate: "Reuse exact image reads", adaptive: "Budget tool images in batches", cacheNotice: "Notify me when prompt cache reuse drops sharply",
					keep: "Recent captures to keep", share: "Extra visual context (%)" },
				zh: {
					featureTitle: "增强功能", featureDescription: "为当前配置选择界面改进、媒体播放、上下文辅助和智能体工具。",
					featureInterface: "聊天和导航", featureMedia: "文件和媒体", featureContext: "上下文和检查", featureTools: "智能体工具",
					chatSwitcher: "在新工作会话中显示聊天选项", chatSidebar: "在侧边栏分开显示聊天和工作区",
					workspaceRecency: "工作区排序考虑会话活动", manualContinue: "为中断的回复显示继续按钮",
					questionLayout: "适配窄屏问题卡片", phonePanel: "在手机上保持会话计数可见", touchStop: "点按停止时不弹出键盘",
					inlineImages: "预览展示的图片", inlineAudio: "在会话中播放音频", inlineVideo: "在会话中播放视频",
					mediaPanel: "在侧栏中打开音视频", imageGuidance: "提示智能体在回复中嵌入用户请求的图片",
					visuals: "在回复中绘制图示和草图", visualsHint: "智能体可以在文字旁用图示和滑块来说明。",
					tabCount: "在标签页名称中显示未读会话数", tabCountHint: "统计已完成或正在等待你的会话。",
					restoreMessages: "压缩后恢复早期用户消息", imageRecovery: "图片输入被拒时减少图片并重试", brokenCalls: "工具调用中断时要求重新调用",
					workTitle: "智能体工作", workDescription: "设置撤销、项目检查和审查。",
					workUndo: "撤销", workChecks: "编辑之后", workReview: "审查",
					completionSound: "智能体完成时播放提示音", completionSoundHint: "选择提示音、音量和播放时机。", moreOptions: "选项", completionVolume: "音量", completionVolume_quiet: "轻", completionVolume_normal: "正常", completionVolume_loud: "响", playSound: "试听",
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
					read_pdf: "读取 PDF 文本", restart_dsh: "提议重启 DSH",
					featureHint: "工具设置对后续请求生效。重启需用户确认。",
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
					noChecks:"当前工作还没有检查记录。智能体运行的测试、lint 和构建会显示在这里。",checksHint:"点击检查可查看输出。检查之后文件有更改时，会标为已过期。",
					result_check_passed:"检查通过", result_failed:"失败", result_partial:"部分", result_unknown:"未知", result_outdated:"已过期",
					verificationView:"在验证选项卡显示检查详情",
					retryReads:"文件元数据读取临时失败时重试一次", checkNames: "验证工具名称（逗号分隔）", checkSave: "保存名称",
					taskHint: "修改的路径和识别到的检查保留在会话中，不会自动运行命令。",
					readChanges:"再次读取整个文件时显示变化", artifacts:"跟踪文件版本", integrity:"压缩后核对目标和错误", differential:"缩短重复的前台检查输出",
					tasks: "包含目标和待办事项", evidence: "记录文件修改和检查退出码", restore: "压缩后恢复任务状态", reminders: "关键节点提醒检查进度",
					imagesTitle: "图像上下文", imagesDescription: "长对话中截图和工具图像的保留方式。",
					imagesHint: "重复读取可复用相同的可见图像。工具图像超出视觉预算时分批移除较早的图像。原始文件和上传内容保持不变。",
					cachePreview: "显示上次请求的缓存复用量（输入至少 32K 个词元）", batchReuse: "复用同一步骤中同一工具返回的完全相同的单张图像",
					cacheInfo: "更改模型或推理设置可能需要重新处理这些缓存词元。实际复用量取决于服务提供商。",
					cacheRead: "个输入词元来自缓存",
					deduplicate: "复用完全相同的图像读取", adaptive: "分批管理工具图像预算", cacheNotice: "提示缓存复用率大幅下降时通知我",
					keep: "保留的最近截图数", share: "额外视觉上下文（%）" }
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
				const muted={opacity:.75,fontSize:13,lineHeight:1.55};
				const checks=data?.checks??[];
				return h("section",{"aria-label":t("verification"),style:{boxSizing:"border-box",width:"100%",height:"100%",minHeight:0,overflowY:"auto",overscrollBehavior:"contain",padding:"16px clamp(12px, 4%, 40px)",overflowWrap:"anywhere"}},
					// The width of the chat column. DSH lays its drag handles beside that column, above this view.
					h("div",{style:{maxWidth:"var(--dsh-chat-content-width, 820px)",margin:"0 auto"}},
						h("div",{style:{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12}},
							h("h2",{style:{fontSize:18,fontWeight:600}},t("verification")),
							h(Button,{variant:"outline",size:"sm",disabled:!data,onClick:reloadNow},t("refreshChecks"))),
						!data || !data.ok || data.disabled ? h("p",{role:"status"},t(!data?"loadingChecks":data.disabled?"disabledChecks":"failedChecks")) :
						h(React.Fragment,null,
							h("p",{style:muted},t(checks.length?"checksHint":"noChecks")),
							...checks.map(r=>h("div",{key:r.seq,style:{display:"flex",alignItems:"center",flexWrap:"wrap",gap:8,paddingBlock:10,borderBottom:"1px solid var(--dsw-alias-border-primary, #8884)"}},
								h(Button,{size:"sm",style:{maxWidth:"100%",whiteSpace:"normal",height:"auto",overflowWrap:"anywhere"},variant:"outline",disabled:!inspectCall||!r.callId,
									onClick:()=>inspectCall?.(r.callId)},r.name||t("verification")),
								h("span",{style:{fontSize:12,borderRadius:6,padding:"1px 8px",background:({"check passed":"#20ac701f",failed:"#e2444426",outdated:"#e6952026"})[r.status]||"#8882"}},t("result_"+r.status.replaceAll(" ","_"))),
								r.reason?h("span",{style:muted},r.reason):null)))));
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
				featureContext: ["restoreMessages", "imageRecovery", "brokenCalls", "editChecks", "answeredNote"],
				featureTools: ["read_pdf", "restart_dsh"]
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
					const disabled = (busy && busy !== key) || !data.available || profileOff || (key === "workspaceRecency" && !data.features.chatSidebar);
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
				["workUndo", "turnUndo", { undoDays: [1, 3, 7, 14, 30], undoStorage: [1, 2, 5, 10, 20], undoFileSize: [8, 32, 128], undoNotice: null }],
				["workChecks", "projectChecks", { checkTypes: null, checkLint: null, checkWhen: ["both", "edits", "finish"], checkSeconds: [30, 90, 180, 300], checkShown: [5, 10, 25, 50] }],
				["workReview", "reviewCommand", { reviewTarget: ["auto", "changes", "branch", "commit"], reviewSeverity: ["low", "medium", "high"], reviewAfter: ["ask", "fix"], reviewDiff: ["small", "normal", "large"], reviewShell: null }]
			];
			const SOUND = { completionTone: ["chime", "bell", "soft"], completionVolume: ["quiet", "normal", "loud"], completionWhen: ["background", "always"], completionAfter: [0, 10, 30, 60, 300], completionErrors: null };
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
			/** What the cards share: the saved values, one change at a time, and a line with a switch or a menu for each. */
			function useFeatures(t) {
				const [data, setData] = React.useState(state), [busy, setBusy] = React.useState(false), [message, setMessage] = React.useState(null);
				const locked = React.useRef(false);
				React.useEffect(() => { listeners.add(setData); setData(state); return () => listeners.delete(setData); }, []);
				const values = data.features;
				const change = async (patch, key = true) => {
					if (locked.current) return false;
					locked.current = true; setBusy(key); setMessage(null);
					try { await request({ features: patch }); return true; }
					catch (error) { setMessage(error.message || t("failed")); return false; }
					finally { locked.current = false; setBusy(false); }
				};
				const control = (key, options) => {
					const props = { label: t(key), disabled: !data.available || (busy && busy !== key), onChange: value => change({ [key]: value }, key) };
					return options ? React.createElement(MenuSelect, { ...props, value: values[key], options, format: value => key in WORK_UNITS ? value + WORK_UNITS[key] : t(key + "_" + value) })
						: React.createElement(Switch, { ...props, checked: values[key] });
				};
				const row = (key, options) => React.createElement("div", { key, className: "dshe-settings-subrow", "aria-busy": busy === key }, React.createElement("span", null, t(key)), control(key, options));
				return { data, values, disabled: !!busy || !data.available, change, control, row, alert: message ? React.createElement("p", { role: "alert", className: "dshe-work-alert" }, message) : null };
			}
			/** A feature of its own on the page: the switch is in view, and what it offers opens below while it is on. */
			const featureCard = (key, options, extra) => function FeatureCard({ t }) {
				const { values, control, row, alert } = useFeatures(t), [open, setOpen] = React.useState(false);
				if (!values || !Object.hasOwn(values, key)) return null;
				return React.createElement("div", { "data-dshe-features": "", style: { padding: "16px 0", borderBottom: ".5px solid var(--dsw-alias-border-l2)" } },
					React.createElement("div", { className: "dshe-settings-feature" },
						React.createElement("span", { className: "dshe-settings-disclosure-copy" }, React.createElement("span", { className: "dshe-settings-disclosure-title" }, t(key)), React.createElement("span", { className: "dshe-settings-disclosure-description" }, t(key + "Hint"))), control(key)),
					options && values[key] ? React.createElement(React.Fragment, null,
						React.createElement(SettingsDisclosure, { compact: true, title: t("moreOptions"), open, onToggle: () => setOpen(!open) }),
						open ? React.createElement("div", { className: "dshe-settings-subrows" }, ...Object.entries(options).map(([name, choices]) => row(name, choices)), extra(t, values)) : null) : null,
					alert);
			};
			const playSound = (t, values) => React.createElement("div", { key: "play", className: "dshe-work-actions" },
				React.createElement(Button, { variant: "outline", onClick: () => { void chime.play("completed", values.completionVolume, values.completionTone); } }, t("playSound")));
			for (const [key, order, options, extra] of [["visuals", 60], ["completionSound", 61, SOUND, playSound], ["tabCount", 62]])
				ctx.slots.inject("settings.general.item", () => ctx.slots.register({ name: "settings.general.item", id: "dsh-enhanced." + key, order, locale: namespace }, featureCard(key, options, extra)));
			function AgentWorkRow({ t }) {
				const { data, values, disabled, change, row, alert } = useFeatures(t), [open, setOpen] = React.useState(false), [draft, setDraft] = React.useState(null);
				if (!values || !Object.hasOwn(values, "turnUndo")) return null;
				const extra = {
					turnUndo: () => React.createElement(UndoStorage, { key: "storage", t, disabled }),
					reviewCommand: () => React.createElement(React.Fragment, { key: "instructions" },
						React.createElement("label", { className: "dshe-work-text" }, t("reviewInstructions"),
							React.createElement("textarea", { rows: 3, maxLength: 1000, disabled, placeholder: t("reviewInstructionsHint"), value: draft ?? values.reviewInstructions, onChange: event => setDraft(event.target.value) })),
						React.createElement("div", { className: "dshe-work-actions" },
							React.createElement(Button, { variant: "outline", disabled: disabled || draft === null || draft === values.reviewInstructions,
								onClick: async () => { if (await change({ reviewInstructions: draft })) setDraft(null); } }, t("save"))))
				};
				// The sound has its own card, although it is saved together with these.
				const defaults = Object.fromEntries(Object.entries(data.agentWorkDefaults ?? {}).filter(([key]) => key !== "completionSound" && !(key in SOUND)));
				const reset = async () => { if (await change(defaults)) setDraft(null); };
				const standard = Object.entries(defaults).every(([key, value]) => values[key] === value);
				return React.createElement("div", { "data-dshe-features": "", "data-dshe-work": "", style: { padding: "16px 0", borderBottom: ".5px solid var(--dsw-alias-border-l2)" } },
					React.createElement(SettingsDisclosure, { title: t("workTitle"), description: t("workDescription"), open, onToggle: () => setOpen(!open) }),
					open ? React.createElement("div", { className: "dshe-settings-subrows" },
						...WORK.map(([name, main, options]) => React.createElement("div", { key: name, role: "group", "aria-label": t(name) },
							React.createElement("strong", null, t(name)), row(main),
							values[main] ? React.createElement("div", { className: "dshe-work-options" }, ...Object.entries(options).map(([key, choices]) => row(key, choices)), extra[main]?.()) : null,
							name === "workChecks" ? row("editHints") : null)),
						React.createElement("div", { className: "dshe-work-actions" }, React.createElement(Button, { variant: "outline", disabled: disabled || standard, onClick: reset }, t("workReset")))) : null,
					alert);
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
						...[["deduplicate"], ["batchReuse"], ["adaptive"], ["cacheNotice"], ["cachePreview"], ["keep", 1, 12, 1], ["share", 1, 25, 1]].map(([key, min, max, step]) =>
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
				const artifacts = q.evidence && q.artifacts !== false;
				const blocked = {
					repeatFailures: q.progressGuard === false, excludePolling: q.progressGuard === false, sensitivity: q.progressGuard === false,
					idleSeconds: q.protectActivity === false, deferRestart: q.protectActivity === false,
					discovery: !artifacts, retryReads: !artifacts, artifacts: !q.evidence, verificationView: !q.evidence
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
						...["tasks","evidence","verificationView","deliveryChecks","restore","reminders"].map(row),
						React.createElement("strong", null, t("reliabilityTitle")),
						...["recoveryHints","progressGuard","protectActivity"].map(row),
						React.createElement(SettingsDisclosure, { compact: true, title: t("advancedChecks"), open: advanced, onToggle: () => setAdvanced(!advanced) }),
						advanced ? React.createElement("div", { className: "dshe-settings-subrows" },
							...["adaptiveRestore","archiveReview","archiveGuard","completionReview","repeatFailures","excludePolling","sensitivity","deferRestart","idleSeconds"].map(row),
							React.createElement("strong", null, t("checkDetails")),
							...["artifacts","discovery","retryReads","integrity","readChanges","differential"].map(row),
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
				retry: "Retry", seek: "Playback position of {name}", player: "Media player", unavailable: "This file cannot be played here.",
				download: "Download", downloadAria: "Download {name}", downloadStarted: "Download started", downloadFailed: "This file could not be downloaded." },
			zh: { preview: "在侧边栏预览", previewAria: "在侧边栏预览 {name}", play: "播放 {name}", pause: "暂停 {name}",
				playOriginal: "播放原文件", playOriginalAria: "播放原文件 {name}", loadingVideo: "正在加载视频", loadingAudio: "正在加载音频",
				retry: "重试", seek: "{name} 的播放位置", player: "媒体播放器", unavailable: "无法在此播放此文件。",
				download: "下载", downloadAria: "下载 {name}", downloadStarted: "已开始下载", downloadFailed: "无法下载此文件。" }
		};
		function mediaCopy(key, vars = {}) {
			const zh = /^zh/i.test(document.documentElement?.lang || navigator.language || "");
			return ((zh ? MEDIA_COPY.zh : MEDIA_COPY.en)[key] ?? MEDIA_COPY.en[key]).replace(/\{(\w+)\}/g, (_, name) => vars[name] ?? "");
		}
		function useFileMenu(useContextMenu, sessionId, path) {
			const menu = typeof useContextMenu === "function" ? useContextMenu() : null;
			return typeof menu?.getTriggerProps === "function" && sessionId ? menu.getTriggerProps({ kind: "file", value: { sessionId, path } }) : undefined;
		}
		// The browser saves the file itself, so its size does not matter and an interrupted download can go on.
		let notifyDownload = () => {};
		async function downloadFile(url) {
			const found = await fetch(url, { method: "HEAD", cache: "no-store" }).then(response => response.ok, () => false);
			if (found) {
				const link = document.createElement("a");
				link.href = url;
				link.download = ""; // The server sends the file's own name.
				link.style.display = "none";
				document.body.append(link);
				link.click();
				link.remove();
			}
			notifyDownload(mediaCopy(found ? "downloadStarted" : "downloadFailed"), found);
		}
		function DownloadButton({ url, name = "", tool = false }) {
			const [busy, setBusy] = React.useState(false);
			return React.createElement(Tooltip, { label: mediaCopy("download"), side: "bottom", delayMs: 500, portal: true },
				React.createElement("button", { type: "button", className: tool ? "dshe-download dshe-download-tool" : "dshe-download", disabled: busy,
					"aria-label": name ? mediaCopy("downloadAria", { name }) : mediaCopy("download"),
					onClick: () => { setBusy(true); void downloadFile(url).finally(() => setBusy(false)); } },
					React.createElement(IconDownloadOutlineRegular, { size: tool ? 15 : 13 })));
		}
		const fileUrl = params => "api/dsh-enhanced.presented-media?" + new URLSearchParams({ ...params, view: "download" });
		/** On DSH's own file cards, beside its "open with" button. That button opens the file on the computer running DSH. */
		function PresentedFileDownload({ actionUrl, useProjection }) {
			const remote = useProjection?.("workingDirectoryHost");
			const params = new URL(actionUrl, "http://dsh/").searchParams;
			const coordinates = Object.fromEntries(["sessionId", "seq", "index"].map(key => [key, params.get(key)]));
			return remote || Object.values(coordinates).includes(null) ? null : React.createElement(DownloadButton, { url: fileUrl(coordinates) });
		}
		/** In the side panel's file header. */
		function PreviewDownload({ sessionId, absolutePath, hostId }) {
			return hostId !== undefined || !sessionId ? null
				: React.createElement(DownloadButton, { url: fileUrl({ sessionId, path: absolutePath }), name: absolutePath.split(/[\\/]/).at(-1), tool: true });
		}
		function registerDownloads(ctx) {
			ctx.inject?.(["contextMenus"], scope => {
				const notify = (text, success) => scope.contextMenus.notify(text, success);
				notifyDownload = notify;
				scope.effect?.(() => () => { if (notifyDownload === notify) notifyDownload = () => {}; }, "dsh-enhanced download messages");
			});
			for (const [name, Component] of [["deliverables.file.actions", PresentedFileDownload], ["sidebar.right.tab.document.actions", PreviewDownload]]) {
				ctx.slots.inject(name, () => ctx.slots.register({ name, id: "dsh-enhanced.download", order: -1 }, Component));
			}
		}
		// Diagrams in replies: DSH hands over each fenced block whose language is "visual". Its HTML runs in a sealed frame.
		const VISUAL_MAX_HEIGHT = 1600;
		const VISUAL_WAIT = 8000;
		const VISUAL_COPY = {
			en: { drawing: "Drawing…", title: "Diagram", failed: "This diagram could not be drawn: {reason}", slow: "it took too long.", cut: "its code is cut off.",
				held: "The page stopped the last time it drew this diagram.", draw: "Draw it again", play: "Play", pause: "Pause", empty: "it is empty.", script: "its script has an error.", open: "Open as a picture", close: "Close" },
			zh: { drawing: "正在绘制…", title: "图示", failed: "无法绘制此图示：{reason}", slow: "耗时过长。", cut: "代码不完整。",
				held: "上次绘制此图示时页面停止了响应。", draw: "重新绘制", play: "播放", pause: "暂停", empty: "内容为空。", script: "脚本有错误。", open: "以图片打开", close: "关闭" }
		};
		/** A drawing that only its inputs change can also be a picture, with the values it has at the time. Its code may have a script that only draws. */
		const isStill = code => !/(?:<|createElement\(["'`])(?:button|canvas|animate)|[\s.]on\w+\s*=|@keyframes|\.animate\(|\b(?:requestAnimationFrame|setTimeout|setInterval|addEventListener)\b/i.test(code);
		const PICTURE_WIDTH = 720;
		/** Draws once more, out of sight and with the same room on every screen, and gets a PNG back. */
		const visualPicture = (code, start) => new Promise(resolve => {
			const frame = document.createElement("iframe"), done = picture => { clearTimeout(timer); removeEventListener("message", receive); frame.remove(); resolve(picture); };
			const timer = setTimeout(done, VISUAL_WAIT);
			const receive = event => {
				const message = event.data?.dsheVisual;
				if (message && event.source === frame.contentWindow?.[0] && (message.picture || message.error !== undefined)) done(/^data:image\/png;base64,[\w+/=]+$/.test(message.picture) ? message.picture : undefined);
			};
			frame.sandbox = "allow-scripts";
			frame.ariaHidden = "true";
			frame.style.cssText = "position:fixed;left:-9999px;top:0;width:" + PICTURE_WIDTH + "px;height:800px;border:0;visibility:hidden";
			frame.srcdoc = visualDocument(code, { ...start, picture: true });
			addEventListener("message", receive);
			document.body.append(frame);
		});
		const visualCopy = (key, vars = {}) => (/^zh/i.test(document.documentElement?.lang || navigator.language || "") ? VISUAL_COPY.zh : VISUAL_COPY.en)[key].replace(/\{(\w+)\}/g, (_, name) => vars[name] ?? "");
		// Series colors keep their order and stay apart for color-blind readers on DSH's light and dark surfaces.
		const VISUAL_SERIES = {
			light: ["#3f78d8", "#d9783a", "#2f9a7c", "#b8861f", "#c25f8a", "#7a62d2"],
			dark: ["#5a8df0", "#d98544", "#3fa287", "#b98f2c", "#cf6f98", "#8a78e6"]
		};
		const VISUAL_CSS = `
:root{--arrow:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='20' fill='none' stroke='%23000' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 1v18M1.5 14.500 6 19l4.500-4.500'/%3E%3C/svg%3E");font:14px/1.5 var(--font,system-ui),sans-serif;color:var(--text);-webkit-text-size-adjust:100%}
html,body{height:auto!important;min-height:0!important;margin:0!important;background:transparent!important}
html{overflow:hidden}
.dshe-photo{padding:26px 28px 28px!important;background:var(--surface)!important}
.dshe-photo .scene{--tall:720px;max-height:max(var(--tall),360px*var(--larger,1))}
.dshe-photo>.dshe-title{margin:0 0 16px;font-size:18px}
.dshe-photo :is(input[type=range],.dshe-play,.dshe-options button[aria-pressed=false]){display:none}
.dshe-photo .dshe-control:has(.dshe-options){display:flex;justify-content:space-between;align-items:baseline;gap:12px}
.dshe-photo .dshe-options{margin:0}
.dshe-photo .dshe-options button{min-height:0;padding:0;background:none!important;color:var(--text)!important;box-shadow:none}
*{box-sizing:border-box}
body{display:flow-root;overflow-wrap:break-word;text-wrap:pretty}
:where(svg){display:block;max-width:100%;height:auto;margin-inline:auto}
:where(svg:not([width])){width:100%}
svg:is([width="0"],[height="0"],:not([viewBox]):has(>defs:only-child)){position:absolute;width:0;height:0}
:where(svg:not([fill])){fill:currentColor}
:where(svg){stroke-linecap:round;stroke-linejoin:round}
:where(svg [stroke-dasharray]){stroke-linecap:butt}
:where(b,strong,th,svg [font-weight=bold],svg [font-weight="700"]){font-weight:600}
:where(canvas,img){max-width:100%}
:where(svg text.dshe-clear:not([stroke])){paint-order:stroke;stroke:var(--ground,var(--surface));stroke-width:4px;stroke-linejoin:round}
.dshe-black{fill:#000!important}
.dshe-white{fill:#fff!important}
:where(h1,h2,h3,h4){margin:0 0 8px;font-size:14px;font-weight:600;line-height:1.4}
:where(body>:not(.dshe-title,style,script)+:is(h1,h2,h3,h4),body>section+section:not(.dshe-away)){margin-top:20px}
:where(p){margin:8px 0}
:where(p,h1,h2,h3,h4):where(:first-child){margin-top:0}
:where(p):where(:not(:has(~:not(script,style)))){margin-bottom:0}
:where(:is(svg,.dshe-named,.dshe-key,table,figure,.flow,.row,.bar,:has(>.bar))~p,figcaption){color:var(--muted);font-size:13px;line-height:1.45}
:where(svg~p,.dshe-named~p,figcaption,.row~p,.flow~p) :where(b,strong){color:var(--text)}
:where(svg+p,.dshe-named+p,.dshe-key+p,:not(.row,[style*=grid],[style*=flex])>:is(.dshe-named+.dshe-named,.dshe-named+svg,svg+.dshe-named)){margin-top:10px}
:where(figure){margin:0;min-width:0}
:where(figcaption){margin-top:6px}
:where(.scene){width:100%;max-height:calc(360px*var(--larger,1));border-radius:10px;background:#ebebe9}
:where(.scene,.dshe-named:has(>.scene)){--surface:#ebebe9;--text:#262626}
:where(.scene,.dshe-named:has(>.scene),.dshe-own){--muted:color-mix(in srgb,var(--text) 70%,var(--surface));--line:color-mix(in srgb,var(--text) 30%,var(--surface));--soft:color-mix(in srgb,var(--text) 11%,var(--surface));color:var(--text)}
:where(svg.dshe-own){border-radius:10px}
:where(.dshe-named){position:relative;min-width:0}
.dshe-lines{position:absolute;inset:0;width:100%!important;height:100%;max-width:none!important;overflow:visible;pointer-events:none}
.dshe-lines line{stroke:var(--text);stroke-opacity:.45}
.dshe-lines circle{fill:var(--text);fill-opacity:.7}
.dshe-tag{position:absolute;top:0;left:0;width:max-content;min-width:min-content;overflow-wrap:normal;color:var(--text);font-size:12.5px;line-height:1.25;text-wrap:balance;pointer-events:none}
.dshe-on{text-align:center}
.dshe-tag{paint-order:stroke;stroke-linejoin:round}
.dshe-measure{padding:0 5px}
:where(.dshe-named:has(>.scene)) .dshe-measure{padding:0 3px;color:color-mix(in srgb,var(--text) 76%,var(--surface));font-size:12px;font-weight:500}
.dshe-number{padding:0;width:18px;height:18px;border-radius:9px;background:#fff;color:#262626;box-shadow:0 0 0 1px rgb(0 0 0/.28),0 1px 2px rgb(0 0 0/.18);font-size:11px;font-weight:600;line-height:18px;text-align:center}
.dshe-key{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(125px,100%),1fr));gap:4px 12px;margin:10px 0 0;padding:0;list-style:none;counter-reset:name;font-size:13px;line-height:1.4}
.dshe-key li{display:flex;gap:8px;counter-increment:name}
.dshe-key li::before{content:counter(name);flex:none;min-width:1.3em;font-weight:600;text-align:end}
.dshe-larger{min-width:min(var(--wide),100%)!important;height:auto!important;max-height:var(--high)!important}
table.dshe-close :is(td,th){padding-inline:3px!important;font-size:var(--size)!important}
:where(small){opacity:.76;font-size:12px}
:where(big){font-size:24px;font-weight:600;line-height:1.25;letter-spacing:-.01em;font-variant-numeric:tabular-nums}
:where(hr){height:1px;margin:12px 0;border:0;background:var(--hair)}
:where(table){width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
:where(th,td){padding:7px 12px 7px 0;border-bottom:1px solid var(--hair);text-align:start;vertical-align:top}
:where(th:last-child,td:last-child){padding-inline-end:0}
:where(tr:last-child>td){border-bottom:0}
:where(thead th){color:var(--muted);font-weight:500}
:where(.row){display:flex;flex-wrap:wrap;gap:8px}
:where(.row>*){flex:1 1 110px;min-width:0}
.row.dshe-stack>*{flex-basis:100%}
.dshe-below{display:grid!important;grid-template:none/minmax(0,1fr)!important;grid-auto-flow:row!important;justify-items:stretch!important;row-gap:16px!important}
.dshe-below>:not(svg){grid-area:auto!important;width:auto!important;max-width:none!important;margin-inline:0!important}
:where(.row:has(>svg,>figure,>div>svg)){display:grid;grid-template-columns:repeat(auto-fit,minmax(min(120px,100%),1fr));gap:12px}
:where(.box){padding:11px 13px;border-radius:8px;background:var(--soft)}
:where(.box[style*="--c"]){--text:#fff;--muted:color-mix(in srgb,#fff 82%,var(--c));background:color-mix(in srgb,var(--c) var(--deep),#10131a);color:#fff}
:where(.box .box){padding:8px 10px;border-radius:6px;background:color-mix(in srgb,var(--text) 20%,var(--surface))}
:where(.box[style*="--c"] .box){background:color-mix(in srgb,var(--c) 48%,#10131a)}
:where(.box .box[style*="--c"]){background:color-mix(in srgb,var(--c) var(--deep),#10131a)}
:where(.box>.box,.box>.row,.box>.flow){margin-top:8px}
:where(.flow){--join:var(--muted);display:flex;flex-direction:column;gap:26px;text-align:center;text-wrap:balance}
:where(.flow .box>small:not(big+small)){display:block}
:where(.flow>*){position:relative}
:where(.flow>*+*)::before{content:"";position:absolute;inset:-23px 0 auto;height:20px;background:var(--join);-webkit-mask:var(--arrow) center/12px 20px no-repeat;mask:var(--arrow) center/12px 20px no-repeat}
:where(.bar[style*="--v"]){--at:calc(var(--v)/var(--max,100)*100%);display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px 12px;font-variant-numeric:tabular-nums;text-align:start}
:where(:not(.row,.flow)>:is(.bar[style*="--v"],.flow,.row,:has(>.bar[style*="--v"]))+*){margin-top:14px}
:where(.bar[style*="--v"])::after{content:"";flex:0 0 100%;height:16px;border-radius:5px;background:linear-gradient(var(--c,var(--c1)) 0 0) 0 0/calc(var(--at) - 5px) 100% no-repeat,linear-gradient(var(--c,var(--c1)) 0 0) 0 5px/var(--at) 6px no-repeat,radial-gradient(circle at calc(var(--at) - 5px) 5px,var(--c,var(--c1)) 4.5px,transparent 5px),radial-gradient(circle at calc(var(--at) - 5px) 11px,var(--c,var(--c1)) 4.5px,transparent 5px),var(--soft)}
.dshe-chart{position:relative;isolation:isolate}
.dshe-step{position:absolute;box-sizing:border-box;width:max-content;max-width:var(--most);padding:8px var(--pad);font-size:var(--size);font-weight:500;line-height:1.35;text-align:center;text-wrap:balance;align-content:center;overflow-wrap:normal}
.dshe-step[data-set]{max-width:none}
.dshe-step>small{display:block;font-weight:400}
.dshe-says{padding:0 12px;color:var(--muted);font-size:12.5px;font-weight:400}
.dshe-chart+*,.dshe-talk+*,.dshe-graph+*{margin-top:14px}
.dshe-graph>svg{display:block;overflow:visible}
.dshe-legend{display:flex;flex-wrap:wrap;gap:4px 18px;margin-bottom:10px;font-size:13px}
.dshe-legend>*::before{content:"";display:inline-block;width:16px;height:3px;margin-right:7px;border-radius:2px;background:var(--c);vertical-align:middle}
.dshe-tick{fill:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.dshe-grid{stroke:var(--line);stroke-width:1;opacity:.55}
.dshe-axis{stroke:var(--muted);stroke-width:1.5}
.dshe-curve{fill:none;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}
.dshe-spot{fill:var(--text);stroke:var(--surface);stroke-width:2}
.dshe-point{fill:var(--text);font-size:13px;font-weight:600;paint-order:stroke;stroke:var(--surface);stroke-width:4;stroke-linejoin:round}
.dshe-paths{position:absolute;inset:0;z-index:-1;width:100%;height:100%;overflow:visible;fill:none;stroke:var(--muted);stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.dshe-talk{display:grid;grid-template-columns:repeat(var(--n),minmax(min-content,1fr));gap:14px 0;--size:13px;isolation:isolate;text-align:center}
.dshe-talk>.box{margin:0 calc(var(--size) - 10px);padding:8px 3px;font-size:var(--size);font-weight:500;line-height:1.3;align-content:center}
.dshe-life{z-index:-1;justify-self:center;border-left:1.5px dashed var(--line)}
.dshe-say{position:relative;margin:0 calc(50%/var(--over));padding:0 1px 9px;border-bottom:1.5px solid var(--muted);font-size:var(--size);line-height:1.3;text-wrap:balance}
.dshe-say>div{width:fit-content;margin:0 auto;padding:0 1px;background:var(--surface)}
.dshe-say>div+div{margin-top:4px}
.dshe-say::after{content:"";position:absolute;right:1px;bottom:-4.75px;width:6.5px;height:6.5px;border:solid var(--muted);border-width:1.5px 1.5px 0 0;transform:rotate(45deg)}
.dshe-back::after{right:auto;left:1px;transform:rotate(-135deg)}
.dshe-self{margin:0 4px;padding:5px 6px;border:0;border-radius:6px;background:var(--soft)}
.dshe-self>div{background:none}
.dshe-self::after{content:none}
.dshe-control{margin:0 0 6px;min-width:0}
.dshe-control+:not(.dshe-control){margin-top:8px}
:not(.dshe-control,.dshe-title,style,script)+.dshe-control{margin-top:12px}
.dshe-name{display:flex;align-items:baseline;justify-content:space-between;gap:12px;color:var(--muted);font-size:13px}
.dshe-name output{color:var(--text);font-size:14px;font-weight:500;font-variant-numeric:tabular-nums;white-space:nowrap}
.dshe-row{display:flex;align-items:center;gap:12px}
input[type=range]{-webkit-appearance:none;appearance:none;flex:1;width:100%;min-width:0;height:32px;margin:0;background:transparent;touch-action:pan-y;cursor:pointer}
input[type=range]::-webkit-slider-runnable-track{height:6px;border-radius:3px;background:linear-gradient(var(--accent) 0 0) 0 0/calc(9px + var(--at,0)*(100% - 18px)) 100% no-repeat var(--soft)}
input[type=range]::-moz-range-track{height:6px;border-radius:3px;background:linear-gradient(var(--accent) 0 0) 0 0/calc(9px + var(--at,0)*(100% - 18px)) 100% no-repeat var(--soft)}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;margin-top:-6px;width:18px;height:18px;border:0;border-radius:50%;background:#fff;box-shadow:0 0 0 .5px #0003,0 1px 3px #0005}
input[type=range]::-moz-range-thumb{width:18px;height:18px;border:0;border-radius:50%;background:#fff;box-shadow:0 0 0 .5px #0003,0 1px 3px #0005}
input[type=checkbox],input[type=radio]{accent-color:var(--accent)}
.dshe-check{display:flex;align-items:center;gap:8px;min-height:32px}
.dshe-views{margin:0 0 10px}
.dshe-control~.dshe-views{margin-top:14px}
.dshe-views~[data-view]{margin-top:0}
.dshe-away:not(svg *){height:0!important;min-height:0!important;margin-block:0!important;padding-block:0!important;border-block:0!important;overflow:hidden!important}
html:not(.dshe-all) svg .dshe-away{display:none}
.dshe-options{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px}
.dshe-options button{flex:1 1 auto}
button,select{min-height:32px;padding:4px 12px;border:0;border-radius:8px;background:var(--soft);color:var(--text);font:inherit;cursor:pointer}
button[aria-pressed=true]{background:var(--d1);color:#fff}
.dshe-play{flex:none;min-width:72px}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media (hover:hover){button:not([aria-pressed=true]):hover{background:color-mix(in srgb,var(--text) 6%,var(--soft))}}
@media (pointer:coarse){button,select{min-height:40px}select{font-size:16px}}`;
		/**
		 * Runs inside the sealed frame, ahead of the reply's code, and is sent there as source text: it can use nothing from out here.
		 * It names and shows the inputs, calls the reply's draw(values) after every change, glides shapes to a chosen option,
		 * moves sliders that have data-play, and tells the page how tall the drawing is.
		 */
		function visualFrame(start) {
			const page = parent.parent, root = document.documentElement;
			const send = message => page.postMessage({ dsheVisual: message }, "*");
			// One odd part must not cost the whole drawing.
			const each = (selector, act) => document.querySelectorAll(selector).forEach(part => { try { act(part); } catch (error) { console.error(error); } });
			// Scattered leaves or stars lie in the same places in the reply and in its picture.
			if (start.open || start.picture) { let seed = 1; Math.random = () => (seed = seed * 48271 % 2147483647) / 2147483647; }
			let loaded = false, drawn = false, height = 0, problem = null;
			/** The drawing as a PNG, as wide as what it shows and sharp enough to zoom into. */
			async function photograph() {
				const MARGIN = 28, title = document.querySelector(".dshe-title"), words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), text = document.createRange(), places = [];
				const extent = part => { text.selectNodeContents(part); return text.getBoundingClientRect(); };
				while (words.nextNode()) if (!title.contains(words.currentNode) && !words.currentNode.parentElement.closest(".dshe-away") && words.currentNode.data.trim()) places.push(extent(words.currentNode));
				each("svg:not(.dshe-lines),.dshe-paths path,.box,.bar,table", part => part.closest(".dshe-away") || places.push(part.getBoundingClientRect()));
				const shown = places.filter(place => place.width || place.height), start = Math.min(...shown.map(place => place.left)), end = Math.max(...shown.map(place => place.right));
				// The title begins where the drawing does.
				title.style.marginLeft = Math.max(0, Math.min(start - MARGIN, root.offsetWidth - 2 * MARGIN - extent(title).width - 1)) + "px";
				const named = extent(title), left = Math.max(0, Math.min(start, named.left) - MARGIN), width = Math.min(root.offsetWidth, Math.max(end, named.right) + MARGIN) - left, tall = Math.ceil(root.getBoundingClientRect().height);
				// A copy only keeps what stands in the markup.
				each("option", option => option.toggleAttribute("selected", option.selected));
				each("input", input => /^(checkbox|radio)$/.test(input.type) ? input.toggleAttribute("checked", input.checked) : input.setAttribute("value", input.value));
				const scale = Math.min(3, Math.sqrt(16e6 / (width * tall))), size = [width * scale, tall * scale].map(Math.floor), copy = root.cloneNode(true);
				copy.querySelectorAll("script").forEach(script => script.remove());
				copy.querySelectorAll("style").forEach(style => { style.textContent = style.textContent.replace(/:root\b/g, "html"); });
				// Safari only enlarges all of it when the page inside is enlarged, not the picture around it.
				copy.style.cssText += ";zoom:" + scale + ";width:" + root.offsetWidth + "px;margin:0 0 0 " + -left + "px!important";
				const image = new Image();
				image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + size[0] + '" height="' + size[1] + '"><foreignObject width="' + size[0] + '" height="' + size[1] + '">' + new XMLSerializer().serializeToString(copy) + "</foreignObject></svg>");
				await image.decode();
				const canvas = Object.assign(document.createElement("canvas"), { width: size[0], height: size[1] }), pen = canvas.getContext("2d");
				pen.fillStyle = getComputedStyle(document.body).backgroundColor;
				pen.fillRect(0, 0, ...size);
				pen.drawImage(image, 0, 0);
				return canvas.toDataURL("image/png");
			}
			const fail = text => { if (!drawn) send({ error: !text || text === "Script error." ? start.copy.script : text.replace(/^Uncaught /, "") }); };
			// A script can stumble over a call of its own and still leave a working draw behind. That is known once everything has loaded.
			addEventListener("error", event => { if (trying) return; if (loaded) fail(event.message); else problem ??= event.message || "error"; });
			const applyTheme = theme => {
				root.style.colorScheme = theme.scheme;
				for (const name in theme.colors) root.style.setProperty("--" + name, theme.colors[name]);
			};
			applyTheme(start.theme);

			const INPUTS = "input,select";
			const nameOf = input => input.name || input.id;
			const read = () => {
				const values = {};
				each(INPUTS, input => {
					if (!nameOf(input) || (input.type === "radio" && !input.checked)) return;
					values[nameOf(input)] = input.type === "checkbox" ? input.checked : /^(range|number)$/.test(input.type) ? Number(input.value) : input.value;
				});
				return values;
			};
			// The reply's function, whichever way its script declared it.
			let still = false, asked = false; // A script can ask for the value of an input that is not there.
			const values = () => { const all = read(); return Object.keys(all).length ? all : new Proxy(all, { get: () => { asked = true; } }); };
			const redraw = () => { if (typeof draw === "function" && !still) draw(values()); each("body svg", arrows); each("body svg", shine); each("svg[viewBox]", widen); if (drawn) { each("svg[viewBox]", svg => nameParts(svg)); suit(); } alike(); if (drawn) showNames(); each("body svg", svg => { if (drawn && labels(svg).some(text => !written.has(text))) { typeset(svg); outline(svg); } }); };

			// Arrowheads come in every size and shape, and in one color for all lines. Here they are slim and take the color of their line.
			const TOOLS = "http://www.w3.org/2000/svg", heads = new Map(), pointed = new WeakMap();
			let shelf = null;
			/** How far a marker's tip lies beyond the end of its line, or undefined where the marker is something other than an arrowhead. */
			function beyond(marker, end, width) {
				if (!marker) return 0; // A name without a marker stands for the arrowhead made here.
				const shape = marker.firstElementChild;
				if (marker.childElementCount !== 1 || !shape.getTotalLength || /[acqst]/i.test(shape.getAttribute("d") ?? "")) return;
				const { fill, stroke } = getComputedStyle(shape);
				if (stroke !== "none" && fill !== stroke && (shape.localName === "polygon" || /z/i.test(shape.getAttribute("d")))) return;
				const length = shape.getTotalLength(), points = Array.from({ length: 61 }, (_, i) => shape.getPointAtLength(length * i / 60));
				const xs = points.map(point => point.x), ys = points.map(point => point.y), left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
				const edge = (bottom - top) * 0.04, wings = points.filter(point => point.y - top < edge || bottom - point.y < edge);
				const ahead = end === "end" || marker.getAttribute("orient") === "auto-start-reverse" ? 1 : -1, tip = ahead > 0 ? right : left;
				if (right - left < 0.1 || !wings.every(point => Math.abs(point.x - tip) > (right - left) * 0.6)) return;
				const box = marker.viewBox.baseVal, scale = box?.width ? Math.min(marker.markerWidth.baseVal.value / box.width, marker.markerHeight.baseVal.value / box.height) : 1;
				return Math.max(0, (tip - marker.refX.baseVal.value) * ahead * scale * (marker.getAttribute("markerUnits") === "userSpaceOnUse" ? 1 : width));
			}
			function arrows(svg) {
				svg.querySelectorAll("line,path,polyline").forEach(line => {
					if (line.closest("marker")) return;
					// A line that was given no color would not show.
					if (line.localName === "line" && getComputedStyle(line).stroke === "none" && !line.closest("[stroke]")) line.style.stroke = "var(--muted)";
					const style = getComputedStyle(line), zoom = Math.abs(line.getScreenCTM()?.a) || 1;
					// A measure ends in small ticks, as on a ruler. Where two of them meet, arrowheads would make a cross.
					const ruler = line.closest(".scene") && line.localName === "line" && isMeasure(line);
					const width = pointed.get(line)?.width ?? (parseFloat(style.strokeWidth) || 1);
					const thin = ruler ? Math.min(width, 1.25 / zoom) : width;
					if (ruler) { line.style.strokeWidth = thin; line.style.strokeDasharray = "none"; }
					for (const end of ["start", "end"]) {
						const key = end === "end" ? "markerEnd" : "markerStart", name = /#([^"')]+)/.exec(style[key])?.[1];
						if (!name || !/^(rgb|color)/.test(style.stroke)) continue;
						const known = pointed.get(line) ?? {}, far = name.startsWith("dshe-arrow") ? known[end] : beyond(document.getElementById(name), end, width);
						if (far === undefined) continue;
						pointed.set(line, { ...known, width, [end]: far });
						const high = ruler ? 4 / zoom : (2.6 + width * zoom * 1.1) / zoom;
						const id = "dshe-arrow-" + [ruler ? "tick" : "", end, style.stroke, style.strokeOpacity, thin.toFixed(2), far.toFixed(1), high.toFixed(1)].join("-").replace(/[^\w-]/g, "_");
						if (!heads.has(id)) {
							const way = end === "end" ? -1 : 1, marker = document.createElementNS(TOOLS, "marker"), path = document.createElementNS(TOOLS, "path");
							for (const [name, value] of Object.entries({ id, markerUnits: "userSpaceOnUse", markerWidth: 1, markerHeight: 1, refX: way * far, orient: "auto", overflow: "visible" })) marker.setAttribute(name, value);
							for (const [name, value] of Object.entries({ d: (ruler ? "M0 " + -high + "V" + high : "M" + way * high + " " + -high + "L0 0 " + way * high + " " + high) + (far ? "M" + way * far + " 0H0" : ""),
								fill: "none", stroke: style.stroke, "stroke-opacity": style.strokeOpacity, "stroke-width": thin, "stroke-linecap": "round", "stroke-linejoin": "round" })) path.setAttribute(name, value);
							marker.append(path);
							if (!shelf) {
								shelf = document.createElementNS(TOOLS, "svg");
								shelf.setAttribute("width", 0);
								shelf.setAttribute("height", 0);
								shelf.style.position = "absolute";
								root.append(shelf);
							}
							shelf.append(marker);
							heads.set(id, marker);
						}
						line.style[key] = "url(#" + id + ")";
					}
				});
			}

			/** Browsers leave out a line with a gradient where it runs exactly upright or level, as it has no width to spread the colors over. Here they spread over its thickness. */
			const shaded = new WeakMap();
			function shine(svg) {
				svg.querySelectorAll("line,path,polyline").forEach(line => {
					if (line.closest("defs,marker,clipPath,mask")) return;
					const known = shaded.get(line), given = known ?? /url\(["']?#([^"')]+)/.exec(getComputedStyle(line).stroke)?.[1], colors = given && document.getElementById(given);
					if (!colors || !/Gradient$/.test(colors.localName) || colors.getAttribute("gradientUnits") === "userSpaceOnUse") return;
					if (known) line.style.stroke = "url(#" + CSS.escape(known) + ")";
					const { x, y, width, height } = line.getBBox();
					if (width && height) return;
					const copy = document.getElementById(line.dataset.shine) ?? colors.cloneNode(true), thick = parseFloat(getComputedStyle(line).strokeWidth) || 1;
					if (!known) {
						copy.id = line.dataset.shine = "dshe-shine-" + ++shines;
						copy.setAttribute("gradientUnits", "userSpaceOnUse");
						for (const name of ["x1", "y1", "x2", "y2", "cx", "cy", "r", "fx", "fy"]) if (colors[name]) { const { unitType, valueInSpecifiedUnits: value } = colors[name].baseVal; copy.setAttribute(name, unitType === 2 ? value / 100 : value); }
						colors.after(copy);
						shaded.set(line, given);
					}
					copy.setAttribute("gradientTransform", "translate(" + (x - thick / 2) + " " + (y - thick / 2) + ") scale(" + (width + thick) + " " + (height + thick) + ") " + (colors.getAttribute("gradientTransform") ?? ""));
					line.style.stroke = "url(#" + copy.id + ")";
				});
			}
			let shines = 0;

			// Drawings often sit in the middle of empty bands. Take those away, and grow back where a later value needs the room.
			const margin = svg => { const [left, , right] = given.get(svg); return (right - left) * (svg.matches(".scene") ? 0.06 : 0.02); };
			const limited = new WeakSet(), given = new WeakMap(), used = new WeakMap();
			function setBox(svg, left, top, right, bottom) {
				svg.setAttribute("viewBox", [left, top, right - left, bottom - top].map(value => +value.toFixed(2)).join(" "));
				limit(svg);
			}
			/** A small drawing should not become a poster on a wide screen. A scene fills the width and has a limited height instead. */
			function limit(svg) {
				const box = svg.viewBox.baseVal;
				if (!box?.width || !box.height || svg.matches(".scene") || !(limited.has(svg) || !svg.style.maxWidth)) return;
				limited.add(svg);
				svg.style.maxWidth = "min(100%," + Math.round(box.width * 1.25) + "px)";
			}
			/** Names need room beside the drawing, which would show what sticks out of it. A thing that does so is shown whole and the names go around it. Grounds and walls end where the drawing does. */
			const bounds = new WeakMap();
			function reach(svg) {
				const [left, top, right, bottom] = given.get(svg), view = svg.getScreenCTM(), all = [left, top, right, bottom], wide = right - left, high = bottom - top;
				if (!view?.a || !view.d || !svg.querySelector("[data-label]")) return all;
				for (const shape of svg.querySelectorAll(DRAWN)) if (visible(shape)) {
					const at = shape.getBoundingClientRect(), [a, b, c, d] = [(at.left - view.e) / view.a, (at.top - view.f) / view.d, (at.right - view.e) / view.a, (at.bottom - view.f) / view.d];
					const flat = c - a > wide * 0.9, upright = d - b > high * 0.9, some = (out, size, room) => out > 0 && out < size * 0.6 && out < room * 0.3;
					if (!upright && some(left - a, c - a, wide)) all[0] = Math.min(all[0], a);
					if (!flat && some(top - b, d - b, high)) all[1] = Math.min(all[1], b);
					if (!upright && some(c - right, c - a, wide)) all[2] = Math.max(all[2], c);
					if (!flat && some(d - bottom, d - b, high)) all[3] = Math.max(all[3], d);
				}
				return all;
			}
			function content(svg) {
				if (!bounds.has(svg)) bounds.set(svg, reach(svg));
				const box = svg.getBBox(), whole = bounds.get(svg), known = used.get(svg) ?? [Infinity, Infinity, -Infinity, -Infinity];
				if (!box.width && !box.height) return known;
				const now = [Math.max(whole[0], box.x), Math.max(whole[1], box.y), Math.min(whole[2], box.x + box.width), Math.min(whole[3], box.y + box.height)];
				const all = now.map((value, i) => (i < 2 ? Math.min : Math.max)(value, known[i]));
				used.set(svg, all);
				return all;
			}
			function trim(svg) {
				const at = content(svg), [left, top, right, bottom] = bounds.get(svg);
				if (!(at[2] - at[0] > 1 && at[3] - at[1] > 1)) return;
				const before = Math.max(0, at[0] - left), after = Math.max(0, right - at[2]), side = Math.min(before, after);
				// The backdrop of a scene ends where the drawing does, so its things keep off the edge, unless they fill all of it.
				const free = svg.matches(".scene") && (before || after || at[1] > top || at[3] < bottom), high = at[1] - margin(svg), low = at[3] + margin(svg);
				setBox(svg, at[0] - (before && side), free ? high : Math.max(top, high), at[2] + (after && side), free ? low : Math.min(bottom, low));
			}
			function widen(svg) {
				if (!drawn || !given.has(svg)) return;
				const box = svg.viewBox.baseVal, at = content(svg), now = [box.x, box.y, box.x + box.width, box.y + box.height];
				if (at[0] < now[0] || at[1] < now[1] || at[2] > now[2] || at[3] > now[3])
					setBox(svg, Math.min(at[0], now[0]), Math.min(at[1], now[1]), Math.max(at[2], now[2]), Math.max(at[3], now[3]));
			}
			/** Drawings that started with the same viewBox show things at one scale, so they keep the same one. */
			function alike() {
				const groups = new Map();
				each("svg[viewBox]", svg => { const key = given.get(svg)?.join(" "); if (key) groups.set(key, [...groups.get(key) ?? [], svg]); });
				for (const group of groups.values()) {
					if (group.length < 2) continue;
					const boxes = group.map(svg => svg.viewBox.baseVal), least = name => Math.min(...boxes.map(box => box[name])), most = (name, size) => Math.max(...boxes.map(box => box[name] + box[size]));
					const all = [least("x"), least("y"), most("x", "width"), most("y", "height")];
					group.forEach(svg => setBox(svg, ...all));
				}
			}
			/** Every slider at its start, middle and end shows how much room the drawing needs. */
			function tryValues() {
				if (typeof draw !== "function") return;
				const inputs = [...document.querySelectorAll("input[type=range]")].slice(0, 6);
				for (const input of inputs) {
					const value = input.value, low = Number(input.min || 0), high = Number(input.max || 100);
					for (const part of [0, 0.5, 1]) {
						input.value = low + (high - low) * part;
						try { draw(read()); each("svg[viewBox]", content); } catch { /* The value the drawing starts with is what counts. */ }
					}
					input.value = value;
				}
				if (inputs.length) redraw();
			}

			// An option can move many shapes at once. Compare them before and after, then move the numbers between.
			const PLACED = ["x", "y", "width", "height", "cx", "cy", "r", "rx", "ry", "x1", "y1", "x2", "y2", "d", "points", "transform", "opacity"];
			const NUMBERS = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
			const calm = matchMedia("(prefers-reduced-motion: reduce)");
			let glide = null;
			const place = () => [...document.querySelectorAll("body svg:not(.dshe-lines) *")].map(element => ({ element, at: PLACED.map(name => element.getAttribute(name)) }));
			function endGlide() {
				if (!glide) return;
				cancelAnimationFrame(glide.frame);
				for (const { element, name, to } of glide.moves) element.setAttribute(name, to);
				glide = null;
			}
			function glideTo(change) {
				const before = place();
				endGlide();
				change();
				const after = place(), moves = [];
				if (calm.matches || before.length !== after.length || after.some((item, i) => item.element.tagName !== before[i].element.tagName)) return;
				after.forEach((item, i) => PLACED.forEach((name, n) => {
					const from = before[i].at[n], to = item.at[n];
					if (from === to || !from || !to || from.replace(NUMBERS, "#") !== to.replace(NUMBERS, "#") || (name === "d" && /a/i.test(to))) return;
					const a = from.match(NUMBERS), b = to.match(NUMBERS);
					if (a) moves.push({ element: item.element, name, to, a: a.map(Number), b: b.map(Number) });
				}));
				if (!moves.length) return;
				const begin = performance.now();
				const step = now => {
					const part = Math.max(0, now - begin) / 350, eased = 1 - (1 - part) ** 3;
					if (part >= 1) return endGlide();
					for (const { element, name, to, a, b } of moves) {
						let n = 0;
						element.setAttribute(name, to.replace(NUMBERS, (_, at) => {
							const value = +(a[n] + (b[n] - a[n++]) * eased).toFixed(3);
							return (at && /[\d.]/.test(to[at - 1]) ? " " : "") + value;
						}));
					}
					glide.frame = requestAnimationFrame(step);
				};
				glide = { moves };
				step(begin);
			}

			// Play is a slider that moves by itself, so every moment can also be reached by hand.
			let playing = null, moving = false;
			function stopPlay() {
				if (!playing) return;
				cancelAnimationFrame(playing.frame);
				playing.button.textContent = start.copy.play;
				playing = null;
			}
			function startPlay(input, button) {
				stopPlay();
				const low = Number(input.min || 0), high = Number(input.max || 100), loop = input.hasAttribute("data-loop");
				const span = (Number(input.dataset.play) || 5) * 1000;
				let at = Number(input.value), last = 0;
				if (at >= high) at = low;
				const run = playing = { input, button };
				button.textContent = start.copy.pause;
				const step = now => {
					if (last) at += (high - low) * Math.min(now - last, 100) / span;
					last = now;
					const done = at >= high;
					if (done) at = loop ? low : high;
					const before = input.value;
					input.value = at;
					if (input.value !== before) {
						moving = true;
						try { input.dispatchEvent(new Event("input", { bubbles: true })); }
						finally { moving = false; }
					}
					if (playing !== run) return;
					if (done && !loop) return stopPlay();
					run.frame = requestAnimationFrame(step);
				};
				run.frame = requestAnimationFrame(step);
			}

			const make = (tag, className, ...kids) => { const element = document.createElement(tag); element.className = className; element.append(...kids); return element; };
			function shown(input) {
				const [, currency, rest] = /^(\p{Sc}?)(.*)$/u.exec(input.dataset.unit || ""), places = (input.step.split(".")[1] || "").length, digits = currency && places ? Math.max(2, places) : places;
				const number = Number(input.value).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
				return currency + number + (rest && !/^[%°/]/.test(rest) ? " " : "") + rest;
			}
			const outputs = new Map();
			/** An input with a title gets its name, value and buttons here. Without one the reply's own markup stays as it is. */
			function dress(input) {
				const title = input.title, slider = input.type === "range";
				if (slider) {
					// Browsers count in whole steps unless told otherwise, which leaves a slider from 0 to 1 with two positions.
					const range = Number(input.max || 100) - Number(input.min || 0);
					if (!input.hasAttribute("step") && range > 0 && (range <= 10 || !Number.isInteger(range))) input.step = String(10 ** Math.floor(Math.log10(range / 50)));
					input.value = input.getAttribute("value") ?? input.value;
				}
				const button = slider && input.hasAttribute("data-play") ? make("button", "dshe-play", start.copy.play) : null;
				if (button) {
					button.type = "button";
					button.onclick = () => playing?.input === input ? stopPlay() : startPlay(input, button);
				}
				if (!title) { if (button) input.after(button); return; }
				input.removeAttribute("title");
				input.setAttribute("aria-label", title);
				const spot = document.createComment("");
				input.before(spot);
				if (input.type === "checkbox" || input.type === "radio") return spot.replaceWith(make("label", "dshe-check", input, title));
				const name = make("div", "dshe-name", make("span", "", title));
				if (slider) { const value = make("output", ""); outputs.set(input, value); name.append(value); }
				const box = make("div", "dshe-control", name);
				spot.replaceWith(box);
				const options = [...(input.options ?? [])];
				if (options.length && options.length < 5) box.append(input, choices(input, title));
				else box.append(make("div", "dshe-row", input, ...(button ? [button] : [])));
			}
			/** A few options are quicker to compare as buttons. The select keeps the choice. */
			function choices(input, title) {
				const options = [...input.options], buttons = options.map(option => {
					const pick = make("button", "", option.text);
					pick.type = "button";
					pick.onclick = () => { if (input.value !== option.value) { input.value = option.value; input.dispatchEvent(new Event("input", { bubbles: true })); } };
					return pick;
				});
				const group = make("div", "dshe-options", ...buttons);
				group.setAttribute("role", "group");
				group.setAttribute("aria-label", title);
				input.hidden = true;
				input.style.display = "none";
				outputs.set(input, { set textContent(_) { buttons.forEach((pick, i) => pick.setAttribute("aria-pressed", String(options[i].selected))); } });
				return group;
			}
			/** Views of one thing take turns, and buttons with their names switch between them. The others are only clipped, so that they follow the inputs and get their names as well. */
			let turn = () => {};
			function views() {
				const parts = [...document.querySelectorAll("[data-view]")].filter(part => part.dataset.view.trim()), nameFor = part => part.dataset.view.trim(), names = [...new Set(parts.map(nameFor))];
				if (names.length < 2) return;
				const input = make("select", "", ...names.map(name => new Option(name, name))), box = make("div", "dshe-control dshe-views");
				input.name = document.querySelector('[name="view"]') ? "dshe-view" : "view";
				input.setAttribute("aria-label", start.title || names[0]);
				(parts[0].parentElement.closest("svg") ?? parts[0]).before(box);
				box.append(input, ...names.length < 5 ? [choices(input, start.title || names[0])] : []);
				// An SVG without height has no scale to place names with.
				parts.forEach((part, i) => { if (part.matches("svg")) { const box = make("div", ""); box.dataset.view = part.dataset.view; part.before(box); box.append(part); parts[i] = box; } });
				turn = () => {
					for (const part of parts) { const away = nameFor(part) !== input.value; part.classList.toggle("dshe-away", away); part.toggleAttribute("inert", away); }
					if (drawn && parts.some(part => part.closest("svg"))) fit();
				};
			}
			const label = () => {
				turn();
				for (const [input, output] of outputs) output.textContent = input.type === "range" ? shown(input) : "";
				each("input[type=range]", input => { const low = Number(input.min || 0); input.style.setProperty("--at", (input.value - low) / (Number(input.max || 100) - low || 1)); });
			};

			addEventListener("input", event => {
				const input = event.target;
				if (!input.matches?.(INPUTS)) return;
				if (!moving) stopPlay();
				label();
				if (/^(range|number)$/.test(input.type)) { endGlide(); redraw(); }
				else glideTo(redraw);
				send({ values: read() });
			});
			addEventListener("message", event => {
				if (event.source !== page || !event.data?.dsheTheme) return;
				applyTheme(event.data.dsheTheme);
				endGlide();
				redraw();
				each("body svg", outline);
				showNames();
			});
			// The frame has nowhere to go: following a link would only replace the drawing.
			addEventListener("click", event => { if (event.target.closest?.("a[href]:not([href^='#'])")) event.preventDefault(); });
			document.addEventListener("visibilitychange", () => { if (document.hidden) stopPlay(); });
			// Labels often lie across a line. On top and outlined in the color behind them they stay readable.
			const outline = svg => {
				svg.querySelectorAll("text").forEach(text => { if (text.nextElementSibling && /^(svg|g)$/.test(text.parentNode.localName)) text.parentNode.append(text); });
				svg.querySelectorAll("text").forEach(text => {
					text.classList.remove("dshe-clear", "dshe-black", "dshe-white");
					text.style.setProperty("--ground", "var(--surface)");
					text.classList.add("dshe-clear");
					const at = text.getBoundingClientRect(), x = at.left + at.width / 2, y = at.top + at.height / 2;
					let inside = true;
					const ground = behind(svg, x, y, paint(getComputedStyle(text).stroke), box => { inside &&= at.left >= box.left && at.right <= box.right && at.top >= box.top && at.bottom <= box.bottom; });
					text.classList.toggle("dshe-clear", Boolean(ground && inside && !ground.rough));
					if (!ground) return;
					text.style.setProperty("--ground", shade(ground));
					// A label in nearly the color behind it would be invisible. Soft colors that can be read stay the way they were chosen.
					const style = getComputedStyle(text), ink = paint(style.fill, style.fillOpacity * style.opacity);
					if (ink?.[3] > 0.1 && contrast(over(ink, ground), ground) < 2.2) text.classList.add(contrast([1, 1, 1], ground) > 3.5 ? "dshe-white" : "dshe-black");
				});
			};
			/** The color at a point of the screen, or undefined where it cannot be told. It is a rough one on a gradient. */
			const behind = (svg, x, y, ground = paint(getComputedStyle(svg).backgroundColor), seen) => {
				if (ground?.[3] === 0) { const own = getComputedStyle(svg).getPropertyValue("--surface"); ground = paint(own) ?? hex(own); }
				let rough = false;
				svg.querySelectorAll("rect,circle,ellipse,polygon,path").forEach(shape => {
					const box = shape.getBoundingClientRect();
					if (x < box.left || x > box.right || y < box.top || y > box.bottom || shape.closest("defs,marker,clipPath,mask")) return;
					const style = getComputedStyle(shape), matrix = shape.getScreenCTM();
					if (style.fill === "none" || !matrix || !shape.isPointInFill(new DOMPoint(x, y).matrixTransform(matrix.inverse()))) return;
					const color = filling(style.fill, style.fillOpacity * style.opacity);
					rough = style.fill.startsWith("url") || (rough && color?.[3] < 1);
					ground = ground && color && over(color, ground);
					seen?.(box, shape);
				});
				return ground && Object.assign(ground, { rough });
			};
			const hex = color => /^#[\da-f]{6}$/i.test(color.trim()) ? [1, 3, 5].map(i => parseInt(color.trim().slice(i, i + 2), 16) / 255).concat(1) : undefined;
			const shade = color => "rgb(" + color.slice(0, 3).map(part => Math.round(part * 255)).join(" ") + ")";
			/** A computed color as red, green, blue and opacity from 0 to 1, or undefined for a gradient. */
			const paint = (color, opacity = 1) => {
				const [, kind, list] = /^(rgba?|color)\((.*)\)$/.exec(color) ?? [];
				if (!kind || (kind === "color" && !list.startsWith("srgb "))) return;
				const [red, green, blue, alpha = 1] = list.match(/(?<![\w.])-?[\d.]+(e-?\d+)?/g).map(Number), whole = kind === "color" ? 1 : 255;
				return [red / whole, green / whole, blue / whole, alpha * opacity];
			};
			const middle = colors => [0, 1, 2, 3].map(i => colors.reduce((sum, color) => sum + color[i], 0) / colors.length);
			/** The color of a fill, for a gradient the middle of its colors. */
			const filling = (fill, opacity) => {
				const id = /url\(["']?#([^"')]+)/.exec(fill)?.[1], stops = [...(id && document.getElementById(id)?.querySelectorAll("stop")) || []].map(stop => { const { stopColor, stopOpacity } = getComputedStyle(stop); return paint(stopColor, stopOpacity * opacity); });
				return stops.length && stops.every(Boolean) ? middle(stops) : paint(fill, opacity);
			};
			const over = (top, ground) => [0, 1, 2].map(i => top[i] * top[3] + ground[i] * (1 - top[3])).concat(1);
			const light = color => color.slice(0, 3).reduce((sum, part, i) => sum + [0.2126, 0.7152, 0.0722][i] * (part <= 0.04 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4), 0.05);
			const contrast = (a, b) => { const [dark, bright] = [light(a), light(b)].sort((x, y) => x - y); return bright / dark; };
			// Lines with arrows become a chart. The same words are the same box, so paths can split and meet again.
			// A graph is its two axes and formulas in x, so the numbers and the lines always agree.
			const graphs = [], formulas = [], NUMBER = "[-\u2212]?(?:\\d[\\d,]*\\.?\\d*|\\.\\d+)", SIGN = "([^\\s\\w.\u2212-]?)";
			const MANY = { k: 1e3, K: 1e3, M: 1e6, B: 1e9 }, TIMES = "([kKMB](?![\\p{L}/]))?";
			const RANGE = new RegExp("^(.*?)[\\s,(\\[]*(?:from\\s+)?" + SIGN + "(" + NUMBER + ")" + TIMES + "\\s*(?:to|\\.\\.+|\u2013|-)\\s*" + SIGN + "(" + NUMBER + ")" + TIMES + "\\s*([^)\\]]*)[)\\]]?$", "u");
			let trying = false;
			/** "Balance $0 to $5,000" or "Time 0 to 60 min". */
			const axisOf = text => {
				// "Years [0, 30]" says the same.
				const [, name, sign, first, some, , last, more, unit] = RANGE.exec(text.replace(/[[(]\s*([^\s,]+),\s+([^\s,]+)\s*[\])]\s*$/, "$1 to $2")) ?? [];
				if (!first) return { name: text, sign: "", unit: "" };
				const ends = [[first, some ?? more], [last, more]].map(([value, many]) => Number(value.replace("\u2212", "-").replace(/,/g, "")) * (MANY[many] ?? 1));
				return { name, sign, unit: unit.trim(), from: Math.min(...ends), to: Math.max(...ends) };
			};
			/** What people write in formulas, the way JavaScript reads it: 2x, x(x - 1), x^2, e^-x, ln, pi. */
			const scriptOf = text => text.replace(/\\d?frac\{([^{}]*)\}\{([^{}]*)\}/g, "(($1)/($2))").replace(/\\(?:left|right|[,;!])|\$(?=.*x)|\$$/g, "").replace(/\\(?:cdot|times)\b/g, "*").replace(/\\(?=[a-z])/g, "")
				.replace(/\{/g, "(").replace(/\}/g, ")").replace(/\u00b2/g, "^2").replace(/\u00b3/g, "^3").replace(/\u2212/g, "-").replace(/[\u00b7\u00d7]/g, "*").replace(/\u03c0|\bpi\b/g, "PI ").replace(/\u221a/g, "sqrt").replace(/\bln\b/g, "log").replace(/\^/g, "**")
				.replace(/(\d)e(?=\s*\*\*)/g, "$1*E").replace(/(^|[^\w.])e\b/g, "$1E").replace(/(^|[^\w.])((?:\d[\d.]*|\.\d+)(?:e[-+]?\d+)?)\s*(?!e[-+]?\d)(?=[a-zA-Z(])/g, "$1$2*").replace(/(\bPI\b|\bx\b|\))\s*(?=[a-zA-Z(])/g, "$1*")
				.replace(/(^|[(,+/?:<>=-]|(?:^|[^*])\*)(\s*)-(?=\s*[\w(.])/g, "$1$2-1*");
			/** The policy allows scripts in the page only, so a formula becomes one. What cannot be worked out is none. */
			const compile = text => {
				const at = formulas.push(null) - 1, script = document.createElement("script");
				window.dsheFormulas = formulas;
				script.textContent = "dsheFormulas[" + at + "] = (x, v) => { with (Math) with (v) return (" + scriptOf(text) + "); }";
				trying = true;
				document.head.append(script);
				trying = false;
				script.remove();
				try { formulas[at](1, read()); return formulas[at]; } catch { return null; }
			};
			/** "(0, 1) (2, 3)" as [[0,1],[2,3]], where brackets inside belong to the formulas. */
			const pointsOf = text => {
				const found = [], PAIR = "\\s*" + NUMBER + "\\s*[:=]\\s*" + NUMBER + "\\s*";
				// The same as "[[0, 1], [2, 3]]" or "0: 1, 2: 3".
				if (text.startsWith("[")) text = text.replace(/^\[\s*(?=[[(])/, "").replace(/([\])])\s*\]$/, "$1").replace(/\[/g, "(").replace(/\]/g, ")");
				if (new RegExp("^" + PAIR + "(?:[,;]" + PAIR + ")+$", "u").test(text)) text = text.split(/[,;]\s+/).map(pair => "(" + pair.replace(/[:=]/, ", ") + ")").join(" ");
				if (!text.startsWith("(")) return found;
				if (/\d,\s/.test(text)) text = text.replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
				let depth = 0, begin = 0, comma = false;
				for (let i = 0; i < text.length; i++) {
					if (text[i] === "(" && !depth++) { begin = i + 1; comma = false; }
					else if (text[i] === "," && depth === 1) comma = true;
					else if (text[i] === ")" && !--depth && comma) found.push("[" + text.slice(begin, i) + "]");
				}
				return found;
			};
			/** Round steps, and for ends that were given rather ones that meet both, such as 6 for the 24 hours of a day or 90 for a turn. */
			const ticksOf = (from, to, most, given) => {
				const least = (to - from) / most * 0.9, ten = 10 ** Math.floor(Math.log10(least)), whole = value => Math.abs(value - Math.round(value)) < 1e-6;
				const fits = parts => parts.map(part => part * ten).filter(step => step >= least && (whole(step) || !whole(from) || !whole(to) || to - from < most));
				const meets = step => (to - from) / step > 2.9 && whole(from / step) && whole(to / step), usual = fits([1, 2, 2.5, 5, 10, 20]);
				const others = [...fits([1.5, 3, 4, 6]), ...[45, 90, 180].filter(step => step >= least && to <= 720)];
				const step = given && (usual.find(meets) ?? others.find(step => whole(step) && meets(step))) || usual[0], first = Math.ceil(from / step - 1e-6);
				return Array.from({ length: Math.floor(to / step + 1e-6) - first + 1 }, (_, i) => +((first + i) * step).toPrecision(12));
			};
			function graph(host) {
				const axes = { x: null, y: { name: "", sign: "", unit: "" } }, items = [], notes = [];
				for (const line of host.textContent.split("\n")) {
					const [, name, text] = /^\s*([^:]+?)\s*:\s*(.+?)\s*$/.exec(line) ?? /^\s*([^=]+?)\s*=\s*(.+?)\s*$/.exec(line) ?? [], key = name?.toLowerCase();
					if (!name) continue;
					// "y = 2x + 1" is a curve and not the axis.
					const formula = key === "y" && !/\bto\b|\.\./.test(text) && /(^|[^\p{L}])x\b/u.test(text);
					if ((key === "x" || key === "y") && !formula) { axes[key] = axisOf(text); continue; }
					const points = pointsOf(text), run = compile(points.length ? "[" + points + "]" : text.replace(/^\p{L}\w*\s*(?:\(\s*x\s*\)\s*)?=(?!=)\s*/u, "").replace(/(\d),(?=\d{3}(?!\d))/g, /\b(?:min|max|pow|hypot|atan2)\b/.test(text) ? "$&" : "$1"));
					if (run) items.push({ name: formula ? line.trim() : name, run, points: points.length }); else notes.push(line.trim());
				}
				const { x, y } = axes, curves = items.filter(item => item.points !== 1), marks = items.filter(item => item.points === 1);
				host.textContent = "";
				host.className = "dshe-graph";
				curves.forEach((item, i) => { item.color = "var(--c" + (i % 6 + 1) + ")"; });
				if (curves.length > 1) { const key = add("dshe-legend", host); for (const item of curves) add("", key, item.name).style.setProperty("--c", item.color); }
				const svg = host.appendChild(document.createElementNS(TOOLS, "svg")), room = "dshe-room" + graphs.length, seen = [];
				if (notes.length) add("", host, notes.join(" "));
				const put = (tag, at, text) => {
					const item = svg.appendChild(document.createElementNS(TOOLS, tag));
					for (const name in at) item.setAttribute(name, at[name]);
					if (text) item.textContent = text;
					return item;
				};
				const near = axis => /^[%\u00b0]/.test(axis.unit), titleOf = axis => [axis.name, near(axis) ? "" : axis.unit].filter(Boolean).join(", ");
				const say = (axis, value, span) => (value < 0 ? "\u2212" : "") + axis.sign + Math.abs(value).toLocaleString("en-US", span >= 1e5 ? { notation: "compact" }
					: { maximumFractionDigits: 6, useGrouping: !(axis.from >= 1000 && axis.to < 2200 && !axis.sign) }) + (near(axis) ? axis.unit : "");
				/** Both ends of the upright axis and its steps. */
				const scale = heights => {
					const least = Math.min(...heights), most = Math.max(...heights), from = y.from ?? least, to = y.to ?? most, span = to - from;
					// Ends that nobody gave hold everything seen so far, so they stand still while a slider moves. Given ones grow if they are a little short, but not for a curve without end, and a zero is a floor.
					if (y.from === undefined || (y.from && least < from - span * 0.02 && least >= from - span)) seen.push(least);
					if (y.to === undefined || (most > to + span * 0.02 && most <= to + span)) seen.push(most);
					let low = Math.min(y.from ?? Infinity, ...seen), high = Math.max(y.to ?? -Infinity, ...seen);
					if (y.from === undefined && low > 0 && low < high * 0.4) low = 0;
					if (low === high) high = low + 1;
					if (low === y.from && high === y.to) return { low, high, ticks: ticksOf(low, high, 6, true) };
					const ticks = ticksOf(low, high, 6), step = ticks[1] - ticks[0];
					if (low !== y.from && ticks[0] > low + step * 1e-6) ticks.unshift(+(ticks[0] - step).toPrecision(12));
					if (high !== y.to && ticks[ticks.length - 1] < high - step * 1e-6) ticks.push(+(ticks[ticks.length - 1] + step).toPrecision(12));
					return { low: Math.min(low, ticks[0]), high: Math.max(high, ticks[ticks.length - 1]), ticks };
				};
				host.paint = () => {
					const v = read(), at = (item, value) => { try { return item.run(value, v); } catch { return undefined; } }, real = point => point?.every(Number.isFinite);
					const given = items.filter(item => item.points).flatMap(item => at(item) ?? []).filter(real).map(point => point[0]);
					const left = x.from ?? Math.min(0, ...given), right = x.to ?? Math.max(1, ...given);
					for (const item of items) item.at = item.points ? at(item) ?? [] : Array.from({ length: 241 }, (_, i) => { const value = left + (right - left) * i / 240; return [value, Number(at(item, value))]; });
					const heights = items.flatMap(item => item.at).filter(real).map(point => point[1]);
					if (!heights.length) return;
					const { low, high, ticks } = scale(heights), words = ticks.map(value => say(y, value, high - low));
					const wide = Math.max(200, Math.round(host.offsetWidth) || 330), tall = Math.round(Math.min(330, Math.max(210, wide * 0.62)));
					svg.textContent = "";
					svg.setAttribute("width", wide);
					svg.setAttribute("height", tall);
					const long = word => { const item = put("text", { class: "dshe-tick" }, word), length = item.getComputedTextLength(); item.remove(); return length; };
					const edge = { left: Math.ceil(Math.max(...words.map(long))) + 8, right: wide - Math.max(12, Math.ceil(long(say(x, right, right - left)) / 2)), top: titleOf(y) ? 26 : 10, bottom: tall - (titleOf(x) ? 42 : 24) };
					const toX = value => edge.left + (value - left) / (right - left) * (edge.right - edge.left), toY = value => edge.bottom - (value - low) / (high - low) * (edge.bottom - edge.top);
					ticks.forEach((value, i) => {
						put("path", { class: "dshe-grid", d: "M" + edge.left + " " + toY(value) + "H" + edge.right });
						put("text", { class: "dshe-tick", x: edge.left - 8, y: toY(value) + 4, "text-anchor": "end" }, words[i]);
					});
					for (const value of ticksOf(left, right, Math.max(3, Math.floor((edge.right - edge.left) / 62)), true)) {
						put("path", { class: "dshe-grid", d: "M" + toX(value) + " " + edge.bottom + "v4" });
						put("text", { class: "dshe-tick", x: toX(value), y: edge.bottom + 18, "text-anchor": "middle" }, say(x, value, right - left));
					}
					put("path", { class: "dshe-axis", d: "M" + edge.left + " " + toY(Math.min(high, Math.max(low, 0))) + "H" + edge.right });
					if (titleOf(y)) put("text", { class: "dshe-tick", y: 12 }, titleOf(y));
					if (titleOf(x)) put("text", { class: "dshe-tick", x: edge.right, y: tall - 4, "text-anchor": "end" }, titleOf(x));
					// Curves end at the frame, not in the numbers below it.
					put("clipPath", { id: room }).append(put("path", { d: "M" + edge.left + " " + (edge.top - 2) + "H" + (edge.right + 2) + "V" + (edge.bottom + 2) + "H" + edge.left }));
					const taken = [], inside = ([a, b]) => a >= left - 1e-9 && a <= right + 1e-9 && b >= low - 1e-9 && b <= high + 1e-9;
					for (const item of curves) {
						let path = "", before;
						for (const [a, b] of item.at) {
							const shown = Number.isFinite(b) && a >= left && a <= right + 1e-9;
							// A jump, as in a tangent, is no line.
							if (shown) path += (before === undefined || (!item.points && Math.abs(b - before) > (high - low) * 1.5) ? "M" : "L") + toX(a).toFixed(1) + " " + toY(Math.min(2 * high - low, Math.max(2 * low - high, b))).toFixed(1);
							if (shown) taken.push([toX(a), toY(b), toX(a), toY(b)]);
							before = shown ? b : undefined;
						}
						put("path", { class: "dshe-curve", d: path, stroke: item.color, "clip-path": "url(#" + room + ")" });
						if (item.points) for (const [a, b] of item.at.filter(inside)) put("circle", { cx: toX(a), cy: toY(b), r: 3.5, fill: item.color });
					}
					const dots = marks.filter(item => real(item.at[0]) && inside(item.at[0])).map(item => ({ name: item.name, a: toX(item.at[0][0]), b: toY(item.at[0][1]) }));
					for (const { a, b } of dots) { put("circle", { cx: a, cy: b, r: 5, class: "dshe-spot" }); taken.push([a - 6, b - 6, a + 6, b + 6]); }
					// A name stands beside its own dot, off the curves and the other names.
					for (const dot of dots) {
						const label = put("text", { class: "dshe-point", "text-anchor": "middle" }, dot.name), half = label.getComputedTextLength() / 2;
						let best;
						for (const far of [0, 7, 14, 22, 30]) for (const [dx, dy] of [[0, -1], [1, -1], [-1, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [0, 1]]) {
							const middle = Math.min(wide - half, Math.max(edge.left + half, dot.a + dx * (half + 10 + far))), base = dot.b + [-18 - far, 5, 24 + far][dy + 1], box = [middle - half, base - 13, middle + half, base + 4];
							const away = ({ a, b }) => Math.hypot(middle - a, base - 4 - b), out = Math.max(0, edge.top - box[1]) + Math.max(0, box[3] - edge.bottom);
							const hits = taken.filter(part => part[0] < box[2] + 2 && part[2] > box[0] - 2 && part[1] < box[3] + 2 && part[3] > box[1] - 2).length;
							const cost = out * 20 + hits * 6 + far + (dots.some(other => away(other) < away(dot)) ? 40 : 0);
							if (!best || cost < best.cost) best = { cost, middle, base, box };
						}
						label.setAttribute("x", best.middle);
						label.setAttribute("y", best.base);
						taken.push(best.box, best.box);
					}
				};
				graphs.push(host);
			}
			const charts = [], bare = (text = "") => text.replace(/\*\*|__|`/g, "").trim();
			/** The steps of a line, and between them what stands on its arrows: "Van ->|2 days| Mailbox". */
			const partsOf = line => {
				const parts = line.split(/\s*<?(?:-+>|=+>|→)\s*(?:\|([^|]*)\|\s*)?/).map((part, i) => ({ text: bare(part), says: i % 2 > 0 })).filter(({ text }) => text);
				const wrapped = parts.every(({ text, says }) => says || /^(".*"|\[.*\])$/.test(text));
				return wrapped ? parts.map(part => ({ ...part, text: part.says ? part.text : part.text.slice(1, -1).trim() })) : parts;
			};
			const stepsOf = line => partsOf(line).map(({ text }) => text);
			const add = (kind, inside, text) => { const item = document.createElement("div"); item.className = kind; if (text) item.textContent = text; inside.append(item); return item; };
			/** Few names that answer each other, as in "A -> B: hello" or "A -> hello -> B": here the order of the lines counts. */
			const exchange = (host, lines) => {
				const said = lines.map(line => {
					const parts = stepsOf(line), end = parts.length - 1, [, name, note] = /^(.+?):\s+(.+)$/.exec(parts[end]) ?? [];
					if (name) return end < 2 && { from: end ? parts[0] : name, to: name, text: [note] };
					return end > 1 && { from: parts[0], to: parts[end], text: parts.slice(1, -1) };
				});
				// Two lines without a colon are more likely a cycle.
				if (!said.every(Boolean) || (said.length < 3 && !lines.some(line => /:\s/.test(line)))) return false;
				const names = [...new Set(said.filter(({ from, to }) => from !== to).flatMap(({ from, to }) => [from, to]))], at = name => names.indexOf(name) + 1;
				if (!said.some(a => said.some(b => a.from !== a.to && a.from === b.to && a.to === b.from)) || said.some(({ from, text }) => !at(from) || text.some(at))) return false;
				host.className = "dshe-talk";
				host.style.setProperty("--n", names.length);
				const put = (kind, row, from, to) => { const item = add(kind, host); item.style.gridArea = row + "/" + from + "/auto/" + (to + 1); return item; };
				names.forEach((name, i) => {
					put("dshe-life", 1, i + 1, i + 1).style.gridRowEnd = said.length + 3;
					const head = put("box", 1, i + 1, i + 1);
					head.style.setProperty("--c", "var(--c" + (i % 6 + 1) + ")");
					// A web address breaks at its dots.
					for (const part of name.split(/(?=\.)/)) head.append(part, document.createElement("wbr"));
				});
				said.forEach(({ from, to, text }, i) => {
					const a = at(from), b = at(to), item = put("dshe-say" + (a === b ? " dshe-self" : a > b ? " dshe-back" : ""), i + 2, Math.min(a, b), Math.max(a, b));
					item.style.setProperty("--over", Math.abs(a - b) + 1);
					text.forEach(part => add("", item, part));
				});
				return true;
			};
			const chart = host => {
				const source = host.textContent.split("\n").filter(line => line.trim()), nodes = new Map(), back = [];
				host.textContent = "";
				if (exchange(host, source)) return;
				const node = text => {
					const [, name, inner, after] = /^(.+?)(?:\s*\(([^()]+)\)|:\s+(.+))?$/s.exec(text), key = name.toLowerCase();
					if (!nodes.has(key)) nodes.set(key, { key, name, next: [], from: [], rank: 0 });
					const step = nodes.get(key);
					step.note ??= inner ?? after;
					return step;
				};
				const link = (a, b) => { if (a !== b && !a.next.includes(b)) { a.next.push(b); b.from.push(a); } };
				const unlink = (a, b) => { a.next = a.next.filter(step => step !== b); b.from = b.from.filter(step => step !== a); };
				// What stands on an arrow is a step without a box, and another one each time.
				const said = text => { const step = { key: "\0" + nodes.size, name: text, says: true, next: [], from: [], rank: 0 }; nodes.set(step.key, step); return step; };
				for (const line of source) partsOf(line).map(({ text, says }) => says ? said(text) : node(text)).reduce((a, b) => (link(a, b), b));
				// A way back to an earlier step runs along the side and does not count for the order.
				const open = new Set(), done = new Set();
				const visit = step => {
					open.add(step);
					for (const to of step.next) if (open.has(to)) { unlink(step, to); back.push([step, to]); } else if (!done.has(to)) visit(to);
					open.delete(step);
					done.add(step);
				};
				for (const step of [...nodes.values()].sort((a, b) => a.from.length && !b.from.length ? 1 : b.from.length && !a.from.length ? -1 : 0)) if (!done.has(step)) visit(step);
				const reach = (step, seen = new Set()) => { if (!seen.has(step)) { seen.add(step); step.next.forEach(to => reach(to, seen)); } return seen; };
				const more = (long, short) => long.startsWith(short) && /^[\s,]/.test(long.slice(short.length));
				// A path that begins with nearly the words another one ends with goes on from there.
				const plain = [...nodes.values()].filter(step => !back.some(way => way.includes(step)));
				for (const start of plain.filter(step => !step.from.length)) {
					const near = plain.filter(end => nodes.has(end.key) && !end.next.length && end.from.length && !reach(start).has(end) && (more(end.key, start.key) || more(start.key, end.key)));
					if (near.length !== 1) continue;
					for (const to of start.next) { unlink(start, to); link(near[0], to); }
					if (start.name.length > near[0].name.length) near[0].name = start.name;
					near[0].note ??= start.note;
					nodes.delete(start.key);
				}
				const all = [...nodes.values()];
				for (const step of all) step.reach = reach(step);
				host.className = "dshe-chart";
				for (const step of all) {
					step.box = add(step.says ? "dshe-step dshe-says" : "box dshe-step", host, step.name);
					if (step.note) step.box.append(Object.assign(document.createElement("small"), { textContent: step.note }));
				}
				// Each path of the first fork has its own color up to where paths meet.
				const fork = all.find(step => step.next.length > 1);
				if (fork?.next.length < 7) for (const step of all) {
					const ways = fork.next.flatMap((to, i) => to.reach.has(step) ? [i + 1] : []);
					if (ways.length === 1) step.box.style.setProperty("--c", "var(--c" + ways[0] + ")");
				}
				const lines = document.createElementNS("http://www.w3.org/2000/svg", "svg");
				lines.setAttribute("class", "dshe-lines dshe-paths");
				host.append(lines);
				// Steps without any connection between them are charts of their own.
				const groups = [], group = new Map();
				const collect = (step, into) => { if (!group.has(step)) { group.set(step, into); into.push(step); for (const to of [...step.next, ...step.from, ...back.flatMap(([a, b]) => a === step ? [b] : b === step ? [a] : [])]) collect(to, into); } };
				for (const step of all) if (!group.has(step)) { groups.push([]); collect(step, groups[groups.length - 1]); }
				charts.push({ host, lines, groups: groups.map(steps => ({ steps: all.filter(step => steps.includes(step)), back: back.filter(([a]) => steps.includes(a)) })) });
			};

			const WIDTHS = [240, 200, 168, 142, 122, 106, 94, 84], LANE = 14;
			let gapOf = 12;
			const sum = values => values.reduce((all, value) => all + value, 0);
			/** What a line costs the reader: the longer, the harder it is to follow. */
			const far = length => length * 0.25 + Math.max(0, length - 120) * 0.6;
			/** Everything that hangs on this step alone. */
			const own = step => { const set = new Set([step]); for (let size = 0; size !== set.size;) { size = set.size; for (const one of set) for (const to of one.next) if (to.from.every(from => set.has(from))) set.add(to); } return set; };
			/** The steps in rows, with arrows only from one row to the next: longer ones pass the rows between through a gap of their own. Steps in `hung` have their paths below each other instead of side by side. */
			const plan = (group, room, hung, narrow = 0) => {
				const { steps, back } = group, nodes = new Map(steps.map(step => [step, { step, pad: 0, rank: 0, links: [] }])), order = steps.flatMap(step => step.next.map(to => [nodes.get(step), nodes.get(to)]));
				const hangs = new Map(), ties = [];
				for (const step of hung) {
					// What leads on to other steps comes last, and so does what is long.
					const long = set => set.size + ([...set].some(one => one.next.some(to => !set.has(to))) && steps.length);
					const kids = step.next.filter(to => to.from.length === 1).map(to => [to, own(to)]).sort((a, b) => long(a[1]) - long(b[1]));
					kids.forEach(([kid, set], i) => { const node = nodes.get(kid); node.set = [...set].map(one => nodes.get(one)); hangs.set(node, nodes.get(step)); for (const one of set) { nodes.get(one).pad += LANE; if (kids[i + 1]) ties.push([nodes.get(one), nodes.get(kids[i + 1][0])]); } });
				}
				for (let moved = true; moved;) { moved = false; for (const [a, b] of [...order, ...ties]) if (b.rank <= a.rank) { b.rank = a.rank + 1; moved = true; } }
				// What only feeds a later step stands right above it.
				for (const step of steps) if (!step.from.length) {
					const set = own(step), slack = Math.min(...[...order, ...ties].filter(([a, b]) => set.has(a.step) && !set.has(b.step)).map(([a, b]) => b.rank - a.rank - 1));
					if (slack > 0 && slack < Infinity) for (const one of set) nodes.get(one).rank += slack;
				}
				const rows = Array.from({ length: Math.max(...[...nodes.values()].map(node => node.rank)) + 1 }, () => []), edges = [];
				// A step stands in the middle of the paths it splits into or brings together, rather than close to what is on its other side.
				const join = (a, b, weight) => { a.links.push([b, weight === 1 && a.step.from.length > 1 ? 0.2 : weight]); b.links.push([a, weight === 1 && b.step.next.length > 1 ? 0.2 : weight]); };
				const seen = new Set();
				const enter = node => {
					if (seen.has(node)) return;
					seen.add(node);
					rows[node.rank].push(node);
					for (const to of node.step.next.map(to => nodes.get(to))) {
						if (hangs.get(to) === node) { enter(to); continue; }
						const way = [node];
						for (let rank = node.rank + 1; rank < to.rank; rank++) { const pass = { rank, pad: 0, w: 0, h: 0, links: [] }; rows[rank].push(pass); way.push(pass); }
						way.push(to);
						way.slice(1).forEach((item, i) => join(way[i], item, item.step && way[i].step ? (to.step.from.length === 1 && node.step.next.length === 1 ? 12 : 1) : item.step || way[i].step ? 2 : 12));
						edges.push(way);
						enter(to);
					}
				};
				steps.filter(step => !step.from.length).forEach(step => enter(nodes.get(step)));
				// The line along such paths needs its place in the rows as well.
				for (const [a, b] of [...ties, ...[...hangs].map(([kid, parent]) => [parent, kid])]) if (b.rank === a.rank + 1) join(a, b, 0);
				// Rows in the order with the fewest crossings, and in the order they were written where that makes no difference.
				const number = () => rows.forEach(row => row.forEach((item, i) => { item.at = i; }));
				const pairs = () => rows.map((row, rank) => row.flatMap(item => item.links.filter(([to]) => to.rank === rank + 1).map(([to]) => [item.at, to.at])));
				const crossings = () => sum(pairs().map(list => list.reduce((count, [a, b], i) => count + list.slice(i + 1).filter(([c, d]) => (a - c) * (b - d) < 0).length, 0)));
				number();
				let crossed = crossings(), best = rows.map(row => [...row]);
				for (let round = 0; round < 8 && crossed; round++) {
					for (const row of round % 2 ? [...rows].reverse() : rows) {
						const side = round % 2 ? 1 : -1, key = new Map(row.map(item => { const near = item.links.filter(([to]) => to.rank === item.rank + side).map(([to]) => (to.at + 0.5) / rows[to.rank].length); return [item, near.length ? sum(near) / near.length : (item.at + 0.5) / row.length]; }));
						row.sort((a, b) => key.get(a) - key.get(b));
						row.forEach((item, i) => { item.at = i; });
					}
					const now = crossings();
					if (now < crossed) { crossed = now; best = rows.map(row => [...row]); }
				}
				best.forEach((row, rank) => { rows[rank] = row; });
				number();
				// Every row takes the widest boxes it has room for, or narrower ones where columns stand side by side.
				let cost = 0;
				const inner = room - (back.length && LANE + 7 * (back.length - 1)), gap = (a, b) => a.near ?? (a.step && b.step ? gapOf : 10);
				for (const row of rows) {
					const wide = i => sum(row.map((item, n) => (item.step ? item.step.sizes[i].w + item.pad : 0) + (n ? gap(row[n - 1], item) : 0)));
					let i = row.length > 1 ? narrow : 0;
					while (i < WIDTHS.length - 1 && wide(i) > inner) i++;
					if (wide(i) > inner) for (const item of row) item.near = 6;
					cost += Math.max(0, wide(i) - inner) * 40;
					for (const item of row) if (item.step) { Object.assign(item, item.step.sizes[i]); cost += item.cut * 60 + Math.max(0, item.lines - 2) * 15; }
				}
				// Each step moves towards the ones it is connected to, as far as its neighbors in the row allow.
				for (const row of rows) { let x = 0; row.forEach((item, i) => { x += i ? gap(row[i - 1], item) : 0; item.x = x + item.pad + item.w / 2; x += item.pad + item.w; }); row.forEach(item => { item.x += (inner - x) / 2; }); }
				const kids = new Map([...hangs].map(([, parent]) => [parent, [...hangs].filter(([, one]) => one === parent).map(([kid]) => kid)]));
				const left = item => item.x - item.w / 2, right = item => item.x + item.w / 2;
				// Paths below each other have one edge, a little to the right of where the step above them begins.
				const edge = kid => Math.min(...kid.set.map(left)), common = parent => { const list = [left(parent), ...kids.get(parent).map(kid => edge(kid) - LANE - 6)]; return sum(list) / list.length; };
				for (let round = 0; round < 40; round++) for (const row of round % 2 ? [...rows].reverse() : rows) {
					let offset = 0;
					const blocks = [], offsets = [];
					row.forEach((item, i) => {
						offset += i ? row[i - 1].w / 2 + gap(row[i - 1], item) + item.pad + item.w / 2 : 0;
						offsets.push(offset);
						const pulls = item.links.map(([to, weight]) => [to.x, weight]);
						const parent = hangs.get(item);
						if (parent) pulls.push([item.x + common(parent) + LANE + 6 - edge(item), 12]);
						if (kids.has(item)) pulls.push([common(item) + item.w / 2, 12]);
						const weight = sum(pulls.map(([, pull]) => pull)) || 1;
						let block = { from: i, weight, at: (pulls.length ? sum(pulls.map(([x, pull]) => x * pull)) / weight : item.x) - offset };
						while (blocks.length && blocks[blocks.length - 1].at > block.at) { const before = blocks.pop(), both = before.weight + block.weight; block = { from: before.from, weight: both, at: (before.at * before.weight + block.at * block.weight) / both }; }
						blocks.push(block);
					});
					const low = row[0].pad + row[0].w / 2, high = Math.max(low, inner - offset - row[row.length - 1].w / 2);
					blocks.forEach((block, n) => { for (let i = block.from; i < (blocks[n + 1]?.from ?? row.length); i++) row[i].x = Math.min(high, Math.max(low, block.at)) + offsets[i]; });
				}
				// A line passes several rows straight where it can, if need be a little closer to a step.
				for (const way of edges) {
					const passes = way.slice(1, -1), low = Math.max(0, ...passes.map(({ rank, at }) => at ? right(rows[rank][at - 1]) + 10 : 0)), high = Math.min(inner, ...passes.map(({ rank, at }) => { const next = rows[rank][at + 1]; return next ? left(next) - next.pad - 10 : inner; }));
					const middle = sum(passes.map(({ x }) => x)) / passes.length;
					if (low <= high + 10) for (const pass of passes) pass.x = low > high ? (low + high) / 2 : Math.min(high, Math.max(low, middle));
				}
				// A line runs straight down where the steps it joins almost stand above each other.
				const ins = new Map(), outs = new Map(), put = (map, key, value) => map.set(key, [...map.get(key) ?? [], value]);
				const hops = edges.map(way => way.slice(1).map((to, i) => { put(outs, way[i], to); put(ins, to, way[i]); return { item: way[i], to }; }));
				const near = (x, places, most = 16) => places.filter(place => Math.abs(place - x) < most).sort((a, b) => Math.abs(a - x) - Math.abs(b - x))[0] ?? x;
				for (const [item, from] of ins) item.enter = from.length > 1 ? near(item.x, from.filter(one => outs.get(one).length === 1).map(one => one.x)) : item.x;
				for (const [item, to] of outs) item.leave = item.step ? near(item.x, to.map(one => one.enter), to.length > 1 ? 16 : Math.min(28, item.w / 2 - 12)) : item.x;
				// A way back runs along the nearer side.
				const lanes = { "-1": 0, 1: 0 }, loops = back.map(([last, first]) => {
					const a = nodes.get(last), b = nodes.get(first), between = rows.slice(b.rank, a.rank + 1).flat();
					const [way] = [1, -1].map(side => {
						const edge = side > 0 ? Math.max(...between.map(right)) : Math.min(...between.map(item => left(item) - item.pad)), lane = edge + side * (LANE + 7 * lanes[side]);
						const shut = item => rows[item.rank].some(other => other !== item && (other.x - item.x) * side > 0), out = item => side > 0 ? right(item) : left(item);
						return { a, b, lane, low: shut(a), high: shut(b), from: out(a), to: out(b), cost: Math.abs(lane - out(a)) + Math.abs(lane - out(b)) + (shut(a) + shut(b)) * 40 + lanes[side] * 10 };
					}).sort((one, two) => one.cost - two.cost);
					lanes[way.lane > way.a.x ? 1 : -1]++;
					return way;
				});
				// Lines that turn between two rows do so at a height of their own, unless they come from or lead to the same step.
				const turns = rows.map((row, rank) => {
					const bars = new Map(), bar = (key, from, to, move) => { const one = bars.get(key) ?? { tops: [], ends: [], moves: [] }; one.tops.push(from); one.ends.push(to); one.moves.push(move); bars.set(key, one); };
					for (const hop of hops.flat()) if (hop.item.rank === rank && Math.abs(hop.item.leave - hop.to.enter) > 0.5) bar(outs.get(hop.item).length > 1 ? hop.item : hop.to, hop.item.leave, hop.to.enter, hop);
					for (const loop of loops) {
						if (loop.low && loop.a.rank === rank) bar(loop, loop.a.x, loop.lane, loop);
						if (loop.high && loop.b.rank === rank + 1) bar(loop, loop.lane, loop.b.x, loop);
					}
					const list = [...bars.values()].map(one => ({ ...one, from: Math.min(...one.tops, ...one.ends), to: Math.max(...one.tops, ...one.ends) }));
					// What it costs to have one above another: lines on top of each other are worse than lines that cross.
					const over = (a, b) => { const hits = (places, one) => places.filter(x => x > one.from - 4 && x < one.to + 4).length; return hits(b.tops, a) + hits(a.ends, b) + 5 * a.ends.filter(x => b.tops.some(other => Math.abs(other - x) < 4)).length; };
					const sorted = [];
					for (const one of list) {
						const at = Array.from({ length: sorted.length + 1 }, (_, i) => [sum(sorted.map((other, n) => n < i ? over(other, one) : over(one, other))), i]).sort((a, b) => a[0] - b[0])[0][1];
						sorted.splice(at, 0, one);
					}
					sorted.forEach((one, i) => { one.level = Math.max(0, ...sorted.slice(0, i).filter(other => other.from < one.to + 8 && one.from < other.to + 8).map(other => other.level + 1)); });
					return sorted;
				});
				const level = turns.map(list => new Map(list.flatMap(one => one.moves.map(move => [move, one.level])))), deep = turns.map(list => Math.max(0, ...list.map(one => one.level)));
				// Heights: little where nothing but passing lines is between two rows.
				let y = loops.some(loop => loop.high && !loop.b.rank) ? 13 : 0;
				const bands = rows.map((row, rank) => {
					const high = Math.max(...row.map(item => item.h)), joined = row.some(item => (outs.get(item) ?? []).some(to => item.step || to.step)) || turns[rank].length;
					const band = { top: y, bottom: y + high };
					for (const item of row) { item.h = item.h < high * 0.6 ? item.h : high; item.top = y + (high - item.h) / 2; item.bottom = item.top + item.h; }
					const says = [row, rows[rank + 1] ?? []].some(row => row.length && row.every(item => !item.step || item.step.says));
					y += high + (joined ? (says && !turns[rank].length ? 14 : rows.length > 7 ? 20 : 28) + deep[rank] * 8 : 10);
					return band;
				});
				const last = rows.length - 1, height = bands[last].bottom, turn = (rank, move) => rank < 0 ? 0 : bands[rank].bottom + 13 + level[rank].get(move) * 8;
				cost += height + hung.length * 60 + sum(edges.map(way => far(sum(way.slice(1).map((item, i) => Math.abs(item.x - way[i].x))) + bands[way[way.length - 1].rank].top - bands[way[0].rank].bottom - 26)));
				const paths = hops.map(way => Object.assign([[way[0].item.leave, way[0].item.bottom],
					...way.flatMap(hop => { const at = level[hop.item.rank].has(hop) && turn(hop.item.rank, hop); return at ? [[hop.item.leave, at], [hop.to.enter, at]] : []; }),
					[way[way.length - 1].to.enter, way[way.length - 1].to.top]], { headless: way[way.length - 1].to.step?.says }));
				for (const [kid, parent] of hangs) {
					// The line leaves below the step where that is left of its paths, else at its side.
					const near = Math.min(...kids.get(parent).map(edge)), beside = left(parent) > near - 17, lane = beside ? Math.min(near - 12, left(parent) - 5) : Math.max(near - 16, left(parent) + 8), middle = (kid.top + kid.bottom) / 2, start = (parent.top + parent.bottom) / 2;
					paths.push(Object.assign([...beside ? [[left(parent), start], [lane, start]] : [[lane, parent.bottom]], [lane, middle], [left(kid), middle]], { headless: kid.step?.says }));
					cost += far(middle - parent.bottom);
					if (rows.slice(parent.rank, kid.rank + 1).some(row => row.some(item => item !== parent && left(item) < lane && right(item) > lane))) cost += 500;
				}
				const middle = item => (item.top + item.bottom) / 2;
				for (const loop of loops) {
					const { a, b, lane, low, high, from, to } = loop, under = low && turn(a.rank, loop), over = high && turn(b.rank - 1, loop);
					cost += far(loop.cost);
					paths.push([...low ? [[a.x, a.bottom], [a.x, under], [lane, under]] : [[from, middle(a)], [lane, middle(a)]], ...high ? [[lane, over], [b.x, over], [b.x, b.top]] : [[lane, middle(b)], [to, middle(b)]]]);
				}
				const side = ([ax, ay], [bx, by], [cx, cy]) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
				const cross = (one, two) => one.slice(1).some((b, i) => two.slice(1).some((d, j) => side(one[i], b, two[j]) * side(one[i], b, d) < 0 && side(two[j], d, one[i]) * side(two[j], d, b) < 0));
				cost += sum(paths.map((path, i) => paths.slice(0, i).filter(other => cross(path, other)).length)) * 50;
				const across = [...rows.flat().flatMap(item => [left(item) - item.pad, right(item)]), ...paths.flat().map(([x]) => x)];
				const from = Math.min(...across);
				return { cost, height: height + (turns[last].length && 14 + deep[last] * 8), width: Math.max(...across) - from, from, paths, nodes: [...nodes.values()], group };
			};
			/** A line with rounded corners. */
			const bent = points => points.slice(1, -1).reduce((path, at, i) => {
				const ends = [points[i], points[i + 2]].map(to => ({ to, size: Math.hypot(to[0] - at[0], to[1] - at[1]) || 1 })), r = Math.min(9, ...ends.map(({ size }) => size / 2));
				const [from, to] = ends.map(({ to, size }) => at.map((value, axis) => value + (to[axis] - value) / size * r));
				return path + "L" + from + "Q" + at + "," + to;
			}, "M" + points[0]) + "L" + points[points.length - 1];
			/** A chart that is too wide gets smaller words before it scrolls. */
			const layout = chart => { for (const size of [14, 12.5, 11]) if (lay(chart, size)) break; };
			const lay = ({ host, lines, groups }, size) => {
				const pad = size < 14 ? 7 : 12;
				gapOf = pad;
				host.style.width = "";
				host.style.setProperty("--size", size + "px");
				host.style.setProperty("--pad", pad + "px");
				const room = host.clientWidth, steps = groups.flatMap(group => group.steps), text = document.createRange();
				for (const { box } of steps) box.removeAttribute("data-set");
				for (const step of steps) step.sizes = [];
				for (const most of WIDTHS) {
					host.style.setProperty("--most", Math.min(most * size / 14, room) + "px");
					for (const step of steps) {
						// Wrapped text leaves room at its side, which the box does not need.
						const parts = [...step.box.childNodes].map(part => { text.selectNodeContents(part); return text.getBoundingClientRect(); });
						step.sizes.push({ w: Math.ceil(Math.max(...parts.map(part => part.width))) + 2 * pad, h: step.box.offsetHeight, lines: Math.round((step.box.offsetHeight - 16) / (size * 1.35)), cut: step.box.scrollWidth > step.box.clientWidth ? 1 : 0 });
					}
				}
				/** Paths go below each other only where that makes the whole chart easier to follow. */
				const within = (group, room) => {
					const forks = group.steps.filter(step => step.next.filter(to => to.from.length === 1).length > 1), choices = forks.length < 6 ? 2 ** forks.length : forks.length + 2;
					let best;
					for (let choice = 0; choice < choices; choice++) {
						const hung = forks.filter((_, i) => forks.length < 6 ? choice >> i & 1 : choice > forks.length || choice === i + 1);
						for (const narrow of hung.length ? [0, 3, 5] : [0]) { const now = plan(group, room, hung, narrow); if (!best || now.cost < best.cost) best = now; }
					}
					return best;
				};
				/** Only a chart that no layout fits becomes wider than the room, as little as possible. */
				const fit = (group, room) => {
					let best = within(group, room);
					for (const wide of [Math.min(room, 2 * room - best.width) - 2, ...[1.2, 1.45, 1.75, 2.1, 2.5, 3, 4, 5].map(more => room * more)]) {
						if (best.width <= room + 1) break;
						const now = within(group, wide);
						if (now.width <= room + 1 || now.cost + now.width * 0.4 < best.cost + best.width * 0.4) best = now;
					}
					return best;
				};
				// Separate charts stand next to each other where they have the room.
				const [rows] = [1, 2, 3].slice(0, Math.min(groups.length, room > 600 ? 3 : 2)).map(parts => {
					const plans = groups.map(group => parts > 1 ? within(group, (room - 32 * (parts - 1)) / parts) : fit(group, room)), rows = [];
					for (const one of plans) { const row = rows[rows.length - 1]; if (row && sum(row.map(({ width }) => width + 32)) + one.width <= room) row.push(one); else rows.push([one]); }
					return { rows, cost: sum(rows.map(row => Math.max(...row.map(one => one.height)) + 28)) + sum(plans.map(one => one.cost - one.height)) };
				}).sort((a, b) => a.cost - b.cost).map(({ rows }) => rows);
				let y = 0, path = "", fits = true;
				for (const row of rows) {
					if (row.length > 1) row.forEach((one, i) => { const again = within(one.group, room - sum(row.map(({ width }, n) => n === i ? 0 : width + 32))); if (again.cost < one.cost) row[i] = again; });
					const width = sum(row.map(one => one.width)) + 32 * (row.length - 1);
					if (width > room + 1) fits = false;
					if (!fits) host.style.width = Math.max(width, host.clientWidth) + "px";
					let x = Math.max(0, (room - width) / 2);
					for (const { nodes, from, width, paths } of row) {
						const move = ([px, py]) => [+(px - from + x).toFixed(1), +(py + y).toFixed(1)];
						for (const { step: { box }, x: middle, w, h, top: high } of nodes) {
							const [left, top] = move([middle - w / 2, high]);
							box.dataset.set = "";
							Object.assign(box.style, { left: left + "px", top: top + "px", width: w + "px", height: h + "px" });
						}
						for (const one of paths) {
							const way = one.map(move), [[bx], [ex, ey]] = way.slice(-2), side = Math.sign(ex - bx);
							path += '<path d="' + bent(way) + '"/>';
							if (!one.headless) path += '<path d="M' + (side ? [ex - 4.5 * side, ey - 4] : [ex - 4, ey - 4.5]) + "L" + [ex, ey] + "L" + (side ? [ex - 4.5 * side, ey + 4] : [ex + 4, ey - 4.5]) + '"/>';
						}
						x += width + 32;
					}
					y += Math.max(...row.map(one => one.height)) + 28;
				}
				host.style.height = y - 28 + "px";
				lines.innerHTML = path;
				return fits;
			};
			// Sentences do not read well in narrow columns. Such parts go below each other, as wide as the drawing.
			const stack = () => each(".row", row => {
				row.classList.remove("dshe-stack");
				const range = document.createRange();
				row.classList.toggle("dshe-stack", [...row.children].some(part => {
					if (part.querySelector("svg,canvas,input,table,.box")) return false;
					range.selectNodeContents(part);
					const text = range.getBoundingClientRect(), style = getComputedStyle(part);
					return text.height > 1.6 * (part.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
				}));
			});
			/** A drawing with too little room goes below what stands beside it. */
			const below = host => {
				for (let part = host; part.parentElement !== root; part = part.parentElement) {
					const at = part.getBoundingClientRect(), beside = other => { const { left, right, top, bottom, width } = other.getBoundingClientRect(); return other !== part && width && top < at.bottom && bottom > at.top && (left >= at.right || right <= at.left); };
					if (part.parentElement.matches("table,tbody,tr") || ![...part.parentElement.children].some(beside)) continue;
					part.parentElement.classList.add("dshe-below");
					return true;
				}
			};
			/** On a background that the drawing brings along, text that would be hard to read becomes white or black. */
			const suit = () => each("body svg:not(.dshe-lines),body [style*=background]:not(svg *,.bar,.box[style*='--c'])", part => {
				const both = part.parentNode.matches(".dshe-named") ? [part, part.parentNode] : [part];
				for (const item of both) { item.classList.remove("dshe-own"); item.style.removeProperty("--surface"); item.style.removeProperty("--text"); }
				const style = getComputedStyle(part), stops = [...style.backgroundImage.matchAll(/(?:rgba?|color)\([^()]*\)/g)].map(([color]) => paint(color)).filter(Boolean);
				const ground = stops.length ? middle(stops) : paint(style.backgroundColor);
				if (!(ground?.[3] > 0.5) || (part.matches(".scene") && shade(ground) === "rgb(235 235 233)")) return;
				const text = paint(style.color), readable = text && contrast(text, ground) >= 4.5;
				for (const item of both) {
					item.classList.add("dshe-own");
					item.style.setProperty("--surface", shade(ground));
					if (!readable) item.style.setProperty("--text", contrast([1, 1, 1], ground) > 3.5 ? "#fff" : "#000");
				}
			});
			// A part with data-label gets its name from here, in a place that is free: on the part, at the end of a line, or around the drawing with a thin line to it.
			// Positions are read once and the rest is arithmetic, so a slider can move a part and its name along.
			const named = new WeakMap();
			const DRAWN = "rect,circle,ellipse,polygon,polyline,path,line";
			// A part that a slider hides has no place, and neither has its name. Chrome takes SVG parts in a hidden group for visible.
			const visible = part => !part.closest("defs,marker,clipPath,mask") && part.getClientRects().length > 0 && part.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false;
			const tagged = svg => {
				// A group around a single shape is that shape.
				for (const group of svg.querySelectorAll("g[data-label]")) if (group.children.length === 1 && group.firstElementChild.matches(DRAWN)) { group.firstElementChild.dataset.label = group.dataset.label; delete group.dataset.label; }
				return [...svg.querySelectorAll("[data-label]")].filter(part => part.dataset.label.trim() && part.localName !== "text" && visible(part));
			};
			const isMeasure = part => { const { fill, markerStart, markerEnd } = getComputedStyle(part); return (part.localName === "line" || fill === "none") && markerStart !== "none" && markerEnd !== "none"; };
			/** Keeps names in their order and apart, each as near to where it wants to be as the others allow. */
			function spread(list, size, gap, start, end) {
				list.sort((a, b) => a.place - b.place || a.index - b.index);
				let edge = start;
				for (const item of list) { item.at = Math.max(item.want - item[size] / 2, edge); edge = item.at + item[size] + gap; }
				edge = end;
				for (const item of list.toReversed()) { item.at = Math.min(item.at, edge - item[size]); edge = item.at - gap; }
			}
			/** Puts the rulers back where the drawing has them. */
			const settle = known => { for (const part of known.moved ?? []) part.style.translate = ""; known.moved = null; };
			function nameParts(svg, fresh, air = 2) {
				const parts = tagged(svg);
				if (!parts.length && !named.has(svg)) return;
				let known = named.get(svg);
				if (!known) {
					const wrap = make("div", "dshe-named"), lines = document.createElementNS(TOOLS, "svg");
					lines.setAttribute("class", "dshe-lines");
					svg.replaceWith(wrap);
					wrap.append(svg, lines);
					named.set(svg, known = { wrap, lines, tags: new Map(), sides: new Map() });
				}
				const { wrap, lines, tags, sides } = known, scene = svg.matches(".scene"), wide = wrap.clientWidth;
				if (!wide) return;
				if (fresh) { sides.clear(); known.style = known.slim = known.scale = known.on = known.numbers = known.spots = known.close = known.kept = null; known.key?.remove(); }
				for (const [part, tag] of tags) if (!parts.includes(part)) { tag.remove(); tags.delete(part); }
				// A unit that all measures share is said once, at the longest one.
				const UNIT = /(\d\*?)\s?(mm|cm|m|km|in|ft)(?![\p{L}\d])/gu, long = part => { const { width, height } = part.getBoundingClientRect(); return Math.hypot(width, height); };
				const sizes = scene ? parts.filter(part => isMeasure(part) && part.dataset.label.match(UNIT)) : [], units = new Set(sizes.flatMap(part => [...part.dataset.label.matchAll(UNIT)].map(([, , unit], i) => i + unit)));
				const whole = sizes.length > 3 && units.size === 1 && sizes.reduce((most, part) => long(part) > long(most) ? part : most);
				settle(known);
				for (const part of parts) {
					if (!tags.has(part)) { tags.set(part, make("div", "dshe-tag")); wrap.append(tags.get(part)); }
					const tag = tags.get(part);
					const number = known.numbers?.get(part), text = number ? String(number) : whole && part !== whole && sizes.includes(part) ? part.dataset.label.replace(UNIT, "$1") : part.dataset.label;
					// A number and its unit stay on one line.
					const kept = text.replace(/(\d)\s(?=[×x/]|\p{L}{1,3}(?!\p{L}))|([×x/])\s(?=\d)/gu, "$1$2\u00a0");
					if (tag.textContent !== kept) tag.textContent = kept;
					tag.classList.toggle("dshe-number", Boolean(number));
					// Names beside a drawing are narrow, so that they leave it room. One at a line has more.
					const line = part.localName === "line" || getComputedStyle(part).fill === "none", measure = isMeasure(part);
					tag.style.width = "";
					const at = part.getBoundingClientRect(), upright = measure && at.height > at.width;
					tag.style.maxWidth = Math.min(measure ? 200 : 140, Math.round(upright ? Math.max(76, wide * 0.2) : wide * (measure || (line && !scene) ? 0.4 : scene ? 0.3 : 0.26))) + "px";
					tag.classList.toggle("dshe-measure", measure);
				}
				// A name in several lines is as wide as its longest one, so that it stands close to its part.
				const text = document.createRange(), wrapped = [...tags.values()].filter(tag => tag.offsetHeight > 24).map(tag => {
					text.selectNodeContents(tag);
					return [tag, Math.ceil(text.getBoundingClientRect().width * tag.offsetWidth / tag.getBoundingClientRect().width) + (tag.matches(".dshe-measure") ? 11 : 1)];
				});
				for (const [tag, width] of wrapped) tag.style.width = width + "px";
				// Everything in the units of the drawing.
				const view = svg.getScreenCTM(), inner = content(svg), width = inner[2] - inner[0], high = inner[3] - inner[1];
				if (!view || !(width > 0 && high > 0)) return;
				const inUnits = box => [(box.left - view.e) / view.a - inner[0], (box.top - view.f) / view.d - inner[1], (box.right - view.e) / view.a - inner[0], (box.bottom - view.f) / view.d - inner[1]];
				const drawing = [...svg.querySelectorAll(DRAWN)].filter(visible).slice(0, 400);
				const fromScreen = view.inverse(), toRoot = new Map(drawing.map(shape => [shape, fromScreen.multiply(shape.getScreenCTM())])), along = (part, share) => {
					// A shape without any size has no points along its edge.
					const box = part.getBBox(), at = (part.getTotalLength() ? part.getPointAtLength(part.getTotalLength() * Math.min(1, share)) : new DOMPoint(box.x, box.y)).matrixTransform(toRoot.get(part));
					return [at.x - inner[0], at.y - inner[1]];
				};
				// The browser leaves out how wide a line is drawn. That matters for a thick one, such as the handle of a mug.
				const thick = shape => { const { stroke, strokeWidth } = getComputedStyle(shape), { a, b } = toRoot.get(shape), half = stroke === "none" ? 0 : parseFloat(strokeWidth) * Math.hypot(a, b) / 2; return half * view.a > 1.5 ? half : 0; };
				const shapes = drawing.map(shape => { const half = thick(shape); return { shape, half, box: inUnits(shape.getBoundingClientRect()).map((value, i) => value + (i < 2 ? -half : half)) }; });
				const boxes = new Map(shapes.map(({ shape, box }) => [shape, box]));
				const items = parts.map((part, index) => {
					const tag = tags.get(part), style = getComputedStyle(part), heads = [style.markerStart, style.markerEnd], open = toRoot.has(part) && (part.localName === "line" || style.fill === "none");
					const item = { part, tag, index, number: known.numbers?.has(part), w: Math.ceil(tag.offsetWidth) + 1, h: tag.offsetHeight, box: inUnits(part.getBoundingClientRect()), kind: "part", open, pieces: drawing.filter(shape => part.contains(shape)).map(shape => ({ shape, box: boxes.get(shape), solid: getComputedStyle(shape).fill !== "none" && shape.localName !== "line", local: toRoot.get(shape).inverse() })) };
					if (open && heads.every(head => head !== "none")) Object.assign(item, { kind: "measure", from: along(part, 0), to: along(part, 1) });
					else if (open && heads.some(head => head !== "none")) { const last = heads[1] !== "none"; Object.assign(item, { kind: "tip", from: along(part, last ? 0.9 : 0.1), to: along(part, last ? 1 : 0) }); }
					else if (open && !scene) {
						// The right end of a curve, the upper end of a line that stands upright.
						const [a, b] = [along(part, 0), along(part, 1)], upright = Math.abs(a[0] - b[0]) * 4 < Math.abs(a[1] - b[1]);
						Object.assign(item, { kind: "end", to: (upright ? a[1] < b[1] : a[0] > b[0]) ? a : b });
					}
					else for (const { shape, box, half } of shapes) if (half && part.contains(shape)) item.box = item.box.map((value, i) => (i < 2 ? Math.min : Math.max)(value, box[i]));
					return item;
				});
				const small = item => !scene && item.kind === "part" && Math.max(item.box[2] - item.box[0], item.box[3] - item.box[1]) * view.a < 28;
				const ground = paint(getComputedStyle(svg).backgroundColor) ?? [0, 0, 0];
				const flood = ({ shape, box }) => {
					const { fill, stroke } = getComputedStyle(shape), most = stroke === "none" && (box[2] - box[0]) * (box[3] - box[1]) > width * high * 0.3 ? 1.6 : scene ? 1.3 : 0;
					return [fill, stroke].every(color => color === "none" || contrast(paint(color) ?? [0, 0, 0], ground) < most);
				};
				// Points along every edge tell whether a name would lie on something. The edge of a pale wall behind it all does not matter, nor do faint lines on it.
				const edges = scene || items.some(item => item.kind !== "part" || small(item)) ? shapes.filter(one => !flood(one)).slice(0, 120).flatMap(({ shape, half, box }) => { const level = [box[2] - box[0] < 0.5, box[3] - box[1] < 0.5], steps = Math.min(scene && shapes.length <= 60 ? 120 : 48, Math.max(8, Math.round((box[2] - box[0] + box[3] - box[1]) * view.a / 7))); return Array.from({ length: steps + 1 }, (_, i) => Object.assign(along(shape, i / steps), { shape, level, half })); }) : [];
				// There are thousands of points and hundreds of places to try, so each looks only at the points around it.
				const CELL = Math.max(width, high) / 40, cells = new Map(), thickest = Math.max(0, ...shapes.map(({ half }) => half)), cell = value => Math.floor(value / CELL);
				for (const at of edges) { const key = cell(at[0]) + cell(at[1]) * 1e3; if (cells.has(key)) cells.get(key).push(at); else cells.set(key, [at]); }
				/** A name would lie on an edge there. */
				const edged = (scale, a, b, c, d) => {
					for (let y = cell(b / scale - thickest); y <= cell(d / scale + thickest); y++) for (let x = cell(a / scale - thickest); x <= cell(c / scale + thickest); x++)
						for (const at of cells.get(x + y * 1e3) ?? []) if ((at[0] + at.half) * scale > a && (at[0] - at.half) * scale < c && (at[1] + at.half) * scale > b && (at[1] - at.half) * scale < d) return true;
					return false;
				};
				const filled = ({ pieces }, x, y) => pieces.some(({ shape, box, solid, local }) => solid && x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] && shape.isPointInFill(new DOMPoint(x + inner[0], y + inner[1]).matrixTransform(local)));
				const words = labels(svg).map(text => inUnits(text.getBoundingClientRect())).filter(box => box[3] > box[1]);
				const GAP = 16, AIR = 7;
				// A measure stands on open ground rather than on a thing.
				const things = shapes.filter(one => getComputedStyle(one.shape).fill !== "none" && one.shape.localName !== "line" && (one.box[2] - one.box[0]) * (one.box[3] - one.box[1]) < width * high * 0.3).map(({ box }) => box);

				// A drawing with many measures may be larger, together with the ones it shares its scale with.
				const detailed = scene && [...document.querySelectorAll("svg[viewBox]")].some(other => given.get(other)?.join() === given.get(svg)?.join() && tagged(other).filter(isMeasure).length > 3);
				const all = items.filter(item => item.kind === "part");
				const holds = (one, two) => one.box[0] <= two.box[0] && one.box[1] <= two.box[1] && one.box[2] >= two.box[2] && one.box[3] >= two.box[3];
				// A wall or a room is the ground of what it holds.
				const grounds = all.filter(one => all.filter(two => two !== one && holds(one, two)).length > 1);
				// Measures on one line are read together, as on a ruler. Rows come first, and those near the drawing before the others.
				const rulers = [];
				if (scene) for (const item of items.filter(item => item.kind === "measure")) {
					const { from, to } = item, low = Math.abs(to[0] - from[0]) >= Math.abs(to[1] - from[1]) ? 0 : 1, line = from[1 - low];
					if (Math.abs(to[1 - low] - line) * view.a > 2) continue;
					const known = rulers.find(ruler => ruler.low === low && Math.abs(ruler.line - line) * view.a < 3);
					Object.assign(item, { start: Math.min(from[low], to[low]), end: Math.max(from[low], to[low]) });
					if (known) known.row.push(item);
					else rulers.push({ low, line, row: [item], side: line > (low ? width : high) / 2 ? 1 : -1, away: Math.abs(line - (low ? width : high) / 2) });
				}
				for (const ruler of rulers) for (const item of ruler.row) item.ruler = ruler;
				for (const ruler of rulers) Object.assign(ruler, { start: Math.min(...ruler.row.map(item => item.start)), end: Math.max(...ruler.row.map(item => item.end)) });
				for (const at of edges) if (rulers.length) at.ruler = items.some(item => item.ruler && item.part === at.shape);
				rulers.sort((a, b) => (a.row.length < 2) - (b.row.length < 2) || a.away - b.away);

				/** Where every name goes at this scale, in pixels from the corner of the drawing, and the room that takes on each side. */
				const layout = (scale, style, slim = known.slim) => {
					const put = [], out = [0, 0, 0, 0], W = width * scale, H = high * scale, moved = new Map();
					const claim = (x, y, w, h) => { out[0] = Math.max(out[0], -x); out[1] = Math.max(out[1], -y); out[2] = Math.max(out[2], x + w - W); out[3] = Math.max(out[3], y + h - H); };
					const fixed = (item, x, y, more) => { put.push({ item, x, y, ...more }); claim(x, y, item.w, item.h); };
					const around = [];
					// The drawing's own text grows to a readable size once the names have their places.
					const own = words.map(([left, top, right, bottom]) => { const more = Math.max(0, SMALLEST * 1.2 / (bottom - top) / scale - 1) / 2, w = (right - left) * more, h = (bottom - top) * more; return [left - w, top - h, right + w, bottom + h]; }), texts = own.map(box => box.map(value => value * scale));
					const margin = scene ? 1 : 0;
					const crossings = (item, x, y) => {
						const left = x - 2, right = x + item.w + 2, top = y - margin, bottom = y + item.h + margin;
						let count = 0;
						for (const at of edges) {
							const by = at.ruler ? moved.get(at.shape) : undefined, px = at[0] * scale + (by ? by[0] : 0), py = at[1] * scale + (by ? by[1] : 0);
							if (px <= left || px >= right || py <= top || py >= bottom || (item.kind === "measure" && at.shape === item.part)) continue;
							// The other rulers find their place around the numbers, and lines from a ruler to the drawing make way for them.
							if (!item.ruler || (!at.level[item.ruler.low] && (!at.ruler || moved.has(at.shape)))) count++;
						}
						return count;
					};
					/** How much a name would lie on there. */
					const onto = (item, x, y, lines = crossings(item, x, y)) => {
						const over = box => x + item.w - 2 > box[0] * scale && x + 2 < box[2] * scale && y + item.h - 2 > box[1] * scale && y + 2 < box[3] * scale;
						return lines + own.filter(over).length * 30 + put.filter(other => other.x < x + item.w + 4 && other.x + other.item.w + 4 > x && other.y < y + item.h && other.y + other.item.h > y).length * 30
							+ (item.kind === "measure" && things.some(over) ? 3 : 0);
					};
					/** Puts the name at the center where it lies on the least, or around the drawing if every one is taken. The first ones and those with a low cost come first. */
					const best = (item, centers) => {
						let least = Infinity, choice;
						for (const [cx, cy, cost, on] of centers.map(([cx, cy, cost = 0, on], i) => [cx, cy, cost + i * (item.kind === "measure" ? 0.02 : 0.4), on]).sort((a, b) => a[2] - b[2])) {
							if (cost >= least) break;
							const x = cx - item.w / 2, y = cy - item.h / 2;
							const lines = crossings(item, x, y), hits = cost + onto(item, x, y, lines);
							if (hits < least) { least = hits; choice = [x, y, on, Boolean(on || lines)]; }
						}
						if (least > 9) return (scene && !item.number && near(item)) || around.push(item);
						fixed(item, choice[0], choice[1], { on: choice[2], clear: choice[3] });
					};
					const fits = items.filter(item => {
						if (item.kind !== "part" || item.open || small(item)) return false;
						const [left, top, right, bottom] = item.box, x = (left + right) / 2, y = (top + bottom) / 2, w = (item.w / 2 + 2) / scale, h = (item.h / 2 + 1) / scale;
						const covers = (box, [a, b, c, d]) => box[0] <= a && box[1] <= b && box[2] >= c && box[3] >= d, name = [x - w, y - h, x + w, y + h];
						// Slats, grilles and other details under a name make it hard to read, also the part's own.
						return right - left > 2 * w && bottom - top > 2 * h && [[-w, -h], [w, -h], [-w, h], [w, h]].every(([dx, dy]) => filled(item, x + dx, y + dy))
							&& shapes.every(({ shape, box }, i) => shape === item.part || box[0] > x + w || box[2] < x - w || box[1] > y + h || box[3] < y - h
								|| (item.part.contains(shape) ? covers(box, name) && item.pieces.some(piece => piece.shape === shape && piece.solid && shape.isPointInFill(new DOMPoint(x + inner[0], y + inner[1]).matrixTransform(piece.local))) : covers(box, item.box) && i < drawing.indexOf(item.part)));
					});
					/** Where a number lies on its part: in the middle, on one of its largest pieces, or in the corner of a wall. */
					const on = item => {
						const [left, top, right, bottom] = item.box, inside = at => filled(item, ...at) ? [at] : [];
						const pieces = item.pieces.map(({ shape, solid }) => {
							const [a, b, c, d] = shapes.find(one => one.shape === shape).box;
							return { size: (c - a) * (d - b) + c - a + d - b, at: solid ? [[(a + c) / 2, (b + d) / 2]] : [along(shape, 0.5), along(shape, 0.25)] };
						}).sort((one, two) => two.size - one.size).slice(0, 3);
						return [...inside([(left + right) / 2, (top + bottom) / 2]), ...pieces.flatMap(({ at }) => at), ...inside([right - 14 / scale, top + 14 / scale])].map(at => at.map(value => value * scale));
					};
					/** Names at the sides leave a drawing less width. */
					const sticks = (cx, w) => slim && (cx - w / 2 < -10 || cx + w / 2 > W + 10);
					/** Right at its part a name needs no line: above or below it, beside it, or inside where it is open. */
					const beside = (item, below, stay) => {
						const [left, top, right, bottom] = item.box.map(value => value * scale), { w, h } = item, x = (left + right) / 2, y = (top + bottom) / 2, level = w > W ? x : Math.max(x - w / 2 + 4, Math.min(x + w / 2 - 4, Math.max(w / 2, Math.min(W - w / 2, x)))), over = [level, top - h / 2 - 3], under = [level, bottom + h / 2 + 3];
						const spots = [...(item.number ? on(item) : [over, under]), ...(item.number ? [over, under] : [[x, y]]), [right + w / 2 + 6, y], [left - w / 2 - 6, y], [right + w / 2 + 6, top + h / 2], [left - w / 2 - 6, top + h / 2]], last = known.spots?.get(item.part);
						const free = ([cx, cy], i, slack = 0) => {
							const [a, b, c, d] = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2], meets = (box, air) => box[0] < c + air && box[2] > a - air && box[1] < d + air && box[3] > b - air;
							// A number is a disc of its own and may lie on its part.
							const onto = item.number && i < spots.length - 6;
							return (item.number || !sticks(cx, w)) && (onto || !edged(scale, a - 2 + slack, b - 2 + slack, c + 2 - slack, d + 2 - slack)) && !texts.some(box => meets(box, 2))
								&& !put.some(other => meets([other.x, other.y, other.x + other.item.w, other.y + other.item.h], onto ? 2 : 5 - slack))
								// Close to another part, or on it, it could be taken for the name of that one. Above or below its own that is less likely.
								&& !all.some(other => other !== item && (onto ? !item.open && other.index > item.index && !holds(other, item) && filled(other, cx / scale, cy / scale) : !(grounds.includes(other) && holds(other, item)) && meets(other.box.map(value => value * scale), (i < 2 ? 2 : 9) - slack)));
						};
						// A name that has its place stays there, where the drawing made room for it.
						const first = !item.number && spots[last] && free(spots[last], last, 3) ? last : [...(below && !item.number ? [1, 0] : []), ...spots.keys()].find(i => free(spots[i], i)), at = first ?? (item.number || stay ? last : undefined), spot = spots[at];
						if (spot) put.push({ item, x: spot[0] - w / 2, y: spot[1] - h / 2, on: true, at });
						return spot;
					};
					/** Close to its part, a name has a short line to it. */
					const near = (item, stay) => {
						const [left, top, right, bottom] = item.box.map(value => value * scale), { w, h } = item, x = (left + right) / 2, y = (top + bottom) / 2, spots = [];
						// Its line neither runs through another name nor under one.
						const ray = ([cx, cy, side]) => {
							const inside = (at, from, to) => Math.min(Math.max(at, Math.min(from + 6, (from + to) / 2)), Math.max(to - 6, (from + to) / 2));
							return side > 1 ? [cx, side > 2 ? cy - h / 2 : cy + h / 2, inside(cx, left, right), side > 2 ? bottom : top] : [side ? cx - w / 2 : cx + w / 2, cy, side ? right : left, inside(cy, top, bottom)];
						};
						const cuts = ([x1, y1, x2, y2], [a, b, c, d]) => Array.from({ length: 9 }, (_, i) => [x1 + (x2 - x1) * i / 8, y1 + (y2 - y1) * i / 8]).some(([px, py]) => px > a - 3 && px < c + 3 && py > b - 1 && py < d + 1);
						const free = (spot, slack = 0) => {
							const [cx, cy] = spot, [a, b, c, d] = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2], meets = (box, air) => box[0] < c + air && box[2] > a - air && box[1] < d + air && box[3] > b - air;
							if (sticks(cx, w) || put.some(({ x, y, item }) => meets([x, y, x + item.w, y + item.h], 5 - slack)) || texts.some(box => meets(box, 2)) || edged(scale, a - 3 + slack, b - 2 + slack, c + 3 - slack, d + 2 - slack)) return false;
							const line = ray(spot);
							return !texts.some(box => cuts(line, box)) && !put.some(({ x, y, item, ray }) => cuts(line, [x, y, x + item.w, y + item.h]) || (ray && cuts(ray, [a, b, c, d]))) && !all.some(other => other !== item && !grounds.includes(other) && filled(other, cx / scale, cy / scale));
						};
						// The best place is close, on open ground and above or below: names at the sides leave the drawing less width.
						const cost = ([cx, cy, , far, slide]) => far + Math.abs(slide) * 8 + Math.max(0, w / 2 - cx - out[0], cx + w / 2 - W - out[2]) * 0.6 + Math.max(0, h / 2 - cy - out[1], cy + h / 2 - H - out[3]) * 0.2;
						for (const far of [14, 22, 32, 44, 58]) for (const slide of [0, 0.5, -0.5, 1, -1]) {
							const across = x + slide * Math.max(w * 0.7, right - x), along = y + slide * Math.max(h * 1.2, bottom - y);
							spots.push([across, top - far - h / 2, 2, far, slide], [across, bottom + far + h / 2, 3, far, slide], [right + far + w / 2, along, 1, far, slide], [left - far - w / 2, along, 0, far, slide]);
						}
						const pick = () => {
							let least = Infinity, choice;
							for (const [price, i] of spots.map((spot, i) => [cost(spot), i]).sort((a, b) => a[0] - b[0])) {
								if (price >= least) break;
								if (!free(spots[i])) continue;
								const all = price + (grounds.some(other => other !== item && filled(other, spots[i][0] / scale, spots[i][1] / scale)) ? 24 : 0);
								if (all < least) { least = all; choice = i; }
							}
							return choice;
						};
						const last = known.close?.get(item.part), at = spots[last] && free(spots[last], 3) ? last : pick() ?? (stay ? last : undefined);
						if (at === undefined) return false;
						const [cx, cy, side] = spots[at];
						fixed(item, cx - w / 2, cy - h / 2, { side, close: at, far: spots[at][3], ray: ray(spots[at]) });
						return true;
					};
					/** Puts the number of one measure on its line, or next to it where the line is short or the drawing is in the way, and there where it is free. */
					const measured = item => {
						const { from, to, w, h } = item, [dx, dy] = moved.get(item.part) ?? [0, 0], box = item.box.map((value, i) => value + (i % 2 ? dy : dx) / scale), x = (box[0] + box[2]) / 2 * scale, y = (box[1] + box[3]) / 2 * scale;
						const flat = Math.abs(to[0] - from[0]) >= Math.abs(to[1] - from[1]), low = y > H / 2 ? 1 : -1, late = x > W / 2 ? 1 : -1, long = Math.hypot(to[0] - from[0], to[1] - from[1]) * scale, size = flat ? w : h;
						best(item, [0, -0.15, 0.15, -0.3, 0.3].filter(share => !share || Math.abs(share) * long + size / 2 < long / 2).flatMap(share => {
							const px = x + (to[0] - from[0]) * scale * share, py = y + (to[1] - from[1]) * scale * share, cost = Math.abs(share) * 3;
							const line = (flat ? h < 24 : w < 44 && Math.abs(to[0] - from[0]) * 6 < Math.abs(to[1] - from[1])) && long / 2 - Math.abs(share) * long > size / 2 + 12;
							return [...(line ? [[px, py, cost, flat ? "flat" : "upright"]] : []), ...(flat ? [[px, py + low * (h / 2 + 5), cost], [px, py - low * (h / 2 + 5), cost], [px, py + low * (h * 1.5 + 6), cost + 3], ...(scene ? [[px, py + low * (h * 2.5 + 7), cost + 6]] : [])] : [[px + late * (w / 2 + 8), py, cost], [px - late * (w / 2 + 8), py, cost]])];
						}).concat(flat ? [[box[2] * scale + w / 2 + 8, y, 4], [box[0] * scale - w / 2 - 8, y, 4]] : [[x, box[1] * scale - h / 2 - 5, 4], [x, box[3] * scale + h / 2 + 5, 4]]));
					};
					for (const ruler of rulers) {
						const { row, low, side, start, end } = ruler, size = low ? "h" : "w", deep = low ? "w" : "h", first = put.length;
						const beside = rulers.slice(0, rulers.indexOf(ruler)).filter(other => other.low === low && other.side === side && other.away < ruler.away && other.start < end && other.end > start);
						// A ruler too close to the numbers of another one moves outward.
						let line = ruler.line * scale;
						const next = side * Math.max(side * line, ...beside.map(other => side * other.at + other.far + 8));
						if (next !== line && !things.some(box => box[low] < end && box[low + 2] > start && box[3 - low] * scale > Math.min(line, next) + 2 && box[1 - low] * scale < Math.max(line, next) - 2 && !(box[1 - low] * scale < line && box[3 - low] * scale > line))) line = next;
						for (const item of row) moved.set(item.part, low ? [line - ruler.line * scale, 0] : [0, line - ruler.line * scale]);
						if (row.length > 1) {
							for (const item of row) Object.assign(item, { want: (item.start + item.end) / 2 * scale });
							// Halfway between all moved on and all moved back, so that a crowded row spreads to both ends.
							const places = list => {
								list.sort((a, b) => a.want - b.want);
								let edge = -Infinity;
								for (const item of list) { item.at = Math.max(item.want - item[size] / 2, edge); edge = item.at + item[size] + 4; }
								edge = Infinity;
								for (const item of list.toReversed()) { const back = Math.min(item.want - item[size] / 2, edge - item[size]); edge = back - 4; item.at = (item.at + back) / 2; }
								return list;
							};
							// Each number stands at its own measure, or in the next row where the others leave no room.
							const good = (item, i, list) => {
								const off = item.at + item[size] / 2 - item.want, half = item[size] / 2, own = (item.end - item.start) * scale / 2;
								// The first and the last one may stick out.
								return Math.abs(off) <= ((off < 0 ? !i : i === list.length - 1) ? half + own : Math.max(half - 4, own - half));
							};
							const lists = [[], []];
							for (const item of row.toSorted((a, b) => b.end - b.start - a.end + a.start)) (lists.find(list => places([...list, item]).every(good)) ?? lists[1]).push(item);
							let least = Infinity, spots;
							for (const [way, gap] of [[side, 3], [side, 9], [side, 16], [-side, 3], [-side, 9]]) {
								let far = gap;
								const tried = lists.flatMap(list => {
									const at = far, thick = Math.max(0, ...list.map(item => item[deep]));
									far += thick + (low ? 5 : 1);
									return places(list).map(item => { const off = way > 0 ? line + at : line - at - (low ? item.w : thick); return low ? [item, off, item.at] : [item, item.at, off]; });
								});
								const hits = tried.reduce((sum, spot) => sum + Math.min(9, onto(...spot)), (way === side ? 0 : 2) + gap / 9);
								if (hits < least) { least = hits; spots = tried; }
								if (least < 1) break;
							}
							for (const spot of spots) if (onto(...spot) < 9) fixed(...spot, { clear: true }); else measured(spot[0]);
						} else measured(row[0]);
						Object.assign(ruler, { at: line, far: Math.max(0, ...put.slice(first).map(({ item, x, y }) => side > 0 ? (low ? x + item.w : y + item.h) - line : line - (low ? x : y))) });
						claim(low ? line : start * scale, low ? start * scale : line, 0, 0);
					}
					// Curves have one good place for their name. Of the measures, long ones have the most room on their line.
					const order = item => item.kind === "end" ? item.to[1] - 1e9 : item.kind === "measure" ? -Math.hypot(item.to[0] - item.from[0], item.to[1] - item.from[1]) : 0;
					for (const item of items.filter(item => !moved.has(item.part)).toSorted((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0))) {
						const { box, from, to, w, h } = item, x = (box[0] + box[2]) / 2 * scale, y = (box[1] + box[3]) / 2 * scale;
						if (item.kind === "measure") measured(item);
						else if (item.kind === "end") {
							// Names of curves that end close together keep the order of the curves.
							const ex = to[0] * scale, ey = to[1] * scale, right = ex + w / 2 + 7, away = put.some(other => other.item.kind === "end" && Math.abs(other.item.to[0] * scale - ex) < w && ey - other.item.to[1] * scale < 2 * h) ? h : -h;
							best(item, [[right, ey], ...[0.5, 1, 1.5, 2].flatMap(step => [[right, ey + step * away], [right, ey - step * away, 2]]), [ex, ey - h / 2 - 5], [ex, ey + h / 2 + 5]]);
						} else if (item.kind === "tip") {
							const long = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1, dx = (to[0] - from[0]) / long, dy = (to[1] - from[1]) / long, tx = to[0] * scale, ty = to[1] * scale;
							const far = Math.abs(dx) * w / 2 + Math.abs(dy) * h / 2 + 6;
							best(item, [[tx + dx * far, ty + dy * far], [tx + w / 2 + 8, ty], [tx - w / 2 - 8, ty], [tx, ty - h / 2 - 6], [tx, ty + h / 2 + 6]]);
						} else if (small(item)) {
							const rx = (box[2] - box[0]) / 2 * scale + w / 2 + 5, ry = (box[3] - box[1]) / 2 * scale + h / 2 + 2;
							best(item, [[x + rx, y], [x + rx, y - ry], [x, y - ry], [x - rx, y - ry], [x - rx, y], [x, y + ry], [x + rx, y + ry], [x - rx, y + ry], [x, y - ry - 12], [x, y + ry + 12]]);
						}
					}
					const area = ({ box }) => (box[2] - box[0]) * (box[3] - box[1]);
					// The number of a small part goes first: the larger part around it has more places.
					const rest = all.filter(item => !small(item)).sort((a, b) => a.number && b.number ? area(a) - area(b) : 0), here = known.on ? rest.filter(item => known.on.includes(item.part)) : rest, before = put.length;
					let placed = [];
					for (const below of [false, true]) {
						const tried = put.splice(before), was = placed;
						placed = here.filter(item => {
							if (fits.includes(item) || (known.on && !scene)) put.push({ item, x: (item.box[0] + item.box[2]) / 2 * scale - item.w / 2, y: (item.box[1] + item.box[3]) / 2 * scale - item.h / 2, on: true });
							else if (!scene || !beside(item, below)) return false;
							return true;
						});
						if (below && placed.length <= was.length) { put.splice(before, Infinity, ...tried); placed = was; }
						if (!scene) break;
					}
					if (!known.on && !scene && placed.length * 5 < all.length * 3) { put.splice(before); placed = []; }
					for (const { item, x, y } of put.slice(before)) claim(x, y, item.w, item.h);
					// Where a slider leaves a name no free place, it stays where it was.
					const stays = item => { if (!beside(item, false, true)) return near(item, true); const { x, y } = put.at(-1); claim(x, y, item.w, item.h); return true; };
					around.push(...rest.filter(item => !placed.includes(item) && (!scene || item.number || sides.has(item.part) || !(near(item) || stays(item)))));
					const at = known.on ?? placed.map(item => item.part);

					// The others stand beside the drawing (sides 0 and 1), above and below it (2 and 3), or on whichever side is nearest.
					const room = wide - 24, ROW = 10;
					for (const item of around) {
						const { box } = item;
						item.gaps = [box[0] * scale, W - box[2] * scale, box[1] * scale, H - box[3] * scale];
						item.side = sides.get(item.part)?.[style];
					}
					const count = side => around.filter(item => item.side === side).length;
					const filledRow = side => around.reduce((sum, item) => sum + (item.side === side ? item.w + ROW : 0), 0);
					const nearest = (item, among) => among.reduce((least, side) => item.gaps[side] < item.gaps[least] - 1 || (Math.abs(item.gaps[side] - item.gaps[least]) <= 1 && count(side) < count(least)) ? side : least);
					const ways = { columns: [0, 1], rows: [2, 3], around: [2, 3, 0, 1] }[style];
					for (const item of around.filter(item => item.side === undefined).sort((a, b) => Math.min(...ways.map(side => a.gaps[side])) - Math.min(...ways.map(side => b.gaps[side]))))
						item.side = nearest(item, style === "around" ? ways.filter(side => side < 2 || filledRow(side) + item.w <= room) : ways);
					// Neither side should be crowded while the other is empty.
					if (style !== "around" && !around.some(item => sides.get(item.part))) for (;;) {
						const [one, two] = ways, full = count(one) > count(two) ? one : two, other = full === one ? two : one;
						if (count(full) - count(other) < 3) break;
						around.filter(item => item.side === full).sort((a, b) => a.gaps[other] - b.gaps[other])[0].side = other;
					}
					if (style === "rows") for (const side of ways) for (const item of around.filter(item => item.side === side).sort((a, b) => a.gaps[5 - side] - b.gaps[5 - side]))
						if (filledRow(side) - ROW > room && filledRow(5 - side) + item.w <= room) item.side = 5 - side;
					const crowded = [2, 3].some(side => filledRow(side) - ROW > room);
					for (const side of [0, 1, 2, 3]) {
						const group = around.filter(item => item.side === side), row = side > 1, size = row ? "w" : "h", gap = row ? ROW : AIR, length = row ? W : H, claimed = out[row ? side * 2 - 3 : side * 2];
						if (!group.length) continue;
						for (const item of group) {
							const center = (item.box[row ? 0 : 1] + item.box[row ? 2 : 3]) / 2;
							item.want = center * scale;
							// Parts on the same level keep one order at every size.
							item.place = Math.floor(center / (row ? width : high) * 211);
						}
						const extra = Math.max(0, group.reduce((sum, item) => sum + item[size] + gap, -gap) - length) / 2;
						spread(group, size, gap, -extra, length + extra);
						const place = group.map(item => side === 0 ? [-claimed - GAP - item.w, item.at] : side === 1 ? [W + claimed + GAP, item.at] : side === 2 ? [item.at, -claimed - GAP - item.h] : [item.at, H + claimed + GAP]);
						group.forEach((item, i) => fixed(item, ...place[i], { side }));
					}
					return { put, out, moved, on: at, crowded, lines: put.filter(({ side }) => side !== undefined).length / Math.max(1, all.length), far: around.reduce((sum, item) => sum + item.gaps[item.side] / (item.side > 1 ? H : W), 0) / Math.max(detailed ? 3 : 1, around.length), sides: around.map(item => [item.part, item.side]) };
				};

				/** Remembers every place as its distance from the nearest point of the part, so that all of them hold at another size. */
				const keep = (scale, { put, moved }) => {
					known.kept = { moved, put: put.map(({ item, x, y, ray, ...more }) => {
						const at = [x + item.w / 2, y + item.h / 2], from = at.map((value, i) => Math.max(item.box[i], Math.min(item.box[i + 2], value / scale)));
						return { ...more, part: item.part, from, off: at.map((value, i) => value - from[i] * scale) };
					}) };
				};
				const kept = scale => {
					const { moved } = known.kept, put = known.kept.put.map(({ part, from, off, ...more }) => {
						const item = items.find(item => item.part === part);
						return { ...more, item, x: from[0] * scale + off[0] - item.w / 2, y: from[1] * scale + off[1] - item.h / 2 };
					});
					const taken = [...put.map(({ item, x, y }) => [x, y, x + item.w, y + item.h]), ...[...moved].map(([part, [x, y]]) => items.find(item => item.part === part).box.map((value, i) => value * scale + (i % 2 ? y : x)))];
					const most = (i, edge) => Math.max(0, ...taken.map(box => i < 2 ? -box[i] : box[i] - edge));
					return { put, moved, out: [most(0), most(1), most(2, width * scale), most(3, high * scale)] };
				};

				if (scene) svg.style.maxHeight = detailed ? "max(480px*var(--larger,1),var(--tall,0px))" : "";
				const PAD = 12, tall = scene ? parseFloat(getComputedStyle(svg).maxHeight) || 360 : Infinity, most = scene ? Infinity : 1.25;
				const scaled = room => Math.max(0.05, Math.min((wide - room[0] - room[2] - 2 * PAD) / width, (tall - room[1] - room[3] - 2 * PAD) / high, most, fresh === true ? Infinity : fresh));
				if (!known.style) {
					// Columns are the calmest to read. Another way has to show the drawing clearly larger, or keep the lines clearly shorter.
					const full = wide * Math.min(wide, 400) * 0.3, enough = detailed ? full * 2 : full;
					const choose = () => {
						const tries = (scene ? [true, false] : [false]).flatMap(slim => {
							const list = [];
							for (const style of ["columns", "rows", "around"]) {
								// The largest size at which the names still fit around it.
								const whole = scaled([0, 0, 0, 0]);
								let scale = whole, result = layout(scale, style, slim);
								while (scaled(result.out) < scale * 0.99 && scale > whole * 0.2) result = layout(scale *= 0.93, style, slim);
								list.push({ style, slim, scale, result, size: width * high * scale * scale });
								if (!result.sides.length) break;
							}
							return list;
						}).filter(({ result }) => !result.crowded);
						const large = Math.min(enough, Math.max(...tries.map(item => item.size)));
						const value = ({ style, size, result }) => Math.sqrt(Math.min(1, size / large)) - result.far * 0.9 - (scene ? result.lines * 0.25 : 0) + (style === "columns" && !(detailed && result.sides.length < 3) ? 0.15 : 0);
						return tries.reduce((best, next) => value(next) > value(best) + 0.01 ? next : best);
					};
					let choice = choose();
					// Many names on a narrow screen leave no room for the drawing, and many lines hide a measured one. Then numbers stand on the parts and the names below, in the worst case those of the measures too.
					const lines = ({ put }) => detailed ? put.filter(({ side, far }) => side !== undefined && !(far < 30)).length : 0;
					let listed = [];
					for (const [many, least] of [[[...all], 0.3], [items, 0.15]]) {
						if (!known.short && (choice.size > full * least || many.length < 6) && (many === items || lines(choice.result) < 3)) continue;
						const before = many.map(({ w, h, number }) => ({ w, h, number }));
						for (const item of many) Object.assign(item, { w: 18, h: 18, number: true });
						const short = choose();
						if (short.size > choice.size * (known.short ? 1.2 : 1.6) || (short.size > choice.size * 0.8 && lines(short.result) < lines(choice.result) - 1)) { choice = short; listed = many; }
						else many.forEach((item, i) => Object.assign(item, before[i]));
					}
					if (listed.length) {
						// Row by row, as one reads.
						const place = new Map(choice.result.put.map(({ item, x, y }) => [item, Math.round(y / 40) * 1e3 + x + y / 100]));
						listed.sort((a, b) => place.get(a) - place.get(b));
						known.numbers = new Map(listed.map((item, i) => [item.part, i + 1]));
						wrap.after(known.key = make("ol", "dshe-key", ...listed.map(item => make("li", "", item.part.dataset.label))));
						listed.forEach((item, i) => { item.tag.textContent = i + 1; item.tag.style.width = ""; item.tag.classList.add("dshe-number"); });
					}
					known.style = choice.style;
					known.slim = choice.slim;
					known.scale = choice.scale;
					keep(choice.scale, choice.result);
					const share = choice.scale / scaled([0, 0, 0, 0]);
					known.crowded = tags.size > 5 ? share < 0.7 || Math.max(width, high) * choice.scale < 200 : share < 0.5;
					known.on = choice.result.on;
					known.spots = new Map(choice.result.put.filter(({ at }) => at !== undefined).map(({ item, at }) => [item.part, at]));
					known.close = new Map(choice.result.put.filter(({ close }) => close !== undefined).map(({ item, close }) => [item.part, close]));
					for (const [part, side] of choice.result.sides) sides.set(part, { [choice.style]: side });
					const [left, top, right, bottom] = choice.result.out.map(value => (value + PAD) / choice.scale);
					setBox(svg, inner[0] - left, inner[1] - top, inner[2] + right, inner[3] + bottom);
				} else {
					// A slider moved the edge of the drawing or a name. More room makes the drawing smaller, which moves the names once more.
					const before = svg.getScreenCTM().a;
					if (typeof draw === "function") keep(before, layout(before, known.style));
					for (let i = 0; i < 4; i++) {
						const scale = svg.getScreenCTM().a, now = kept(scale).out, box = svg.viewBox.baseVal, has = [box.x, box.y, box.x + box.width, box.y + box.height];
						const needs = [inner[0] - (now[0] + air) / scale, inner[1] - (now[1] + air) / scale, inner[2] + (now[2] + air) / scale, inner[3] + (now[3] + air) / scale];
						if (needs[0] >= has[0] && needs[1] >= has[1] && needs[2] <= has[2] && needs[3] <= has[3]) break;
						setBox(svg, ...needs.map((value, i) => i < 2 ? (value < has[i] ? value - 8 / scale : has[i]) : (value > has[i] ? value + 8 / scale : has[i])));
					}
				}
				// The drawing has its final size once the others beside it have theirs.
				known.show = () => {
					const now = svg.getScreenCTM(), frame = wrap.getBoundingClientRect(), { put, moved } = kept(now.a), ox = now.e - frame.left + inner[0] * now.a, oy = now.f - frame.top + inner[1] * now.d, zoom = now.a;
					const marks = [], crossed = new Set();
					settle(known);
					for (const [part, [x, y]] of moved) if (x || y) { part.style.translate = (x / zoom).toFixed(2) + "px " + (y / zoom).toFixed(2) + "px"; (known.moved ??= new Set()).add(part); }
					const cover = (tag, band) => { const at = tag.getBoundingClientRect(), ground = behind(svg, at.left + at.width / 2, at.top + at.height / 2), color = ground ? shade(ground) : "var(--surface)"; tag.style.background = band ? "linear-gradient(" + color + "," + color + ") center/100% 8px no-repeat" : color; };
					for (const { item, x, y, on, clear, side } of put) {
						const { tag, box, w, h } = item, px = Math.max(0, Math.min(ox + x, frame.width - w)), py = Math.max(0, Math.min(oy + y, frame.height - h));
						tag.style.translate = Math.round(px) + "px " + Math.round(py) + "px";
						tag.classList.toggle("dshe-on", Boolean(on));
						tag.style.color = tag.style.background = tag.style.webkitTextStroke = "";
						if (!item.number) {
							const ground = behind(svg, frame.left + px + w / 2, frame.top + py + h / 2);
							const ink = paint(getComputedStyle(tag).color);
							// On a line only the line makes way, not what runs close to it.
							if (side !== undefined) { /* Its line ends beside it. */ }
							else if (clear && on) cover(tag, on === "flat");
							else if (clear) tag.style.webkitTextStroke = "4px " + (ground ? shade(ground) : "var(--surface)");
							if (ground && ink && contrast(ink, ground) < 4.5) tag.style.color = contrast([1, 1, 1], ground) > 3.5 ? "#fff" : "#1b1a18";
						}
						if (side === undefined) continue;
						// The line runs straight to the part where it can, and ends just inside it.
						const row = side > 1, late = side % 2, big = row ? 0 : 1, low = 1 - big, center = (row ? x + w / 2 : y + h / 2) / zoom, inset = Math.min(6 / zoom, (box[big + 2] - box[big]) / 3), length = box[low + 2] - box[low];
						// It does not run through another name where it can pass beside it.
						const others = put.filter(other => other.item !== item).map(other => [other.x - 3, other.y - 1, other.x + other.item.w + 3, other.y + other.item.h + 1, other.item.tag]), inside = at => Math.min(Math.max(at, box[big] + inset), box[big + 2] - inset);
						const ways = [center, ...others.flatMap(other => [other[big] / zoom, other[big + 2] / zoom]).sort((a, b) => Math.abs(a - center) - Math.abs(b - center))].map((at, i) => {
							const to = inside(at), from = i && row ? Math.min(Math.max(to * zoom, x + Math.min(8, w / 2)), x + w - Math.min(8, w / 2)) : x + w / 2;
							return { to, start: row ? [from, late ? y - 2 : y + h + 2] : [late ? x - 4 : x + w + 4, y + h / 2] };
						});
						const meets = ({ to, start }) => { const end = row ? [to * zoom, (late ? box[3] : box[1]) * zoom] : [(late ? box[2] : box[0]) * zoom, to * zoom]; return others.filter(([left, top, right, bottom]) => Array.from({ length: 13 }, (_, i) => start.map((value, axis) => value + (end[axis] - value) * i / 12)).some(([px, py]) => px > left && px < right && py > top && py < bottom)); };
						const { to: aim, start } = ways.find(way => !meets(way).length) ?? ways[0];
						for (const [, , , , tag] of meets({ to: aim, start })) crossed.add(tag);
						let point;
						for (let i = 0; i < 14 && !point; i++) {
							const depth = Math.min(4 / zoom, length / 3) + length * i / 28, at = [0, 0];
							at[big] = aim;
							at[low] = late ? box[low + 2] - depth : box[low] + depth;
							if (filled(item, ...at)) point = at;
						}
						// A line or ring has no inside: take its nearest point.
						if (!point) point = item.pieces.length ? (item.rim ??= item.pieces.slice(0, 12).flatMap(({ shape }) => Array.from({ length: 24 }, (_, i) => along(shape, 0.02 + i * 0.042)))).reduce((best, at) => Math.hypot(at[0] * zoom - start[0], at[1] * zoom - start[1]) < Math.hypot(best[0] * zoom - start[0], best[1] * zoom - start[1]) ? at : best) : [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
						marks.push([ox + start[0], oy + start[1], ox + point[0] * zoom, oy + point[1] * zoom].map(value => value.toFixed(1)));
					}
					// Where there is no way past a name, the line stops for it.
					for (const tag of crossed) if (!tag.style.background && !tag.matches(".dshe-number")) cover(tag);
					lines.innerHTML = marks.map(([x1, y1, x2, y2]) => '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"/><circle cx="' + x2 + '" cy="' + y2 + '" r="1.75"/>').join("");
				};
			}
			const showNames = () => each("body svg", svg => named.get(svg)?.show?.());

			// Words in a drawing are as large as the drawing is wide. These are the sizes at which most of them, and the small ones, read well.
			const SMALLEST = 11, LARGEST = 13, FINE = 9.5, LEAST = 8, written = new WeakMap();
			const labels = svg => [...svg.querySelectorAll("text")].filter(text => text.textContent.trim() && !text.closest("defs,marker"));
			const sized = text => [text, ...text.querySelectorAll("[font-size]")].filter(part => part === text || /^[\d.]+(px)?$/.test(part.getAttribute("font-size")));
			/** How far two labels are into each other, or 0. Along their line they need a little air between them, across it they may come close. */
			const overlap = (a, b) => {
				const wide = Math.min(a.right, b.right) - Math.max(a.left, b.left), high = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top), near = (Math.min(a.width, a.height) + Math.min(b.width, b.height)) * 0.1;
				const touch = wide > (high > near && a.width > a.height && b.width > b.height ? -3 : near) && high > (wide > near && a.width < a.height && b.width < b.height ? -3 : near);
				return touch ? Math.min(wide, high) + 4 : 0;
			};
			/** Words that are too small grow together, up to the size of the others, as long as there is room. Tells how much of the free room beside the drawing they need, or that they stay small. */
			function typeset(svg) {
				const texts = labels(svg);
				if (!texts.length) return {};
				let tight = false;
				for (const part of texts.flatMap(sized)) if (!written.has(part)) written.set(part, parseFloat(getComputedStyle(part).fontSize));
				for (const text of texts) {
					text.style.translate = "";
					for (const part of sized(text)) part.style.fontSize = written.get(part) + "px";
				}
				const whole = svg.getBoundingClientRect();
				const frames = [...svg.querySelectorAll("rect,circle,ellipse")].filter(shape => !shape.closest("defs,marker,clipPath,mask")).map(shape => shape.getBoundingClientRect());
				const items = texts.map(text => {
					const matrix = text.getScreenCTM(), scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c)) || 1, at = text.getBoundingClientRect(), size = written.get(text), anchor = { middle: 0.5, end: 1 }[getComputedStyle(text).textAnchor] ?? 0;
					const x = at.left + at.width / 2, y = at.top + at.height / 2, flat = at.width >= at.height;
					const around = frames.filter(box => x > box.left && x < box.right && y > box.top && y < box.bottom && (flat ? box.height > at.height * 0.9 && box.width * 1.6 > at.width : box.width > at.width * 0.9 && box.height * 1.6 > at.height))
						.sort((a, b) => a.width * a.height - b.width * b.height)[0];
					return { text, scale, at, around, anchor, now: size * scale, first: size * scale, seen: { at, size: size * scale } };
				});
				/** Where a word goes with its size can be calculated. Trying it in the page would cost a layout each time. */
				const resize = (item, size) => {
					const { at, size: seen } = item.seen, less = 1 - size / seen, [x, y] = at.width >= at.height ? [item.anchor, 0.79] : [0.5, 0.5];
					item.now = size;
					item.at = new DOMRect(at.x + at.width * less * x, at.y + at.height * less * y, at.width * (1 - less), at.height * (1 - less));
				};
				const settle = () => {
					const list = items.filter(item => item.now !== item.seen.size);
					for (const item of list) for (const part of sized(item.text)) part.style.fontSize = written.get(part) * item.now / (written.get(item.text) * item.scale) + "px";
					for (const item of list) { item.at = item.text.getBoundingClientRect(); item.seen = { at: item.at, size: item.now }; }
				};
				const excess = item => item.around ? Math.max(item.at.width / Math.max(1, item.around.width - 6), item.at.height / Math.max(1, item.around.height - 2)) : item.at.width / whole.width;
				const clashes = item => items.reduce((sum, other) => sum + (other === item ? 0 : overlap(item.at, other.at)), 0);
				const sizes = items.map(item => item.now).sort((a, b) => a - b), usual = sizes[sizes.length >> 1], fine = sizes[Math.floor(sizes.length / 5)], larger = Math.max(1, SMALLEST / usual, FINE / fine);
				// A drawing that leaves room beside it takes that first.
				const { paddingLeft, paddingRight } = getComputedStyle(svg.parentElement), free = (svg.parentElement.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)) / (svg.viewBox.baseVal.width * svg.getScreenCTM().a);
				if (usual > LARGEST) for (const item of items) resize(item, item.first * LARGEST / usual);
				else if (larger > 1.02 && free > 1.05) return { grow: Math.min(larger * 1.1, free) };
				else if (larger > 1.02) {
					// Each word grows as far as it has the room. Those of one kind stay equal, except for a few that have less of it.
					const before = new Map(items.map(item => [item, clashes(item)])), kinds = new Map();
					for (const item of items) {
						const size = written.get(item.text);
						kinds.set(size, [...kinds.get(size) ?? [], item]);
						resize(item, Math.max(item.first, Math.min(SMALLEST, item.first * larger * SMALLEST / FINE)));
					}
					for (let i = 0; i < 16 && items.length < 120; i++) {
						const tight = items.filter(item => item.now > item.first && (clashes(item) > before.get(item) + 0.5 || excess(item) > 1));
						if (!tight.length) break;
						for (const item of tight) resize(item, Math.max(item.first, item.now * 0.95));
					}
					for (const kind of kinds.values()) {
						const level = kind.map(item => item.now).sort((a, b) => a - b)[Math.floor(kind.length / 5)];
						for (const item of kind) resize(item, Math.min(item.now, level));
					}
					const now = items.map(item => item.now).sort((a, b) => a - b);
					tight = now[Math.floor(now.length / 5)] < LEAST;
				}
				settle();
				for (const item of items) if (item.around && excess(item) > 1) resize(item, Math.max(LEAST, item.now / excess(item)));
				settle();
				// Its font can be missing here, and another one runs a little wider. The largest words give way first.
				for (const item of [...items].sort((a, b) => b.now - a.now)) {
					const { now } = item, before = clashes(item);
					if (!before) continue;
					for (let i = 0; i < 6 && clashes(item); i++) resize(item, item.now * 0.96);
					if (clashes(item) > before * 0.7) resize(item, now);
				}
				settle();
				for (const item of items) for (const other of items) {
					if (item === other || !overlap(item.at, other.at)) continue;
					const from = item.at, { at } = other, reach = Math.min(from.width, from.height) * 1.2, flat = from.width > from.height, beside = flat ? 4 : 1, below = flat ? 1 : 4;
					const steps = [[0, at.bottom - from.top + below], [0, at.top - from.bottom - below], [at.right - from.left + beside, 0], [at.left - from.right - beside, 0]].filter(step => Math.abs(step[0] + step[1]) <= reach).sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
					const within = box => item.at.left >= box.left && item.at.right <= box.right && item.at.top >= box.top && item.at.bottom <= box.bottom;
					for (const [x, y] of steps) {
						item.at = new DOMRect(from.x + x, from.y + y, from.width, from.height);
						if (!clashes(item) && within(whole) && (!item.around || within(item.around))) {
							item.text.style.translate = x / item.scale + "px " + y / item.scale + "px";
							break;
						}
						item.at = from;
					}
				}
				return { tight };
			}
			// Text in an SVG neither wraps nor shrinks. Where it would be cut off, show a little more around the drawing.
			const fitText = () => each("svg[viewBox]", svg => {
				const box = svg.viewBox.baseVal, frame = svg.getBoundingClientRect();
				if (!box?.width || !box.height || !frame.width || !frame.height) return;
				const texts = [...svg.querySelectorAll("text")].map(text => text.getBoundingClientRect()).filter(at => at.width);
				const unit = 1 / (Math.abs(svg.getScreenCTM()?.a) || 1), rim = svg.matches(".scene") ? 6 : 0;
				const [x, width] = room(box.x, box.width, unit, frame.left + rim, frame.right - rim, texts.map(at => [at.left, at.right]));
				const [y, height] = room(box.y, box.height, unit, frame.top + rim, frame.bottom - rim, texts.map(at => [at.top, at.bottom]));
				if (width !== box.width || height !== box.height) setBox(svg, x, y, x + width, y + height);
			});
			const room = (from, size, unit, start, end, texts) => {
				const over = texts.map(at => [Math.max(0, start - at[0]), Math.max(0, at[1] - end)]).filter(([before, after]) => before + after <= end - start); // Further out it was put on purpose.
				const before = Math.max(0, ...over.map(at => at[0])) * unit, after = Math.max(0, ...over.map(at => at[1])) * unit;
				return before + after < size * 0.003 ? [from, size] : [from - before, size + before + after];
			};
			/** Makes room for small words: with free room beside the drawing, below what stands beside it, or with numbers in place of its names. */
			const larger = new Map();
			const ease = (svg, { grow, tight }) => {
				const known = named.get(svg), host = known?.wrap ?? svg;
				if (grow) {
					larger.set(svg, { times: grow * (larger.get(svg)?.times ?? 1), scale: grow * svg.getScreenCTM().a });
					for (const part of [host, svg]) part.classList.add("dshe-larger");
					widths();
					return true;
				}
				return tight && (below(host) || (known && !known.short && (known.short = true)));
			};
			/** Its names can change how wide a drawing is. */
			const widths = () => larger.forEach(({ times, scale }, svg) => {
				const { width, height } = svg.viewBox.baseVal;
				for (const part of [named.get(svg)?.wrap ?? svg, svg]) {
					part.style.setProperty("--larger", times);
					part.style.setProperty("--wide", Math.round(width * scale) + "px");
					part.style.setProperty("--high", part === svg ? Math.round(height * scale) + "px" : "none");
				}
			});
			/** Gives every drawing its names, and its words a size to read. Tells which ones need more room for that. */
			const arrange = () => {
				const wants = new Map(), want = (svg, { grow = 0, tight = false }) => { if (grow > 1.02 || tight) wants.set(svg, { grow: Math.max(grow, wants.get(svg)?.grow ?? 0), tight: tight || Boolean(wants.get(svg)?.tight) }); };
				const name = () => each("svg[viewBox]", svg => { if (given.has(svg)) nameParts(svg, true); });
				name();
				let moved = false;
				each("svg[viewBox]", svg => { const known = named.get(svg); if (known?.crowded && below(known.wrap)) moved = true; });
				if (moved) name();
				suit();
				widths();
				alike();
				// At a scale it shares, a drawing can be smaller than its names were placed for.
				for (let i = 0; i < 2; i++) {
					each("svg[viewBox]", svg => { const known = named.get(svg), scale = known && svg.getScreenCTM()?.a; if (known) nameParts(svg, known.scale > scale * 1.1 && scale, 8); });
					alike();
				}
				for (let i = 0; i < 2; i++) {
					each("body svg", svg => { const more = typeset(svg); if (i && given.has(svg)) want(svg, more); });
					fitText();
					alike();
				}
				// Those that share their scale keep doing so.
				for (const [svg, more] of [...wants]) each("svg[viewBox]", other => { if (given.get(other)?.join() === given.get(svg).join()) want(other, more); });
				return wants;
			};
			const reaches = part => { const { left, right } = part.getBoundingClientRect(); return Math.max(right, left + part.scrollWidth * (Number(part.style.zoom) || 1)) > root.getBoundingClientRect().right + 1; };
			/** Shows the smallest part around what sticks out on the right whole, and smaller. The picture of the drawing has it large. */
			const shrink = part => {
				const { overflowX } = getComputedStyle(part), out = [...part.children].filter(child => reaches(child) && (overflowX !== "hidden" || child.textContent.trim()));
				if (overflowX === "hidden" && !out.length) return;
				const at = part.getBoundingClientRect(), end = root.getBoundingClientRect().right;
				if (at.right <= end + 1 && out.length && out.every(child => !child.matches("svg") && child.getBoundingClientRect().right <= at.right + 1)) return out.forEach(shrink);
				// What needs much more room is laid out the way it is on a wide screen.
				const room = Math.min(at.right, end) - at.left, needs = Math.max(at.width, part.scrollWidth);
				part.style.zoom = room / (needs > room * 1.4 && !part.matches(".dshe-chart") ? Math.max(needs, start.wide) : needs);
				for (let i = 0; i < 4 && reaches(part); i++) part.style.zoom *= 0.97 * room / Math.max(room, part.getBoundingClientRect().width, part.scrollWidth * part.style.zoom);
				shrunk.add(part);
			};
			const shrunk = new Set();
			const fit = () => {
				larger.clear();
				for (const part of shrunk) part.style.zoom = "";
				shrunk.clear();
				each("svg[viewBox]", svg => { if (named.has(svg)) named.get(svg).short = false; });
				each(".dshe-larger,.dshe-below", part => part.classList.remove("dshe-larger", "dshe-below"));
				// Nothing scrolls sideways, also not what the reply made to.
				each("body :not(svg *,script,style)", part => { if (part.scrollWidth > part.clientWidth + 1 && part.scrollHeight <= part.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(part).overflowX)) part.style.setProperty("overflow", "visible", "important"); });
				stack();
				each(".dshe-talk,table", host => {
					const room = host.matches("table") ? host.parentElement : host;
					for (const size of [13, 12, 11]) {
						host.style.setProperty("--size", size + "px");
						host.classList.toggle("dshe-close", size < 13);
						if (room.scrollWidth <= room.clientWidth + 1) break;
					}
				});
				graphs.forEach(host => host.paint());
				charts.forEach(layout);
				for (let round = 0; round < 6; round++) if (![...arrange()].filter(([svg, more]) => ease(svg, more)).length) break;
				widths();
				each("body svg", outline);
				each("body svg", arrows);
				if (!start.picture) for (const part of [...document.body.children]) if (!part.matches("script,style") && reaches(part)) shrink(part);
				showNames();
			};
			addEventListener("change", fit);
			let width = 0;
			addEventListener("resize", () => { if (drawn && innerWidth !== width) { width = innerWidth; fit(); } });
			const measure = () => {
				const next = Math.ceil(Math.max(root.getBoundingClientRect().height, document.body.scrollHeight));
				if (next === height) return;
				height = next;
				root.style.overflowY = height > start.max ? "auto" : "hidden";
				if (drawn) send({ height });
			};
			addEventListener("DOMContentLoaded", () => {
				loaded = true;
				if (problem && typeof draw !== "function") return fail(problem);
				each("svg:not([viewBox])", svg => {
					const width = parseFloat(svg.getAttribute("width")), tall = parseFloat(svg.getAttribute("height"));
					if (width && tall) svg.setAttribute("viewBox", "0 0 " + width + " " + tall);
				});
				each(".dshe-arrows", chart);
				each(".dshe-axes", graph);
				if (graphs.length) {
					const own = typeof draw === "function" ? draw : undefined;
					window.draw = values => { own?.(values); for (const host of graphs) host.paint(); };
				}
				each(INPUTS, dress);
				views();
				each(INPUTS, input => {
					const value = start.values?.[nameOf(input)];
					if (value === undefined) return;
					if (input.type === "checkbox") input.checked = value;
					else if (input.type === "radio") input.checked = input.value === value;
					else input.value = value;
				});
				label();
				// What a script cannot work out without such a value stays as it was written.
				const written = document.body.innerHTML, broken = () => /\bNaN\b|\bundefined\b/.test(document.body.innerHTML), was = broken();
				const restore = () => { document.body.innerHTML = written; still = true; redraw(); };
				try { redraw(); if (asked && !graphs.length && broken() && !was) restore(); }
				catch (error) { if (!asked || graphs.length) return fail(error?.message); restore(); }
				// A new frame can have no width yet, and one outside the view gets no layout events: ask with a timer.
				const settle = () => {
					if (!innerWidth) return setTimeout(settle, 30);
					width = innerWidth;
					each("svg[viewBox]", svg => { const box = svg.viewBox.baseVal; if (box?.width && box.height) given.set(svg, [box.x, box.y, box.x + box.width, box.y + box.height]); });
					// Views inside one SVG share its size.
					root.classList.add("dshe-all");
					tryValues();
					each("svg[viewBox]", svg => { if (given.has(svg)) trim(svg); });
					alike();
					root.classList.remove("dshe-all");
					each("svg[viewBox]", limit);
					fit();
					// A picture is as wide as all of it.
					for (let i = 0; start.picture && i < 4; i++) {
						const more = Math.max(...[...document.body.children].map(part => Math.max(part.offsetWidth, part.scrollWidth) - document.body.clientWidth));
						if (!(more > 1)) break;
						root.style.width = root.offsetWidth + more + "px";
						fit();
					}
					measure();
					if (height < 4) return send({ error: start.copy.empty });
					drawn = true;
					if (start.picture) return photograph().then(picture => send({ picture }), () => send({ error: "" }));
					send({ ready: true, height });
					new ResizeObserver(measure).observe(root);
					if (start.open) {
						root.style.cursor = "zoom-in";
						Object.assign(document.body, { title: start.open, tabIndex: 0 });
						addEventListener("click", event => { if (!event.target.closest("a,summary,input,select,label,.dshe-control,.dshe-play") && getSelection().isCollapsed) send({ open: true }); });
						addEventListener("keydown", event => { if (event.key === "Enter" && event.target === document.body) send({ open: true }); });
					}
					new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) stopPlay(); }).observe(root);
				};
				settle();
			});
		}
		/** Text on an arrow: "--yes-->", "== yes ==>" or "-. yes .->". */
		const ON_ARROW = /\s*(?<![-=.<])(?:--|==|-\.)(?![->=.|])\s*([^|<>]*?[^|<>\s=.-])\s*(?:--+|==+|\.+-+)>\s*/g;
		/** Flowcharts and messages the way Mermaid has them, as the plain lines with arrows that charts are made of. Nothing for its other kinds. */
		function mermaidLines(code) {
			const lines = code.replace(/^\s*---\n[\s\S]*?\n---\s*\n/, "").split("\n").map(line => line.replace(/%%.*/, "").trim().replace(/;$/, "")).filter(Boolean);
			const kind = /^(graph|flowchart|sequenceDiagram)\b/.exec(lines[0] ?? "")?.[1], names = new Map(), out = [];
			const clean = text => text.replace(/<br\s*\/?>|\\n/gi, " ").replace(/<\/?[a-z][^>]*>/gi, "").replace(/^\s*(["'`]+)([\s\S]*)\1\s*$/, "$2").replace(/#quot;|&quot;/g, "\"").replace(/&amp;/g, "&").replace(/\s*(?:-+>|=+>|→)\s*/g, " to ").replace(/[|<>]/g, " ").replace(/\s+/g, " ").trim();
			if (kind === "sequenceDiagram") {
				const pairs = new Set(), who = name => names.get(name) ?? name;
				for (const line of lines.slice(1)) {
					const [, id, as] = /^(?:create\s+)?(?:participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/.exec(line) ?? [];
					if (id) { names.set(id, clean(as ?? id)); continue; }
					if (/^(?:autonumber|activate|deactivate|title|destroy)\b/.test(line)) continue;
					const [, near, note] = /^note\s+(?:over|left of|right of)\s+([^,:]+)[^:]*:\s*(.+)$/i.exec(line) ?? [];
					if (near) { out.push(who(near.trim()) + ": " + clean(note)); continue; }
					const [, from, to, text] = /^(.+?)\s*<?<?--?(?:>>|>|x|\))\s*[+-]?\s*([^:]+?)\s*:\s*(.+)$/.exec(line) ?? [];
					if (!from) return; // Loops and choices need more than lines.
					pairs.add(from + "\n" + to);
					out.push(who(from) + " -> " + who(to) + ": " + clean(text));
				}
				const all = new Set([...pairs].flatMap(pair => pair.split("\n")));
				return all.size > 1 && all.size < 6 && [...pairs].some(pair => { const [a, b] = pair.split("\n"); return a !== b && pairs.has(b + "\n" + a); }) ? out.join("\n") : undefined;
			}
			if (!kind && (/<[a-z/!]/i.test(code) || !/^\s*\w+(?:\[.+\]|\{.+\})\s*(?:--|==|-\.)/m.test(code))) return;
			const id = "[\\p{L}\\p{N}_]+(?:[-.][\\p{L}\\p{N}_]+)*", LINK = /\s*<?(?:-+\.+-+|-{2,}|={2,})(?:>|[xo](?=\s))?\s*(\|[^|]*\|)?\s*/;
			const NODE = new RegExp("(" + id + ")(\\[\\[|\\[\\(|\\[/|\\[\\\\|\\(\\[|\\(\\(\\(|\\(\\(|\\{\\{|\\[|\\(|\\{|>)(\"?)(.*?)\\3(\\]\\]|\\)\\]|/\\]|\\\\\\]|\\]\\)|\\)\\)\\)|\\)\\)|\\}\\}|\\]|\\)|\\})(?=\\s*(?:$|&|-|=|<|:::))", "gu");
			for (const line of lines.slice(kind ? 1 : 0)) {
				if (/^(?:subgraph|end|direction|classDef|class|style|linkStyle|click|acc\w+)\b(?!\s*(?:-|=|\[|\(|\{))/.test(line) || line.includes("~~~")) continue;
				const plain = line.replace(NODE, (_, name, open, quote, text) => { names.set(name, clean(text)); return name; }).replace(/:::[\w-]+/g, "").replace(ON_ARROW, " -->|$1| ");
				const parts = plain.split(LINK);
				for (let i = 2; i < parts.length; i += 2) for (const from of parts[i - 2].split("&")) for (const to of parts[i].split("&")) if (from.trim() && to.trim()) out.push([from.trim(), to.trim(), parts[i - 1]]);
			}
			const called = name => names.get(name) || name;
			return out.length ? out.map(([from, to, says]) => called(from) + " ->" + (says?.trim().length > 2 ? "|" + clean(says.replace(/\|/g, "")) + "| " : " ") + called(to)).join("\n") : undefined;
		}
		/** Lines with arrows become the chart that visualFrame draws, unless they belong to something with a meaning of its own. */
		/** So do an x axis and the formulas below it. */
		function visualAxes(code) {
			// Lines of a list or in backticks are the same lines.
			if (/^[ \t]*(?:[-*•][ \t]+`?|`)x\s*[:=]/im.test(code)) code = code.replace(/^[ \t]*(?:[-*•][ \t]+)?(`?)([^<>`\n{};]+?[:=][^`\n;]+?)\1[ \t]*$/gm, "$2");
			// A "<" with a space or a number behind it belongs to a formula.
			return code.replace(/^(?:[ \t]*y\s*[:=][^<\n]*\d[^<\n]*\n)?[ \t]*x\s*(?::[^<\n]*\d|=[^<\n]*\d\s*(?:to|\.\.+|\u2013)\s*[^\s<]*\d)[^<\n]*\n(?:[ \t]*(?:(?:[^<:\n]+:|[^<=\n]+=)(?:[^<\n]|<(?=[\s\d=]))+)?(?:\n|$))+/gim, (lines, at) => {
				const before = code.slice(0, at);
				let inside = 0;
				for (const tag of ["script", "style", "svg", "pre", "table"]) inside += (before.match(new RegExp("<" + tag + "\\b", "gi"))?.length ?? 0) - (before.match(new RegExp("</" + tag + "\\b", "gi"))?.length ?? 0);
				return inside > 0 ? lines : '<div class="dshe-axes">' + lines.trim().replace(/</g, "&lt;") + "</div>\n";
			});
		}
		function visualArrows(code) {
			let inside = 0, open = false;
			return code.replace(/^([^<>\n]*[^<>\s])[ \t]*\n\s*[↓⬇]\ufe0f?\s*\n[ \t]*(?=[^<>\n]+$)/gm, "$1 -> ").split("\n").map(line => {
				if (!inside && !/<[a-z/!]/i.test(line) && /->|=>|→/.test(line)) {
					// A list of paths, and what stands on an arrow: "Office --abroad--> Plane".
					line = line.replace(/^\s*[-*•]\s+/, "").replace(/^\s*\d+[.)]\s+(?!.*(?:>|→)\s*\d+[.)]\s)/, "").replace(ON_ARROW, " ->|$1| ");
				}
				const path = !inside && !/<[a-z/!]/i.test(line) && (/[^\s<>-]\s*<?(?:-+>|=+>|→)\s*[^\s<>]/.test(line) || (open && /^\s*$|^[^:]+:\s+\S/.test(line)));
				for (const [, close] of line.matchAll(/<(\/?)(?:script|style|svg|pre|table)\b/gi)) inside = Math.max(0, inside + (close ? -1 : 1));
				const edge = path === open ? "" : path ? '<div class="dshe-arrows">' : "</div>";
				open = path;
				return edge + line;
			}).join("\n");
		}
		/** Two frames: the policy of the outer one also keeps the inner one, where the reply's code runs, from opening any address. */
		// HTML tags end an SVG where they stand, so inside its text they become the SVG kind.
		const SVG_TAGS = { b: 'font-weight="bold"', strong: 'font-weight="bold"', i: 'font-style="italic"', em: 'font-style="italic"', small: 'font-size="smaller"', big: 'font-size="larger"',
			sub: 'baseline-shift="sub" font-size="smaller"', sup: 'baseline-shift="super" font-size="smaller"', u: 'text-decoration="underline"', span: "" };
		const svgText = code => code.replace(/<text\b[^>]*>[\s\S]*?<\/text>/g, text => text.replace(/<br\s*\/?>/g, " ")
			.replace(/<(\/?)(b|strong|i|em|small|big|sub|sup|u|span)\b/g, (_, end, name) => end ? "</tspan" : ("<tspan " + SVG_TAGS[name]).trim()));
		function visualDocument(code, start) {
			const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; frame-src 'none'; form-action 'none'; base-uri 'none'";
			const head = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + policy + '">';
			// The frame is as tall as its content, so heights in parts of the window would grow without end.
			code = svgText(visualArrows(visualAxes(mermaidLines(code) ?? code))).replace(/([\p{L}\p{N}])<small\b/gu, "$1 <small").replace(/(-?\d*\.?\d+)[dsl]?vh\b/g, "calc($1 * 5px)");
			const inner = head + '<meta name="viewport" content="width=device-width"><style>' + VISUAL_CSS + "</style><script>(" + visualFrame + ")(" + JSON.stringify({ ...start, wide: PICTURE_WIDTH }).replace(/</g, "\\u003c") + ")</script>" + (start.picture ? '<body class="dshe-photo"><h1 class="dshe-title">' + start.title.replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</h1>" : "") + code;
			return head + '<style>html{color-scheme:' + start.theme.scheme + '}html,body{height:100%;margin:0;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}</style><iframe sandbox="allow-scripts" title="'
				+ escapeAttribute(start.title) + '" srcdoc="' + escapeAttribute(inner) + '"></iframe>';
		}
		const escapeAttribute = text => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
		/** The series colors, and the same ones deep enough to fill a shape that carries a white label. */
		function visualColors(scheme) {
			const deep = scheme === "dark" ? "72%" : "80%";
			return Object.fromEntries([["deep", deep], ...VISUAL_SERIES[scheme].flatMap((value, i) => [["c" + (i + 1), value], ["d" + (i + 1), "color-mix(in srgb," + value + " " + deep + ",#10131a)"]])]);
		}
		function visualTheme(element) {
			const style = getComputedStyle(element), color = (name, fallback) => style.getPropertyValue("--dsw-alias-" + name).trim() || fallback;
			const [red, green, blue] = (style.color.match(/[\d.]+/g) ?? [0, 0, 0]).map(Number);
			const scheme = red + green + blue > 382 ? "dark" : "light"; // Light text means a dark page, whatever the theme is called.
			const text = color("label-primary", style.color), surface = color("bg-layer-1", scheme === "dark" ? "#232324" : "#ffffff"), mix = (part, ground) => "color-mix(in srgb," + text + " " + part + "%," + ground + ")";
			return { scheme, colors: { text, muted: mix(62, surface), line: mix(34, surface), hair: mix(14, surface), soft: mix(12, surface), // Nothing is see-through, so that things look solid and a line ends at a shape.
				surface, accent: VISUAL_SERIES[scheme][0], ...(scheme === "dark" ? { good: "#4fb06d", bad: "#e5685f" } : { good: "#2c8a50", bad: "#cf453c" }), font: style.fontFamily,
				...visualColors(scheme) } };
		}
		// A diagram that is mounted again keeps its size and the values the reader chose.
		const visualMemory = new Map();
		function rememberVisual(code, change) {
			const next = { ...visualMemory.get(code), ...change };
			visualMemory.delete(code);
			visualMemory.set(code, next);
			if (visualMemory.size > 60) visualMemory.delete(visualMemory.keys().next().value);
		}
		// Some browsers run the frame in the page's own process. Endless code would then freeze the chat every time it opens,
		// so a drawing that never finished waits for a tap.
		const visualMark = code => { let hash = 5381; for (let i = 0; i < code.length; i++) hash = hash * 33 + code.charCodeAt(i) | 0; return "dsh-enhanced.drawing." + (hash >>> 0).toString(36); };
		const marks = { has: key => { try { return localStorage.getItem(key) !== null; } catch { return false; } },
			set: key => { try { localStorage.setItem(key, "1"); } catch { /* Private browsing can refuse storage. */ } },
			clear: key => { try { localStorage.removeItem(key); } catch { /* as above */ } } };
		function VisualDrawing({ code, title, scheme, children }) {
			const box = React.useRef(null), frame = React.useRef(null);
			const [near, setNear] = React.useState(false);
			// A stopped reply can end inside a script, which browsers then skip without an error.
			const [error, setError] = React.useState(() => /<script(?![\s\S]*<\/script)/i.test(code) ? visualCopy("cut") : null);
			const [held, setHeld] = React.useState(() => marks.has(visualMark(code)));
			const [height, setHeight] = React.useState(() => visualMemory.get(code)?.height ?? 0), [ready, setReady] = React.useState(false);
			const [picture, setPicture] = React.useState(null);
			React.useEffect(() => {
				if (near || held || !box.current) return;
				if (typeof IntersectionObserver !== "function") return setNear(true);
				const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setNear(true); }, { rootMargin: "600px 0px", scrollMargin: "600px 0px" });
				observer.observe(box.current);
				return () => observer.disconnect();
			}, [near, held]);
			React.useEffect(() => {
				if (!near || held || error || !frame.current) return;
				const target = frame.current, mark = visualMark(code);
				const inner = () => target.contentWindow?.[0], still = isStill(code);
				let asked = false;
				const timer = setTimeout(() => finish({ error: visualCopy("slow") }), VISUAL_WAIT);
				const finish = message => {
					clearTimeout(timer);
					marks.clear(mark);
					if (message.error) setError(String(message.error).slice(0, 300));
					else setReady(true);
				};
				const receive = event => {
					const message = event.data?.dsheVisual;
					if (!message || event.source !== inner()) return;
					if (message.values) rememberVisual(code, { values: message.values });
					if (message.height > 0) {
						const next = Math.min(VISUAL_MAX_HEIGHT, message.height);
						rememberVisual(code, { height: next });
						setHeight(next);
					}
					if (message.ready || message.error) finish(message);
					if (message.open && still && !asked) {
						asked = true;
						visualPicture(code, { ...start(), values: visualMemory.get(code)?.values }).then(made => { asked = false; if (made && target.isConnected) setPicture(made); });
					}
				};
				const start = () => ({ theme: visualTheme(box.current), title: title || visualCopy("title"), max: VISUAL_MAX_HEIGHT, copy: { play: visualCopy("play"), pause: visualCopy("pause"), empty: visualCopy("empty"), script: visualCopy("script") } });
				addEventListener("message", receive);
				marks.set(mark);
				target.srcdoc = visualDocument(code, { ...start(), values: visualMemory.get(code)?.values, open: still && visualCopy("open") });
				return () => { clearTimeout(timer); marks.clear(mark); removeEventListener("message", receive); };
			}, [near, held, error, code]);
			React.useEffect(() => {
				if (!ready || !box.current) return;
				const theme = visualTheme(box.current);
				frame.current.style.colorScheme = theme.scheme;
				frame.current.contentWindow?.[0]?.postMessage({ dsheTheme: theme }, "*");
			}, [ready, scheme]);
			if (held) return React.createElement("div", null, React.createElement("div", { className: "dshe-visual-note" }, React.createElement("span", null, visualCopy("held")),
				React.createElement(Button, { variant: "outline", onClick: () => { marks.clear(visualMark(code)); setHeld(false); setNear(true); } }, visualCopy("draw"))), children);
			if (error) return React.createElement("div", null, React.createElement("p", { className: "dshe-visual-note", role: "status" }, visualCopy("failed", { reason: error })), children);
			return React.createElement("div", { ref: box, className: "dshe-visual", "data-dshe-visual": ready ? "ready" : "drawing" },
				title ? React.createElement("div", { className: "dshe-visual-title" }, title) : null,
				near ? React.createElement("iframe", { ref: frame, sandbox: "allow-scripts", title: title || visualCopy("title"), style: { height: height || 1, visibility: ready ? undefined : "hidden" } }) : null,
				ready ? null : React.createElement(VisualWait, { height }),
				picture ? React.createElement(ImageLightbox, { src: picture, alt: title || visualCopy("title"), labels: { dialog: title || visualCopy("title"), close: visualCopy("close") }, onClose: () => setPicture(null) }) : null);
		}
		function VisualWait({ height = 0 }) {
			return React.createElement("div", { className: "dshe-visual-wait", style: height ? { position: "absolute", inset: 0 } : undefined, role: "status" },
				React.createElement(StateDot, { state: "ongoing" }), React.createElement("span", null, visualCopy("drawing")));
		}
		/** Some replies end a drawing with a tag instead of the fence. What follows is text again. */
		function visualEnd(code) {
			const [drawing, ...rest] = code.split(/\n<\/visual>[ \t]*(?:\n|$)/);
			return rest.length ? [drawing, rest.join("\n").trim()] : [code];
		}
		function VisualFence(props) {
			const enabled = useFeature("visuals"), [code, text] = visualEnd(props.code);
			if (!enabled || text === undefined) return React.createElement(VisualBlock, props);
			return React.createElement(React.Fragment, null, React.createElement(VisualBlock, { ...props, code, streaming: false }),
				text ? React.createElement("div", { style: { marginTop: 16 } }, React.createElement(MarkdownText, { text, labels: IMAGE_MARKDOWN_LABELS })) : null);
		}
		function VisualBlock({ code, meta, streaming, children, useTheme }) {
			const enabled = useFeature("visuals");
			const scheme = useTheme?.(snapshot => snapshot.active);
			const [whole, setWhole] = React.useState(null);
			// The rest of the reply can still be on its way. Code that ends with a closing tag and stops growing is complete.
			React.useEffect(() => {
				if (!enabled || !streaming || !/<\/[a-z]+>\s*$/i.test(code)) return;
				const timer = setTimeout(() => setWhole(code), 900);
				return () => clearTimeout(timer);
			}, [enabled, streaming, code]);
			if (!enabled) return children;
			if (streaming && whole !== code) return React.createElement("div", { className: "dshe-visual", "data-dshe-visual": "writing" },
				meta?.trim() ? React.createElement("div", { className: "dshe-visual-title" }, meta.trim()) : null, React.createElement(VisualWait));
			return React.createElement(VisualDrawing, { key: code, code, title: meta?.trim(), scheme, children });
		}
		/** Many models know Mermaid. What a chart here can show is drawn the same way, the rest stays the code it is. */
		function MermaidFence(props) {
			return mermaidLines(props.code) ? React.createElement(VisualFence, props) : props.children;
		}
		const VISUAL_BOX_CSS = `
.dshe-visual { position: relative; box-sizing: border-box; min-width: 0; min-height: 56px; padding: 16px; border: .5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg, 12px); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
@media (max-width: 767px) { .dshe-visual { padding: 14px; } }
@media (max-width: 767px) { [role="dialog"] > div:has(> img[src^="data:image/png"]) { padding-inline: 8px; } }
.dshe-visual-title { margin: 0 0 12px; text-wrap: balance; font-size: 15px; font-weight: 600; line-height: 21px; overflow-wrap: anywhere; }
.dshe-visual > iframe { display: block; width: 100%; border: 0; background: transparent; }
.dshe-visual-wait { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 24px; color: var(--dsw-alias-label-tertiary); font-size: 13px; line-height: 20px; }
.dshe-visual-note { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin: 0 0 8px; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; overflow-wrap: anywhere; }`;
		function registerVisuals(ctx) {
			ctx.effect?.(() => watchFeature("visuals", () => installResponsiveStyle("visuals", VISUAL_BOX_CSS)), "dsh-enhanced diagram styles");
			ctx.slots.inject("conversation.chat.markdown.fence", () => ctx.slots.register({ name: "conversation.chat.markdown.fence", key: "visual", id: "dsh-enhanced.visual" }, VisualFence));
			ctx.slots.inject("conversation.chat.markdown.fence", () => ctx.slots.register({ name: "conversation.chat.markdown.fence", key: "mermaid", id: "dsh-enhanced.mermaid" }, MermaidFence));
		}
		function presentedMediaCard({ file, sessionId, kind, openFile, menu }, ...content) {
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
				React.createElement("figcaption", { className: "dshe-media-caption" }, head,
					React.createElement(DownloadButton, { url: fileUrl({ sessionId, seq: file.seq, index: file.index }), name })),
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
			return presentedMediaCard({ file, sessionId, kind: "image", openFile, menu },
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
			/* Sized like DSH's "open with" button beside it; the hit area reaches past the frame for fingers. */
			.dshe-download { position: relative; box-sizing: border-box; display: inline-flex; flex: none; align-items: center; justify-content: center;
				align-self: center; width: 24px; height: 24px; margin-inline-end: 6px; padding: 0; border: 0; border-radius: var(--dsw-radius-sm, 6px);
				background: none; box-shadow: inset 0 0 0 .5px var(--dsw-alias-border-l4); color: var(--dsw-alias-label-primary); cursor: pointer; }
			.dshe-download::after { content: ""; position: absolute; inset: -8px -3px -8px -8px; }
			.dshe-media-caption > .dshe-download, .dshe-media-caption > * > .dshe-download { margin-inline-end: 0; }
			.dshe-download-tool { width: 28px; height: 28px; margin-inline-end: 4px; box-shadow: none; color: var(--dsw-alias-label-secondary); }
			@media (hover: hover) { .dshe-download:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); } }
			.dshe-download:focus-visible { background: var(--dsw-alias-interactive-bg-hover); }
			.dshe-download:disabled { cursor: default; }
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
			return presentedMediaCard({ file, sessionId, kind: "video", openFile, menu },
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
			return presentedMediaCard({ file, sessionId, kind: "audio", openFile, menu },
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


		/* Chat vs Work. Every Chat conversation works in a folder of its own inside the
		 * host's Chat folder and asks before it changes anything else; the host enforces
		 * that. A new conversation chooses between them with the Chat | Work switch (the
		 * folder chip is hidden while Chat is chosen), Chat composers carry a "Chat"
		 * badge in place of the permission picker, and the sidebar lists Chat
		 * conversations in their own collapsible section above Workspaces instead of as
		 * a workspace. Work is every other workspace; the switch returns to the one last
		 * used. */
		const CHAT_NS = "dsh-enhanced-chat";
		const LAST_WORK_KEY = "dsh-enhanced.last-work-workspace";
		const CHAT_COLLAPSED_KEY = "dsh-enhanced.chat-collapsed";
		const CHAT_VIEW_KEY = "dsh-enhanced.chat-view";
		const WORKSPACES_COLLAPSED_KEY = "dsh-enhanced.workspaces-collapsed";
		const NATIVE_VIEW_KEY = "dsh.workspace.view.v5";
		const CHAT_ROWS = 5;
		const chatEn = {
			chat: "Chat", work: "Work", mode: "Conversation type",
			chatHint: "Chat: general questions and conversation, with any model. Each chat can save files in a folder of its own.",
			workHint: "Work: a conversation in a project folder, with that project's permissions.",
			noWork: "Add a workspace in the sidebar to start Work conversations.",
			badge: "Chat",
			badgeHint: "This chat can save files in its own folder. It asks before it changes anything else on this computer.",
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
			chatHint: "对话：一般问题与交流，可使用任意模型。每个对话都可以在自己的文件夹中保存文件。",
			workHint: "工作：在项目文件夹中进行的会话，使用该项目的权限。",
			noWork: "请先在侧边栏添加工作区，才能开始工作会话。",
			badge: "对话",
			badgeHint: "此对话可以在自己的文件夹中保存文件。修改此计算机上的其他内容之前会先询问。",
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
[data-conversation-content]:not([data-conversation-session]):has([data-dshe-opening]) [data-composer-seat]{pointer-events:none}
[data-conversation-content]:not([data-conversation-session]):has([data-dshe-opening]) :is([class*="_heroWorkspaceRow"],[data-composer-placeholder]){visibility:hidden}
[data-conversation-content]:not([data-conversation-session]):has([data-dshe-opening]) [data-composer-card]::after{color:transparent}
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
/* The label keeps its size, so what holds it is never narrower. A crowded row shortens the model name instead. */
[class*="_tools"]:has([data-dshe-chat-badge][data-mode="chat"]),[class*="_modes"]:has([data-dshe-chat-badge][data-mode="chat"]){min-width:min-content}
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
				const { phase, items } = useStore(workspaceStore) ?? {};
				const [late, setLate] = react.useState(false);
				react.useEffect(() => { setLate(false); const timer = setTimeout(() => setLate(true), 10000); return () => clearTimeout(timer); }, [selection?.sessionId]);
				return React.createElement(React.Fragment, null,
					// Until a conversation is there, DSH asks for a workspace. The question only stands when none comes.
					!late && (phase !== "ready" || items?.length > 0) ? React.createElement("span", { "data-dshe-opening": "", hidden: true }) : null,
					renderFactorySlot("workspace.picker", { open: open && !busy, anchorRef, selectedId, onClose,
						onPick: workspaceId => { onClose(); void changeWorkspace(selection?.sessionId, chatTarget(workspaceId, home)); } }));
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
			/** Deleting or archiving the open conversation leaves DSH with none, on a page that offers neither a model
			 * nor Chat. A new conversation in the same place follows. What a loading page opens stays DSH's choice. */
			scope.effect(() => {
				let place;
				const target = () => {
					const { phase, items = [] } = workspaceStore.getSnapshot() ?? {}, home = chatHome.getSnapshot();
					if (phase !== "ready") return;
					return items.some(item => item.workspaceId === place) ? place : workTarget(items, sessionStore.getSnapshot()?.byId, home) ?? items[0]?.workspaceId;
				};
				const open = () => selectionStore.getSnapshot()?.sessionId;
				const follow = () => {
					const id = open();
					if (id !== undefined) place = workspaceStore.getSnapshot()?.items?.find(item => item.sessionIds?.includes(id))?.workspaceId ?? place;
					// DSH is still busy closing the old one at this point.
					else if (place !== undefined) queueMicrotask(() => {
						const next = place !== undefined && open() === undefined && target();
						if (next) { place = undefined; scope.uiWorkspace.startSession(next); }
					});
				};
				follow();
				const stops = [selectionStore, workspaceStore].map(store => store.subscribe(follow));
				return () => { for (const stop of stops) stop(); };
			}, "dsh-enhanced conversation after a deleted one");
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

		/** Sessions that finished or wait for the user, as the sidebar marks them. Subagents and archived or deleted sessions have no mark there. */
		function unreadSessions(statuses, sessions, workspaces) {
			if (workspaces?.phase !== "ready") return 0;
			const archived = new Set(workspaces.archivedSessionIds ?? []);
			let count = 0;
			for (const [id, status] of statuses) {
				const session = sessions?.byId?.[id];
				if (!session || session.blank || session.origin === "subagent" || archived.has(id)) continue;
				const [mark] = chatStatuses(session, status, runningSubagentCount(sessions.projectionsBySession, sessions.byId, id, statuses), key => key);
				if (mark.state === "warning" || mark.state === "done") count++;
			}
			return count;
		}
		/** Keeps a number in front of the tab's name, while DSH goes on writing the name itself. */
		function createTitleCount(page = document, Observer = MutationObserver) {
			let count = 0, name, written;
			const show = () => {
				if (page.title !== written) name = page.title;
				written = ((count ? "(" + count + ") " : "") + name).trim();
				if (page.title !== written) page.title = written;
			};
			const observer = new Observer(show), node = page.querySelector("title");
			if (node) observer.observe(node, { childList: true, characterData: true, subtree: true });
			show();
			return { set(value) { if (value !== count) { count = value; show(); } }, close() { observer.disconnect(); count = 0; show(); } };
		}
		function registerTabCount(ctx) {
			ctx.effect(() => watchFeature("tabCount", () => {
				const stores = [ctx.uiSession.sessionStatus, ctx.sessions.list, ctx.workspaces.list], title = createTitleCount();
				const update = () => title.set(unreadSessions(...stores.map(store => store.getSnapshot())));
				const stops = stores.map(store => store.subscribe(update));
				update();
				return () => { for (const stop of stops) stop(); title.close(); };
			}), "dsh-enhanced unread count in the tab name");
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
			if (typeof ctx.inject === "function") ctx.inject(["uiSession", "uiSession.sessionStatus", "sessions", "workspaces"], registerTabCount);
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
			registerDownloads(ctx);
			registerVisuals(ctx);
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
			completionSound: { createChime, claimSound, muteSound, watchCompletions }, tabCount: { unreadSessions, createTitleCount }, createUndoStore, registerTurnUndoUi,
			continuationDefinition, registerContinuationUi, composerContinuation, continuationComposerEmpty, continuationComposerSeat, observeContinuationComposer, CONTINUE_COMPOSER_CSS, setContinueNoticesShown, createTouchStopGuard,
			visuals: { registerVisuals, visualDocument, visualEnd, mermaidLines, MermaidFence, isStill, visualColors, visualFrame, VisualFence, visualMemory, visualMark, VISUAL_SERIES },
			createLoginEntryVisibility, registerUiSettings, LOGIN_ENTRY_CSS, LOGIN_ROW_SELECTOR, LOGIN_ICON_PATH,
			questionCard: { selector: QUESTION_CARD, css: QUESTION_CARD_CSS, install: installQuestionCardStyles },
			restartConversationDefinition,
			chatWork: { inChatFolder, workTarget, chatRows, chatHiddenCss, workspaceOrderCss, workspaceRecency, chatStatuses, runningSubagentCount, shortAge, createDraftNavigation, setSidebarListCollapsed, CHAT_CSS, CHAT_CURRENT_CSS }
		};
		return module.exports;
	}
});
