# Settings and defaults

[Features](FEATURES.md) · [Installation](INSTALL.md) · [Data and permissions](PRIVACY.md)

## Settings → General

These preferences use DSH storage and apply to the host profile. Chat list filters, collapsed sections and the last Work workspace are browser preferences. Per-session commands are documented in the [feature guide](FEATURES.md). The keys below identify saved settings for troubleshooting. Use the interface to change them.

| Preference | Default | What it does |
| --- | --- | --- |
| Hide DeepSeek login (`hideDeepseekLogin`) | Off | Hide the sidebar entry only |
| Continue after output limit (`autoContinue`) | Off | Let an eligible reply start another turn after reaching the output cap |
| Continuation limit (`maxContinuations`) | 2 | Allow 1–5 automatic continuations |
| Continuation notices (`showNotices`) | Off | Keep continuation messages visible in the interface |
| Smart compaction (`enabled`) | On for configured engines | On DSH 0.3, use adaptive scheduling in [participating presets](INSTALL.md#smart-compaction). Turning it off restores stock scheduling |
| Compaction ceiling (`ceilingPercent`) | Profile value | On DSH 0.3, set a whole percent up to 95. The lower bound starts at 50 and reflects loaded profile thresholds. Each policy keeps its own minimum. Reset to follow profile values |

### Enhanced features

Open **Settings → General → Enhanced features**. These switches start on to preserve existing behavior. **Reminders for messages already answered** follows your profile, which defaults to off. Other settings, such as automatic continuation and result recall consent, keep their own defaults.

Changes apply to the current Web profile. Other open tabs refresh their preferences when they become visible. A change affects future requests and leaves work already in progress, stored conversations and prior tool results intact.

| Chat and navigation | What changes when you turn it off |
| --- | --- |
| Offer Chat on new Work conversations (`chatSwitcher`) | Hide the shortcut into Chat. A Chat draft can still switch back to Work. Existing Chat permissions and the mode badge remain active |
| Separate Chats and Workspaces (`chatSidebar`) | Use DSH’s workspace list. The Chat folder and its conversations stay on disk |
| Workspace sorting (`workspaceRecency`) | Leave workspace ordering to DSH. This option applies to the enhanced sidebar |
| Show Continue (`manualContinue`) | Keep the standard composer button. Automatic continuation has a separate setting |
| Narrow question cards (`questionLayout`) | Use the standard question layout |
| Phone session count (`phonePanel`) | Use the standard session panel animation |
| Touch Stop (`touchStop`) | Use DSH’s normal focus behavior when tapping Stop |

| Files, media and context | What changes when you turn it off |
| --- | --- |
| Presented images (`inlineImages`) | Skip extra previews for presented files. Images embedded in Markdown still render |
| Audio and video (`inlineAudio`, `inlineVideo`) | Use the original file cards for each disabled format |
| Side panel (`mediaPanel`) | Stop offering the Enhanced player when opening media |
| Image reply guidance (`imageGuidance`) | Omit the instruction to embed requested images in the final reply |
| Earlier messages (`restoreMessages`) | Skip the extra copy of user messages after compaction. Task notes have separate controls |
| Image retries (`imageRecovery`) | Skip recovery for rejected images in model requests and compaction. Routine image budgeting is independent |
| Syntax checks (`editChecks`) | Skip automatic parsing after edits. A profile that disables checks takes precedence |
| Answered messages (`answeredNote`) | Choose **Use profile**, **Off**, **Facts only** or **Full reminder**. Facts identifies a reply already given. Full also advises against repeating it |

| Agent tools | What the switch controls |
| --- | --- |
| Read text from PDFs (`read_pdf`) | Page-based extraction of existing text |
| Compare images (`inspect_images`) | Image comparisons and crops |
| Check ZIP contents (`verify_package`) | Explicit ZIP tests. Delivery checks and archive review must also be enabled. The separate archive guard keeps its own setting |
| Recall tool results (`recall_result`) | Availability of result recall. Each session still requires `/recall on`. Turning the tool off pauses recall while preserving existing grants. Use `/recall off` to revoke a grant even while the tool is off |
| Offer a DSH restart (`restart_dsh`) | New restart offers from the agent. Existing cards and manual controls still require confirmation |

These preferences do not override host permissions. Feature overrides use a separate storage domain so earlier versions can still read their original preferences.

### Agent limits

Open **Settings → Models → Agent limits**. Every model has a switch and, while it is on, a maximum. A model you never change keeps DSH’s behavior.

| Setting | Default | What it does |
| --- | --- | --- |
| Switch (`enabled`) | On | Turn off to let this model work alone. The tools that start subagents are hidden from it and any start is refused |
| Maximum (`max`) | DSH limit | Agents that can run at once in one chat. The main agent counts as one, so a maximum of 3 leaves room for 2 subagents. A maximum of 1 leaves only the main agent, the same as turning the model off |

DSH’s own limit under **Plugins → Subagent** always applies as well. That page counts subagents only, so its 8 appears here as 9.

The setting of the model that starts a subagent counts, whichever model the subagent uses. At the maximum, a further start is refused with the numbers. On hosts with the legacy workflow tool, workflow agents wait for a free place. Lowering a maximum lets running subagents finish. `/review` and other actions you start yourself are not limited by it.

DSH’s delegation instructions already state a limit. Once any model has a setting, a new or compacted chat states the maximum of its own model there instead, with nothing added. After a model switch or a changed setting, the agent gets one line with the new number. Neither gives advice on whether to use subagents. DSH’s own instructions do encourage independent work in parallel.

Turning a model off or setting its maximum to 1 removes the tools that start subagents, so a local model may read that chat again once. The same goes for giving them back, which also makes DSH repeat its delegation instructions.

### Agent work

Open **Settings → General → Agent work**. Every feature has its own switch, and its options appear while it is on. **Reset to Defaults** covers this card only. Changes apply from the next turn, edit or review.

| When an agent finishes | Default | What it does |
| --- | --- | --- |
| Play a sound (`completionSound`) | On | Turn off to stay silent |
| Sound (`completionTone`) | Chime | **Chime**, **Bell** or **Soft**. **Play** tries out the choice |
| Volume (`completionVolume`) | Normal | **Quiet**, **Normal** or **Loud** |
| When to play (`completionWhen`) | Always | Or only while no DSH window of this browser is in front |
| Only after work that took (`completionAfter`) | Any time | Skip work shorter than 10 or 30 seconds, or 1 or 5 minutes |
| Also after an error (`completionErrors`) | On | Play the falling version when an agent stops with an error |

| Undo | Default | What it does |
| --- | --- | --- |
| Undo the file changes of a turn (`turnUndo`) | On | Turn off to stop saving earlier versions and hide **Undo changes** |
| Keep earlier versions for (`undoDays`) | 7 days | 1 to 30 days |
| Storage limit (`undoStorage`) | 2 GB | 1 to 20 GB. The oldest versions go first |
| Largest file to keep (`undoFileSize`) | 32 MB | 8, 32 or 128 MB. Larger files cannot be undone |
| Tell the agent (`undoNotice`) | On | Mention undone files with your next message, so the agent reads them again |

**Delete earlier versions** shows the storage in use and removes all of it after a confirmation.

| After edits | Default | What it does |
| --- | --- | --- |
| Report new type and lint errors (`projectChecks`) | On | Turn off to stop running the project’s own checkers |
| Type checkers and compilers (`checkTypes`) | On | `tsc`, `vue-tsc`, Pyright, mypy, `go vet` and `cargo check` |
| Linters (`checkLint`) | On | ESLint, Biome and Ruff |
| Report errors (`checkWhen`) | Both | After edits, before the agent finishes, or both |
| Time limit per check (`checkSeconds`) | 90 seconds | 30 seconds to 5 minutes. A check that runs out of time reports nothing |
| Errors shown at once (`checkShown`) | 10 | 5 to 50. More use more context |
| Closest text (`editHints`) | On | Show the closest matching text when an edit fails |

| Review | Default | What it does |
| --- | --- | --- |
| Offer `/review` (`reviewCommand`) | On | Turn off to remove the command |
| Review by default (`reviewTarget`) | Choose automatically | What plain `/review` covers. An explicit target takes precedence. An unreadable diff stops the review |
| Findings to report (`reviewSeverity`) | All | Leave out low, or low and medium, findings |
| After the review (`reviewAfter`) | Ask which to fix | Or let the chat’s agent check and fix the findings right away |
| Changes sent with the request (`reviewDiff`) | Normal | How much of the diff the reviewer gets up front. It reads the remaining files itself |
| Allow read-only commands (`reviewShell`) | On | Give the reviewer a shell in the read-only sandbox, where the host has one |
| Instructions for every review (`reviewInstructions`) | Empty | Up to 1,000 characters |

These preferences have their own record, so an earlier version can still read the others.

### Image context

| Preference | Default | What it does |
| --- | --- | --- |
| `deduplicate` | On | Reuse exact image reads while their earlier result remains visible |
| `adaptive` | On | Retire older tool images in batches when the budget is exceeded |
| `keep` | 2 | Protect 1–12 recent captures during routine budgeting |
| `share` | 4% | Allocate 1–25% of the available budget to additional images |
| `tile` | 448 px | Set comparison tile detail from 128 to 768 pixels |
| `batchReuse` | Off | Reuse an identical single image from the same tool and step |
| `cachePreview` | Off | Show the most recently reported cache reuse on eligible large requests |
| `cacheNotice` | Off | Notify on a large drop in reported reuse for comparable requests |

### Tasks and verification

Expand **Advanced settings** for detailed controls. Disabling a parent feature can make dependent settings inactive while preserving their values.

| Key | Default | What it does |
| --- | --- | --- |
| `tasks` | On | Include goals, to-dos and pinned session criteria |
| `evidence` | On | Track observed file edits and check outcomes |
| `restore` | On | Restore task status after compaction |
| `adaptiveRestore` | On | Spend spare context on longer user messages. Short messages stay whole and long ones share the remaining space. Off uses shorter excerpts |
| `integrity` | On | Review pinned requirements and error evidence after compaction |
| `reminders` | On | Review progress at milestones |
| `completionReview` | On | Give one final reminder about unresolved checks |
| `verificationView` | On | Show details in the conversation’s Verification tab |
| `coverage` | On | Display evidence linked to individual criteria |
| `keepLinked` | On | Keep linked checks beyond the recent list |
| `artifacts` | On | Track revisions and explicit check scopes |
| `discovery` | On | Suggest project checks from complete files already read |
| `customChecks` | Empty | Recognize additional trusted verification tool names. Comma-separated, 64 characters per name and 640 total |
| `retryReads` | On | Retry a temporary file metadata failure once |
| `readChanges` | On | Show changes on eligible repeated whole-file reads |
| `differential` | On | Shorten unchanged sections of repeated foreground check output |
| `outputRecovery` | On | Include eligible retained shell, terminal and job output after explicit `/recall on` |
| `adaptiveOutput` | On | Shorten recoverable shell output when context is tight |
| `deliveryChecks` | On | Inspect supported files on presentation |
| `archiveReview` | On | Review ZIP directories as part of delivery inspection |
| `archiveGuard` | On | Withhold presentations with detected sensitive or unsafe entries. Depends on the preceding two checks |
| `recoveryHints` | On | Add recovery suggestions for uncertain results and errors |
| `progressGuard` | On | Detect repeated tool sequences without progress |
| `repeatFailures` | On | Detect the same error across different calls |
| `excludePolling` | On | Exclude recognized waiting, polling and pagination patterns |
| `sensitivity` | Balanced | Wait for 2 (Early), 3 (Balanced) or 4 (Patient) repetitions |
| `protectActivity` | On | Check for active work before restart or shutdown |
| `deferRestart` | On | Wait up to 20 seconds for quiet. Off declines immediately when busy and protection is on |
| `idleSeconds` | 5 | Require 2, 5 or 10 quiet seconds for protected controls |

Separate **Recycle Bin** and **DSH controls** sections contain actions. **Settings → Recycle Bin → Keep deleted chats for** (`retentionDays`) defaults to 14 days and also offers 7, 30 or 90. It applies to chats deleted afterwards. Going back to a version without this setting while a chat has another deadline leaves that version’s Recycle Bin unavailable and the chat preserved. A user can also dismiss an individual restart offer in the conversation.

## Profile configuration

Set the defaults for syntax checks and answered messages here. Engine and residency options stay in the profile. The bundle inserts one plugin row. To change its options, merge an override by ID into the active profile’s `cordis.patch.yml`. Preserve any existing fields. Restart DSH after editing.

```yaml
- id: dsh-enhanced
  config:
    editChecks: true
    answeredNote: "off"
```

- `editChecks` defaults to true. Use `false` or `{ enabled: false }` to skip the parse-only edit checks. Evidence and delivery controls are independent.
- `answeredNote` defaults to `"off"`. Use `"facts"` to identify a mid-turn message already answered, or `"full"` to also advise against repeating the reply. The compatibility values `true` and `false` mean full and off. Enable it only if repeated answers are a problem.

### Optional model residency

This integration is for a local llama-swap service. Enable it only for models whose idle lifecycle this DSH instance owns. Set their backend `ttl` to zero first. Confirm that no other client depends on them remaining loaded. The plugin cannot see work on unrelated clients.

```yaml
- id: dsh-enhanced
  config:
    modelResidency:
      enabled: true
      baseUrl: http://localhost:8080
      provider: llama-swap
      models: [example-model]
      idleSeconds: 300
      backendIdleUnloadingDisabled: true
```

The integration defaults to disabled, no owned models and no acknowledgement. The default URL uses IPv4 loopback on port 8080. Only plain HTTP loopback origins without credentials, paths, queries or fragments are accepted. Use the exact DSH provider name and up to 128 explicit model IDs. The idle interval is 30–86,400 seconds. While enabled, Enhanced queries `/running` and can post an unload request for an owned model after the idle interval. Incoming provider work waits for pending unload operations. Disable this integration and restore backend timeouts if you return control to the service.

### Smart engine options on DSH 0.3

DSH 0.4 manages timing and output space. Enhanced hides the scheduling controls and preserves stored 0.3 preferences for rollback. The native preset’s `maxTokens` here limits the checkpoint summary only.

These fields belong inside the preset’s `compaction-basic` entry after [activation](INSTALL.md#smart-compaction). Omitted values follow the engine defaults. `smart: false` disables the adaptive scheduler in that preset.

| Field inside `smart` | Default | Meaning |
| --- | --- | --- |
| `enabled` | true | Permit adaptive scheduling |
| `margin` | 1.5 | Multiply the recent reply peak by this safety margin, from 1 to 8 |
| `minReserveTokens` | 4096 | Minimum adaptive reply allowance, capped by the configured output allowance |
| `windowSteps` | 8 | Number of recent replies used for the peak |
| `minSamples` | 4 | Replies required before trusting a smaller estimate |
| `spikeDecaySteps` | 16 | Keep an older spike influential for this many further replies |
| `cooldownSteps` | 4 | Wait this many successful replies after a capacity incident |
| `maxScanEvents` | 512 | Bound event scanning per evaluation |

The engine also accepts native DSH options for automatic scheduling (`auto`), thresholds (`thresholdRatio`, `headroomTokens`), retention (`retainRatio`, `retainTokens`), summary routing (`summarizationProvider`, `summarizationModel`), summary size (`maxTokens`), retries (`compactionRetries`, `maxOverflowRetries`) and per-model policies (`modelPolicies`). Preserve host values unless you have a reason to change them. The summary size is separate from the regular reply limit.
