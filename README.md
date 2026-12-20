# DSH Enhanced

DSH Enhanced brings everyday improvements to **DeepSeek Harness Web**, from organizing chats and project work to reading documents, recovering conversations and managing long sessions.

**Release candidate 3.24.0-rc.5** · [Feature guide](docs/FEATURES.md) · [Settings](docs/SETTINGS.md) · [Installation and upgrades](docs/INSTALL.md) · [Data and permissions](docs/PRIVACY.md)

## What you can do

| Feature | How it works |
| --- | --- |
| **Organize conversations** | Use **Chat** for questions and **Work** for projects. Switch with an unsent draft, search past chats, pin favorites and collapse each sidebar section independently. |
| **Recover work** | Continue an interrupted reply or undo a deletion. On hosts with local JSONL storage, the Recycle Bin keeps deleted conversations for 14 days. |
| **Manage long sessions** | Restore earlier requests after compaction, limit repeated screenshots and choose when to continue automatically. Enable result recall for a session when you need to revisit earlier tool output. |
| **Read and preview files** | Ask for specific pages of a text-based PDF, compare screenshots, or play supported audio and video directly in the conversation. |
| **Review changes** | Catch syntax errors after edits, link requirements to test runs and see when a later edit makes a result stale. Inspect ZIP contents before handing off a project. |
| **Manage the host** | Check compaction activity and restart or shut down DSH with confirmation and an active-work check. |

| [Chat and Work](media/README.md#chat-and-recovery) | [Recover a conversation](media/screens/recycle-bin.png) |
| --- | --- |
| [![Chat mode in DSH Web](media/screens/chat.png)](media/screens/chat.png) | [![Recycle Bin with a recovery deadline](media/screens/recycle-bin.png)](media/screens/recycle-bin.png) |

## Get started

[Download the RC.5 plugin archive](https://github.com/ralphtchua/dsh-enhanced/releases/download/v3.24.0-rc.5/dsh-enhanced-3.24.0-rc.5.tgz) · [Release notes and checksums](https://github.com/ralphtchua/dsh-enhanced/releases/tag/v3.24.0-rc.5)

1. Back up the Web profile. Keep the installation archive in a stable folder on the DSH host.
2. Select the archive in **Plugins → Add plugin**, or run this command on the host.
   ```sh
   dsh plugin --profile web add "/path/to/dsh-enhanced-3.24.0-rc.5.tgz" --offline --ignore-scripts
   ```
3. When active work finishes, restart DSH Web and refresh the page. Open a new conversation and choose **Chat** or **Work**.

Chat applies read-only permissions to commands and file edits. Tools with their own storage or external actions can still make changes. [Review the permission boundaries](docs/PRIVACY.md#boundaries-worth-knowing).

## Make it yours

Open **Settings → General → [Enhanced features](docs/SETTINGS.md#enhanced-features)** to choose Chat shortcuts, sidebar behavior, media players, context helpers and agent tools.

In **Settings → General**, adjust continuation, screenshot history, task reminders and checks. Use **Settings → Recycle Bin** to restore a conversation and **Settings → DSH controls** for server actions.

Fresh installs keep the host’s presets. [Smart Compaction](docs/INSTALL.md#smart-compaction) needs a participating preset. Automatic continuation, result recall and optional llama-swap management start off. If an older version supplied custom presets, read the [upgrade guide](docs/INSTALL.md#upgrade-and-remove) first.

[See the interface and media switches](media/screens/features.png) · [See the context and tool controls](media/screens/tools.png)

## See it in action
[Explore the visual guide](media/README.md) for Chat, recovery and settings. For the offline tour, extract the source ZIP and open `media/tour.html`.

[![DSH Web follows a missing CSV header from a failing test to a verified fix](media/verification.gif)](media/README.md#follow-one-requirement-from-failure-to-a-passing-check)

The demo uses scripted replies in DSH Web. The agent runs a real Node test, fixes the CSV export and checks the result. [Inspect the final check](media/screens/verified.png).

## Compatibility

Tested on DSH Web 0.3.0-rc.2 through 0.3.0-rc.4 with Node.js 24.24.0 on Linux x64. No companion plugin, dedicated GPU or specific model is required. Desktop and other platforms remain unverified.

[Build and test from source](docs/INSTALL.md#build-and-test) · [Optional dependencies](docs/INSTALL.md#install-a-bundle) · [MIT license](LICENSE) · [Third-party notices](docs/NOTICES.md)
