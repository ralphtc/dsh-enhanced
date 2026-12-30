# A visual guide to DSH Enhanced

[Project overview](../README.md) · [Commands](../docs/FEATURES.md) · [Settings](../docs/SETTINGS.md)

These light-mode captures come from DSH Web 0.3.0-rc.4 in a disposable profile. A scripted local provider supplied the replies and tool calls. DSH ran the Node test, edited the example file and recorded the results. The animation adds a pointer, zoom and captions. It condenses several steps and does not measure inference speed.

**For an interactive tour**, download the source ZIP, extract it and open [tour.html](tour.html) in your browser. Keep the `media` folder together. Navigate with the chapter buttons or arrow keys, and select a screenshot to examine it at full size. The tour works offline.

## Follow one requirement from failure to a passing check

### 1. Reproduce the problem

The sample project has an export function and a Node test. The input row contains Atlas and 42 hours. The test expects two lines.

```csv
Project,Hours
Atlas,42
```

In **Work**, ask the agent to run `node --test export.test.mjs` and explain the result before editing. The first run returned only the data row.

![The agent identifies the missing Project and Hours header](screens/check.png)

### 2. Look at the check

Open **Verification**. The run is listed as **Failed** with its exit code. Select it to see the output of the command.

### 3. Inspect the change

Ask the agent to add the header. Select the edit card to review the changed line.

![DSH records one added line and one removed line in export.mjs](screens/edit.png)

The earlier run is now marked as **Outdated**, because a file changed after it.

### 4. Confirm the fix

Ask the agent to rerun the test and choose **Refresh** in **Verification**. The new run is listed as **Check passed**. A passing test covers only what it tests, so review everything else yourself.

On a narrow screen the tab can move into the overflow menu beside **Trajectory**.

## Chat and recovery

Choose **Chat** for a general question. The chat can save files in its own folder, and DSH asks before a command changes anything else. Tools with their own storage or external actions still need care. Choose **Work** when you want to edit a project.

![Chat is selected for a question about sharing a CSV](screens/chat.png)

The chat’s **…** menu includes pin, rename, fork, archive, copy session ID and delete. Deleting an active conversation can stop its work.

![Actions next to a chat in the sidebar](screens/chat-actions.png)

**Settings → Recycle Bin** shows how long you have to recover a session. Search for the title and choose **Recover**. The session returns to its previous location. Stopped jobs stay stopped.

![A deleted conversation and its 14-day recovery deadline](screens/recycle-bin.png)

## Settings

Open **Settings → General → Enhanced features** to customize this Web profile. For example, you can use the standard workspace list, keep Continue available for interrupted replies and play audio inline while leaving video as file cards.

![Chat, navigation and media switches in Enhanced features](screens/features.png)

Scroll down to adjust context recovery, reminders and the agent tools. Turning off a tool removes it from future requests. [Review the defaults and dependencies](../docs/SETTINGS.md#enhanced-features).

![Context recovery, answered-message reminders and individual tool switches](screens/tools.png)

Expand **Tasks and verification** in **Settings → General** to choose which evidence to keep and when to review progress.

![Controls for task progress, evidence and repeated actions](screens/verification-settings.png)

<details>
<summary>Image context, Smart Compaction and host controls</summary>

**Image context** controls reuse of identical captures and the visual budget.

![Image reuse and budget settings](screens/image-settings.png)

**Smart Compaction** requires a [participating preset](../docs/INSTALL.md#smart-compaction). A fresh profile can have the preference enabled without an active engine. The empty threshold field here means no profile value has loaded. **Continue after output limit** is a separate setting.

![Settings explain that no Enhanced compaction preset is loaded](screens/compaction.png)

**DSH controls** affects every user connected to this server. Check for work in progress before restarting. After a shutdown you must start the server from the host.

![Restart and shutdown controls on the DSH server settings page](screens/host-controls.png)

</details>
