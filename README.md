# DSH Enhanced

Keep everyday chats separate from project work in **DeepSeek Harness Web**. Pin requirements, inspect failed checks and see when a file change makes an earlier result outdated.

**Release candidate 3.24.0-rc.4** · [Features and commands](docs/FEATURES.md) · [Settings](docs/SETTINGS.md) · [Installation and upgrades](docs/INSTALL.md) · [Data and permissions](docs/PRIVACY.md)

[![DSH Enhanced follows a CSV header requirement from a failing test to a verified fix](media/verification.gif)](media/README.md)

**[See the walkthrough](media/README.md)** · [Open the full-size result](media/screens/verified.png)

The demo uses scripted replies in DSH Web to edit a sample project and run its tests. For the offline tour, open `media/tour.html` in the extracted source ZIP.

[Build the plugin archive from source](docs/INSTALL.md#build-and-test) with `npm ci --ignore-scripts` and `npm run pack:release`. The archive appears in `dist/`.

## Try it

1. Install the plugin archive on the DSH host. Keep the archive at a stable location.
   ```sh
   dsh plugin --profile web add "/path/to/dsh-enhanced-3.24.0-rc.4.tgz" --offline --ignore-scripts
   ```
2. Once work is idle, restart DSH Web and refresh the page.
3. Choose **Chat** for questions or **Work** to open a project. In Work, try the commands below, one message at a time.

```text
/criteria set The export includes a CSV with a header row.
/criteria add The export opens correctly in a spreadsheet.
/verify deliverables
/verify status
```

The first two commands pin requirements. The third asks the agent to examine the output. The last displays recorded evidence. Open **Verification** and check what each result covers before accepting the file.

## What you get

| Area | What changes |
| --- | --- |
| Conversations | Separate Chats and Workspaces, draft handoff, search, pins, archive filters, undo and a 14-day Recycle Bin |
| Long tasks | Restore user messages after compaction, continue interrupted replies, detect repeated work and recover selected tool output |
| Verification | Track edits, link checks to individual criteria, identify stale evidence and inspect ZIP contents without extracting files |
| Documents and media | Read PDFs by page, compare screenshots, limit repeated images and play presented audio and video inline |
| Host controls | Confirm restarts and shutdowns, protect active work and inspect compaction activity |

**Before upgrading** · Earlier builds could override four complete presets. A new installation leaves stock presets alone. Smart Compaction now needs [explicit activation](docs/INSTALL.md#smart-compaction). Automatic continuation, result recall and llama-swap management also start off. Review [what the plugin records](docs/PRIVACY.md) before sharing a host.

## Compatibility

Tested on DSH Web 0.3.0-rc.4 with Node.js 24.24.0 on Linux x64. No companion plugin, dedicated GPU or specific model is required. See [installation requirements](docs/INSTALL.md#install-a-bundle) for optional features. Desktop and other platforms remain unverified.

[MIT license](LICENSE) · [Third-party notices](docs/NOTICES.md)
