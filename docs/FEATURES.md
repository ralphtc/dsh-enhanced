# Feature guide

[Overview](../README.md) · [Settings and defaults](SETTINGS.md) · [Data and permissions](PRIVACY.md)

## Conversations

- **Chat and Work.** Switch from the new-conversation screen. Every chat gets a folder of its own, made on first use, where it can save files. DSH uses that folder as the workspace for confined commands and edits. [Host permissions and temporary directories](PRIVACY.md) also apply. Model selection stays available and a badge identifies Chat. Work uses a project and its own permissions. The picker remembers the last workspace. Chat is independent of the DSH agent preset named `chat`.
- **Switching drafts.** The switch transfers compatible unsent content to an available conversation. Check attachments before sending. Existing project history stays with the original conversation.
- **Sidebar.** Chats and Workspaces collapse separately. Search chats, clear a search, show more than the first five, sort by name or last update, filter by archive state and pin frequently used conversations. Workspace recency accounts for conversation activity. The sidebar preserves selection and reveals search when invoked by shortcut.
- **Chat actions.** Create, rename, fork, archive, unarchive, copy the session ID, pin, unpin or delete. Status indicators cover work in progress, delegated agents, approvals, plan review and unread completions. Stopping active work to archive a chat requires confirmation.
- **Interface.** English and Chinese interface strings cover the main controls. Narrow question cards stack their actions and give long prompts a scrolling area so answers stay reachable. The optional login preference hides the DeepSeek sign-in entry in the sidebar menu. Authentication continues to operate.

