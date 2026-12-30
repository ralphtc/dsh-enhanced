# DSH Enhanced

DSH Enhanced brings everyday improvements to **DeepSeek Harness Web**, including separate folders for chats, interactive diagrams in replies, file previews, conversation recovery and project checks.

**Latest download 3.24.0-rc.8** · [Feature guide](docs/FEATURES.md) · [Settings](docs/SETTINGS.md) · [Installation and upgrades](docs/INSTALL.md) · [Data and permissions](docs/PRIVACY.md)

## Changes since the last download

The source branch can show interactive diagrams, formula plots and multiple views
of a drawing in chat. Each new chat gets a separate folder for its files. The
browser tab counts unread sessions, and the completion sound stays quiet while
DSH is in front by default. File cards support downloads and inline media on DSH 0.4.

**Upgrading from 3.24.0-rc.8** — The Verification tab now lists checks and their
output. Automatic checks and `/review` remain. The tools `inspect_images`,
`verify_package` and `recall_result` and commands `/recall`, `/verify`, `/criteria`,
`/checks` and `/artifacts` have been retired. Remove references to them in saved
instructions. [Review how chat files are stored and deleted](docs/PRIVACY.md).

## What you can do

| Feature | How it works |
| --- | --- |
| **Organize conversations** | Use **Chat** for questions and **Work** for projects. Switch with an unsent draft, search past chats, pin favorites and collapse each sidebar section independently. Hear a short sound when an agent finishes. |
| **Recover work** | Undo the file changes of a single turn, continue an interrupted reply or restore a deleted chat. On hosts with local JSONL storage, the Recycle Bin keeps deleted conversations for 14 days, or 7, 30 or 90 if you prefer. |
| **Manage long sessions** | Restore earlier requests after compaction, limit repeated screenshots and choose when to continue automatically. |
| **Read and preview files** | Ask for specific pages of a text-based PDF, play supported audio and video in the conversation, and download any presented file to the device you are using. |
| **Explain with diagrams** | An agent can draw to scale inside its reply, with sliders, options and a Play button. A drawing opens as a PNG. Drawings run in a sandboxed frame without network access. |
| **Review changes** | Ask a separate read-only agent for a `/review`. Catch syntax errors and the project’s own new type and lint errors after edits, and see when a later edit makes a test result outdated. ZIP files are checked for secrets and stray files before the agent hands them over. |
| **Control delegation** | Set a separate agent limit for each model in **Settings → Models**. The total includes the main agent, so a limit of 1 keeps a model working alone. Leave a model unchanged to keep DSH’s own limit. |
| **Manage the host** | Check compaction activity and restart or shut down DSH with confirmation and an active-work check. |

| [Chat and Work](media/README.md#chat-and-recovery) | [Recover a conversation](media/screens/recycle-bin.png) |
| --- | --- |
| [![Chat mode in DSH Web](media/screens/chat.png)](media/screens/chat.png) | [![Recycle Bin with a recovery deadline](media/screens/recycle-bin.png)](media/screens/recycle-bin.png) |

## Get started

Choose the plugin `.tgz` and its checksum from [GitHub Releases](https://github.com/ralphtc/dsh-enhanced/releases). [Read the RC.8 upgrade notes](docs/INSTALL.md#upgrading-to-rc8) before you start.

1. Back up the Web profile. Keep the installation archive in a stable folder on the DSH host.
2. Select the archive in **Plugins → Add plugin**, or run this command on the host.
   ```sh
   dsh plugin --profile web add "/path/to/dsh-enhanced-3.24.0-rc.8.tgz" --offline --ignore-scripts
   ```
3. When active work finishes, restart DSH Web and refresh the page. Open a new conversation and choose **Chat** or **Work**.

Each chat works in a folder of its own. DSH asks before a command or file edit changes anything outside it. Tools with their own storage or external actions can still make changes. [Review the permission boundaries](docs/PRIVACY.md#boundaries-worth-knowing).

## Make it yours

Open **Settings → General → [Enhanced features](docs/SETTINGS.md#enhanced-features)** to choose Chat shortcuts, sidebar behavior, media players, context helpers and agent tools.

In **Settings → General**, adjust continuation, screenshot history, task reminders and checks. Use **Settings → Recycle Bin** to restore a conversation and **Settings → DSH controls** for server actions.

Fresh installs keep the host’s presets. DSH 0.4 decides when to compact. On DSH 0.3, [Smart Compaction](docs/INSTALL.md#smart-compaction) needs a participating preset. Automatic continuation and optional llama-swap management start off. If an older version supplied custom presets, read the [upgrade guide](docs/INSTALL.md#upgrade-and-remove) first.

[See the interface and media switches](media/screens/features.png) · [See the context and tool controls](media/screens/tools.png)

## See it in action
[Explore the visual guide](media/README.md) for Chat, recovery and settings. For the offline tour, extract the source ZIP and open `media/tour.html`.

[![DSH Web follows a missing CSV header from a failing test to a verified fix](media/verification.gif)](media/README.md#follow-one-requirement-from-failure-to-a-passing-check)

The demo uses scripted replies in DSH Web. The agent runs a real Node test, fixes the CSV export and checks the result. [Follow the steps](media/README.md#follow-one-requirement-from-failure-to-a-passing-check).

## Compatibility

RC.8 supports DSH Web 0.3.0-rc.4 and 0.4.0-rc.1 with Node.js 24.24.0 on Linux x64. No companion plugin, dedicated GPU or specific model is required. Desktop and other platforms remain unverified.

[Build and test from source](docs/INSTALL.md#build-and-test) · [Optional dependencies](docs/INSTALL.md#install-a-bundle) · [MIT license](LICENSE) · [Third-party notices](docs/NOTICES.md)
