# Data and permissions

DSH Enhanced runs in the DSH host process. Install it only on a trusted host with trusted users. Treat access to a signed-in DSH session as privileged. Protect your profile, backups and logs.

| Location | What can be present | Management |
| --- | --- | --- |
| DSH Chat folder | `$DSH_HOME/chat`, attachments, outputs and an editable `AGENTS.md` explaining how Chat works | The plugin creates missing instructions and never replaces edited ones. Review before sharing this folder |
| DSH session history | User requests, tool results, observed paths, checks and continuation messages | History follows DSH storage rules. Clearing a preference or hiding notices leaves existing records in place |
| Recycle Bin | Recovery records in `dsh-enhanced/recycle-bin` beside the local session root, plus the original session history | Recover in Settings before the deadline: 14 days by default, or 7, 30 or 90. After expiry the plugin permanently removes eligible local history under a write lease, with the folder of a Chat conversation. Project files, independent files and backups can remain |
| DSH storage domains | Shared UI, feature, continuation and compaction preferences, and agent limits with their provider and model names | Change settings in the active profile. Protect the profile when migrating |
| Undo copies | Byte-exact copies of files that turns changed, and of uncommitted files when a turn starts, in `$DSH_HOME/dsh-enhanced/undo`, readable by the DSH user only. They can include secrets from untracked files | Kept for up to 7 days by default and 2 GB. Turn off **Undo the file changes of a turn** to stop. Delete the folder while DSH is stopped to clear it at once. Exclude it from shared backups |
| Browser storage | List preferences, workspace selection, the last played sound, restart status markers and, while a diagram is being drawn, a marker without its content | Clear site data to reset browser preferences. This can sign you out |
| Process memory | Recent check and image observations, restart offers, PDF text and compaction diagnostics | PDF reuse requires a known session, matching permission scope, file identity and version. Up to eight documents are cached per plugin instance. Restart clears transient state |
| Restart logs | Process diagnostics and output in `$DSH_HOME/logs/dsh-restart.log` and rotated logs | Inspect locally and redact before sharing. Launch environment and arguments pass to the replacement process |

## What can reach a model

Normal DSH requests can include file contents, the agent maximum of the current model, screenshots, tool results, preview and diagram guidance, edit diagnostics, reminders and restored messages, the closest text after a failed edit, errors from project checks, the names of undone files and, with `/review`, a diff of your changes. Your configured provider receives the context DSH sends. On continuation, available text from an interrupted reasoning stream can be included in a follow-up notice, bounded to 24,000 characters. Its original record can remain after the projected notice is shortened. Avoid sharing sessions containing sensitive material.

The optional llama-swap integration contacts a configured local service and may unload owned models. The rest of the plugin uses host services and local tools. DSH providers, other plugins, web tools and user-approved commands have their own network behavior.

## Boundaries worth knowing

- Chat pins the host’s workspace-write permission preset for confined tools, using the chat’s own folder as its workspace. Host rules can also allow writes to temporary directories or other configured locations. Keep chat storage and sensitive files outside shared temporary directories such as `/tmp` on Linux. It can read other files your account can read. The folder stays while a deleted chat is in the Recycle Bin and is removed with it after the deadline. Independent tools can write their own results or affect external services. Existing project and browser permissions still matter. Review Chat permissions again after disabling the plugin.
- Diagrams in replies run code that the model wrote, in a sandboxed frame. That code cannot read the DSH page, its storage or your files, and the frame’s policy blocks requests, images, links and navigation to any address. Your browser makes the PNG of a drawing itself and uploads nothing. Turn off **Draw interactive diagrams in replies** to see the code instead.
- Project checks and `/review` run local programs and Git inside DSH’s sandbox where the host provides one. Checkers read their configuration from the project, so open only projects you trust.
- The verification tab and inspection tools provide limited observations. Review files yourself before distribution. Path checks cannot discover arbitrary secrets inside an archive. Direct links and unsupported formats may bypass inspection.
- PDF reading is a text extractor with input and per-inflate limits. Untrusted, unusually complex documents may consume CPU or memory. Use separate isolated inspection for suspicious documents.
- Restart and shutdown use authenticated browser controls. Protection relies on DSH’s visible activity. External work and other clients may be affected. Anyone with administrative host access can stop the process independently.
- Report problems with synthetic examples and exact version information. Keep credentials, login links, real session IDs, private file paths, configuration dumps and user content out of public reports.