- **Sound.** A short rising tone plays in the browser when a main agent finishes, and a falling one when its turn ends in an error. It waits until queued messages, goals and running subagents are done, and stays silent when you press Stop. It also stays silent while DSH is in front, unless you choose [**Always**](SETTINGS.md#drawings-sound-and-tab-name). One tab plays it. Browsers allow sound only after you click or type on the page once, and phones usually mute a page in the background.
- **Unread sessions in the tab name.** A number such as `(2)` in front of the browser tab’s name counts the sessions that finished, failed or are waiting for your answer, as the sidebar marks them. Opening a finished session or answering takes it off the count, on your other devices as well. Working, archived and deleted sessions and subagents are not counted.

### Recover a deleted conversation

Choose **Delete chat** or **Delete session** from the menu. An idle conversation moves to the bin with an Undo action. When work is active, review the affected turn, subagents, jobs and schedules before confirming the stop. Deleted sessions disappear from regular lists, archives and search.

Open **Settings → Recycle Bin** to search by title and review deletion and expiry dates. Recover restores identity, history, workspace, archive state and pin where available. Stopped work stays stopped. Retention is **14 days** unless you choose 7, 30 or 90 there. A new choice applies to later deletions, and chats already in the bin keep their deadline. Expired chats are removed at startup and roughly once a minute. A Chat conversation’s folder stays until then and is removed with it. Project files are never touched. Delegated child histories follow the parent. Independent forks are retained, with dependent logs migrated when supported. A busy writer, unsupported migration or storage error can delay removal. This feature requires local DSH JSONL persistence. [Storage and removal](PRIVACY.md)

## Follow a task across turns

| Command | Effect |
| --- | --- |
| `/review` · `/review FOCUS` | Have a separate read-only agent review the uncommitted changes, else this branch, else the last commit |
| `/review changes` · `/review branch` · `/review commit` | Choose what to review. Add a focus after it if you like |

A command such as `npm test --if-present` or `vitest run --passWithNoTests` can exit successfully without running any tests. Enhanced marks that exit as partial evidence. Run a required check to confirm the result.

### How verification works

- **Progress.** The plugin reads native goals and to-dos and keeps bounded records of the current work. A fresh turn without open tasks or an active goal can start a new record.
- **Discovery.** Complete observed manifests can suggest checks for JavaScript, Rust, Go, Python, Make, Maven, Gradle and Composer projects. Suggestions do not authorize or run scripts. Review the scripts first.
- **Check evidence.** Recognized foreground checks include common test and build tools and configured tool names. Simple directory changes and supported chains can be recognized. Background work, filters, complex scripts and unobserved external edits can escape tracking.
- **Revision tracking.** File observations, version metadata and fingerprints help identify changed or missing inputs. A later edit can invalidate a previous pass. A configured tool can report which files its check covers, and that result survives unrelated changes. Manual refresh rechecks supported metadata. A newer attempt supersedes the corresponding older result even if it failed or stopped.
- **Verification tab.** Lists the recent checks of the current work, newest first. Passed, failed, partial, outdated, cancelled, blocked and uncertain results remain distinct. Select a check to see its output. A successful command says nothing about requirements that it does not test.
- **Reminders.** Short reviews can appear after edits, stale evidence, presentation, task completion and compaction. A final review can flag unresolved checks. These notes leave completion decisions with the user and agent.
- **Repeated work.** Bounded fingerprints detect repeating two-to-four-action sequences and recurring errors across calls. Exclusions reduce noise from polling, waiting and pagination. A cooldown limits repeats. Recovery hints describe uncertain outcomes and avoid automatic replay of actions.

### Review by a second agent

`/review` starts a subagent on the chat’s current model with a fresh view of the changes. It can read and search files. It gets a shell only where DSH confines commands, and that shell stays in the read-only sandbox. Every other tool is refused, whatever permissions the chat has. The findings return to the chat with numbers, and nothing changes until you say which ones to fix. The command needs DSH’s local subagents. Outside Git, name the files to review. If Git cannot read the requested changes or its output is interrupted or truncated, the review stops and explains the problem. A repository awaiting its first commit can still be reviewed for staged and untracked files.

### Agent limits per model

Under **Settings → Models**, choose which models may use subagents and how many agents can run at once, counting the main agent. A maximum of 1 keeps a model from starting subagents. The agent learns the number for its current model, and again when you switch models or change the setting. See [Agent limits](SETTINGS.md#agent-limits).

### Undo the changes of one turn

The options for undo, checks and reviews are in [Agent work](SETTINGS.md#agent-work).

**Undo changes** appears below a reply whose turn changed files. The dialog lists every file, and you can leave some out. **Reapply changes** brings them back. The agent is told with your next message.

- Inside a Git repository this covers all tracked and new files, whichever tool or command changed them. Elsewhere, and for ignored files, it covers the `write`, `edit` and `apply_patch` tools.
- Files are compared at the start and end of the turn, so changes that you made in between are included. Files that another chat changed with its file tools are left out, but what its commands changed cannot be told apart. Subagents that ran during the turn are included as well.
- A file that changed again later is left alone and named in the result. Undo later turns first to go further back.
- The repository, its index and its history are never written. Commits stay, and so do effects outside the files.
- Not covered: files over the size limit (32 MB by default), repositories with more than 50,000 files, nested repositories, files on a remote execution host, and a repository that Git takes too long to list. Git’s converted line endings are detected and such a file is marked as not restorable when its original bytes are unknown.

### Edit and delivery checks

**When an edit does not match**, the failed result also shows the closest text in the file with its line numbers and the first difference. For text that occurs several times it lists the lines. Files over 1 MiB are skipped.

**Project checks** run the checkers that the project itself configures and has installed: `tsc` or `vue-tsc`, ESLint, Biome, Ruff, Pyright, mypy, `go vet` and `cargo check`. Nothing is installed or downloaded. Type checkers run once before the first edit, which can delay that edit by up to 25 seconds, so only new errors are reported. The agent sees errors in the files it edited with a later tool result, and anything still new once more before it finishes. At most one checker runs at a time, for up to 90 seconds.

Checkers run in DSH’s sandbox, read-only except for the compilers that need their build folder. Those that can execute project code, such as ESLint and mypy plugins or build scripts, are skipped when DSH does not confine commands. A checker that is missing, broken or too slow reports nothing. No note is not proof of a clean project.

**On successful edits** the plugin compares the before and after values of top-level `write`, `edit` and `apply_patch` calls. It reports newly introduced syntax errors and can flag empty text or conflict markers. The parsers cover JavaScript modules and CommonJS, supported TypeScript, strict JSON, inline HTML scripts, Python and Bash. Type checking, execution and full linting remain separate. JSX, Flow, declarations, minified bundles, known JSONC configs, external scripts and templates may be skipped.

Checks use Node, isolated Python compilation or Bash syntax mode. Limits are eight files per call, 1 MiB per source or 4 MiB for JSON, 16 inline scripts, two concurrent workers, five seconds per worker and eight seconds per call. Skipped checks, missing interpreters, timeouts and unchanged errors may produce no note.

**On file presentation** Enhanced reviews up to eight eligible local workspace files. It checks empty files and can examine JSON syntax, CSV/TSV row widths, PDF framing, ZIP structure, DOCX/PPTX parts and XLSX parts and sampled error cells. Ordinary content inspection is limited to 4 MiB per file with a short deadline. A successful structural check cannot confirm layout or factual accuracy.

**Archive review** reads directory metadata for ZIP, JAR, WAR, EPUB, APK, WHL, ODT, ODS and ODP. It flags unsafe paths, possible secrets, private profiles and development debris. The guard can withhold sensitive or unsafe presentations. A direct Markdown link bypasses presentation checks. Unsupported formats, timeouts, more than 20,000 entries or a directory over 4 MiB may leave files unchecked. Inspect the contents separately.

## Recovery and long conversations

- **Continue and retry.** The composer can offer continuation for a stopped or limited reply, or retry for an eligible failed request without an answer or tool activity. The current turn, pending input and draft state matter. Stop and queued messages take priority. Automatic continuation applies only to output limits, is bounded and uses the normal inference and permission path. A continuation can consume additional tokens and invoke tools.
- **Broken tool calls.** A model can break off a tool call halfway. The server then passes it on as an ordinary answer, which would end the turn with the work undone. Enhanced tells the agent that nothing was run and lets it make the call again, once in a row. Calls quoted in code are left alone. [Turn this off](SETTINGS.md#enhanced-features) if your model server repairs such calls itself.
- **Restore instructions.** After compaction a bounded message can restore the user’s own words in chronological context, preserving both ends of long excerpts. Available space limits the notice to at most 24,000 characters. Adaptive restoration changes the space allocated per message. A separate task summary can restore the goal, changes, evidence and outstanding failures.
- **Repeated reads.** When a complete baseline remains visible, later whole-file reads or foreground check results can show changes and elide unchanged sections. Small savings, uncertainty, errors, missing baselines or partial output favor fuller results. Original records stay available under DSH’s retention rules.
- **Smart Compaction.** [Enable per preset](INSTALL.md#smart-compaction). DSH 0.4 controls scheduling, input fitting and recovery. Enhanced supplies message counts when they fit and requests a shorter handoff once after truncation. On DSH 0.3 the Enhanced scheduler estimates reply space from recent outputs and decaying peaks. With enough observations it can delay pressure compaction while keeping a reserve. Sparse observations, capacity incidents and cooldowns favor the stock reservation. Small spans can be pruned or deferred. Summary sizing accounts for framing, targets a reduction and can retry a truncated or empty checkpoint with a smaller target. Native DSH owns the checkpoint transaction and overflow handling.
- **Manual compaction.** With the Enhanced engine active, `/compact` starts a job that survives a browser disconnect. Use Jobs, `/compact status` or `/compact cancel`. Repeating the command joins an active operation. An interrupted host does not automatically resume it. Activity counters cover evaluations, delays, pruning, completed compactions, retries and capacity recovery.

## Tools available to the agent

| Tool | Inputs and behavior |
| --- | --- |
| `read_pdf` | `file_path` and optional one-based `first_page`, `last_page`. Read a text layer, follow `next_page` and review warnings. Up to 15 MiB input, about 60,000 characters per call and a 524,288-character extraction cap. A single long page can truncate. Layout is approximate. Encrypted documents are rejected and scans need separate OCR |
| `restart_dsh` | Requires a short `reason`. Places an offer in the conversation for the user to restart or dismiss. Calling the tool only creates the offer |

## Images and media

- **Diagrams in replies.** An agent can place small drawings in its answer: steps whose paths split, meet again or go back, who sends what to whom, bars that compare amounts, graphs of formulas and measured values, a sketched screen, or a sketch to scale. Sliders, options and a **Play** button let you try values. Ask for a drawing, or let the agent use one where it helps. The drawing appears as soon as its code is complete, follows light and dark mode and always fits the width of the chat. The model decides which parts get a name, and DSH Enhanced finds a place for it. A drawing with several views gets buttons to switch between them, and its sliders move all of them. Your slider values stay until you reload the page. Select a drawing without motion to open it as a PNG with the values you chose, laid out wider and sharp enough to zoom into, and save it like any other image. A drawing that fails shows the reason and its code. Flowcharts and message sequences that a model writes as Mermaid are drawn the same way; other Mermaid kinds stay code. Each conversation carries only a short instruction; the agent loads the full drawing guide (the `reply-diagrams` skill) when it needs more than arrows, bars and graphs. No tool is involved, so this works in Chat and under every permission preset, and it depends on the model how good a drawing is. See [what a drawing can reach](PRIVACY.md#boundaries-worth-knowing). DSH shows the plain code in places that do not support drawings, such as the terminal.
- **Visual context.** Reuse identical visible reads and optionally identical single-image tool results within one step. Older captures can retire in batches according to the recent-image count and context share. Separate recovery handles recognized provider image limits or invalid media. Adjustments affect model context while preserving original files and user uploads.
- **Prompt reuse.** Optional indicators display reported cache reads on large requests. Notifications compare similarly sized inputs of at least 32,768 tokens. A drop of at least 50 percentage points from 70% or higher can trigger a notice. No estimate is possible without suitable provider counters.
- **Preview cards.** Requested image replies receive guidance to place the preview on its own line with blank lines around it. A presented image can acquire a preview if the reply omits it. Older `show_image` calls remain viewable through the gallery. That historical tool is unavailable for new calls.
- **Download.** Every presented file, preview card and the file view in the side panel has a **Download** button. It saves the file to the device you are using, at any size, and an interrupted download can resume. The host’s open menu beside it starts apps on the computer that runs DSH, and lists each installed app once.
- **Playback.** Authenticated owners can play presented MP4/WebM video and browser-supported MP3, M4A, AAC, WAV, Ogg, Opus and FLAC. The player supports seeking, saved presentations, filenames, descriptions, file actions, retry and fallback. Dimension hints reserve layout space. Optional FFmpeg creates first-frame previews when available.

## Host operations

**Settings → DSH controls** provides confirmed restart and shutdown. Restart cards work for direct and nested offers. Duplicate or outdated offers cannot authorize a second replacement. The activity guard checks agents, queued input, jobs, streams, tools and compaction. Work outside DSH can be invisible. Shutdown affects all connected users and requires starting DSH on the host again.

Restart waits for a replacement launch and a new process identity before reloading. It retains launch arguments, working directory and environment. The launcher can use the Linux user service manager where available or direct spawning on ordinary hosts. A supervisor may have its own restart policy. See [host controls and storage](PRIVACY.md).

**Optional model residency** coordinates idle unloading for explicitly owned local llama-swap models. It monitors DSH activity and avoids preloading, inference keepalives or GPU polling. See [configuration and limitations](SETTINGS.md#optional-model-residency).
