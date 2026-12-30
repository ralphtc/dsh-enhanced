# Installation and upgrades

[Overview](../README.md) · [Settings](SETTINGS.md) · [Feature guide](FEATURES.md)

## Install a bundle

Install on a trusted [DSH Web host](../README.md#compatibility). The plugin uses host services that can vary between prereleases. The archive bundles Zod, the activation patch, the preset helper and these guides.

1. Back up the Web profile and its data. Put the `.tgz` archive in a stable folder on the host. DSH can retain that path in the profile.
2. Use **Plugins → Add plugin** with the host-side archive path, or use the following command. Choose one method.

   ```sh
   dsh plugin --profile web add "/path/to/dsh-enhanced-3.24.0-rc.8.tgz" --offline --ignore-scripts
   ```

3. Run `dsh web --dump-config` locally. Expect a single `id: dsh-enhanced` row. Avoid sharing complete configuration dumps.
4. Wait for running work to finish, restart DSH and refresh the page. Check the Chat and Work selector, the General settings and the Verification tab in a new conversation.

If the host needs a package manager or missing dependencies, prepare them first. Python 3 and Bash support extra parse checks. FFmpeg is optional for media previews. The Recycle Bin requires DSH’s local JSONL session store. Other storage backends and service supervisors should be evaluated in a disposable profile.

## Upgrading from RC.8 to the source build

The Verification tab now lists checks and their
output. Automatic checks and `/review` remain. The tools `inspect_images`,
`verify_package` and `recall_result` and commands `/recall`, `/verify`, `/criteria`,
`/checks` and `/artifacts` have been retired. Remove references to them in saved
instructions. [Review how chat files are stored and deleted](PRIVACY.md).

## Upgrading to RC.8

RC.8 runs on DSH 0.3 and 0.4. RC.7 was made for DSH 0.3. **If you plan to move to DSH 0.4, install RC.8 first, then upgrade DSH.**

On DSH 0.4, DSH itself decides when to compact, so the Smart Compaction switch and ceiling are hidden there. Your saved values stay in place for a rollback.

**Preset overrides made on DSH 0.3 have to be generated again.** Look for rows such as `preset-standard` in your profile’s `cordis.patch.yml`. When DSH 0.4 is installed, run the [preset helper](#smart-compaction) against it, replace those rows and then restart DSH. Old `standard` and `cordis` rows name workflow modules that 0.4 removed, so new conversations in those modes fail with `agent-preset/invalid`. Old rows of other presets still start, but miss what 0.4 changed. Profiles without overrides need no change.

**Settings → Models** now offers a maximum of 1, which keeps a model from starting subagents. Existing limits stay as they are.

### From RC.6 or earlier

**Settings → General → Agent work** controls turn undo, project checks, edit hints and `/review`. The drawings in replies and the finish sound have their own rows above it. These features start enabled. Use a trusted project for the first run. Project checks can run local tools and read project configuration. Undo can keep local copies of uncommitted files, including sensitive material, for up to seven days and 2 GB by default. Review [storage and permissions](PRIVACY.md) before opening a workspace.

**Settings → Models** lets each model work alone or use a chosen number of agents, including the main agent. Existing models keep DSH’s behavior until you change a setting. **Recycle Bin** retention remains 14 days by default. Changing it affects future deletions only.

For an upgrade, retain the previous archive and back up the profile. After restarting, check that your preferences and Chat or Work selection are intact. [Rollback steps](#upgrade-and-remove) apply if you need to restore the previous build.

## Smart Compaction

On DSH 0.4, DSH schedules checkpoints, sizes the summary and handles context pressure. The old Smart Compaction switch and ceiling are hidden. Saved 0.3 settings remain available for rollback. The Enhanced engine tracks manual jobs, supplies message counts and can retry a truncated checkpoint once. Preset overrides made on 0.3 have to be [generated again](#upgrading-to-rc8), because 0.4 removed the workflow modules and changed tool registration. The optional `--legacy` switch preserves timed questions, web fetch limits and a 16,384 token summary cap on this host.

### Native compaction options on DSH 0.4

DSH owns when to compact and how much recent conversation to keep. Set `thresholdRatio`, `retainTail` and the other native options in the preset’s `compaction-basic` entry. Enhanced passes them through unchanged. The preset helper copies the stock values from your installation and never changes timing or retention on this host.

### DSH 0.3 scheduling

Fresh installs leave the host’s agent presets intact. **The General settings switch only controls presets already using the Enhanced engine.** Without such a preset, DSH keeps its existing engine.

**Custom presets.** In the relevant preset’s plugin list, locate the `compaction` group and its existing `compaction-basic` row. Change that row’s `name` from `@deepseek-ai/dsh-compaction-basic` to `dsh-enhanced/compaction`. Keep its ID, options and sibling plugins. Never register two compaction engines for one group.

**Stock presets.** The optional helper reads stock definitions from a trusted DSH installation. Run it from the source tree or extracted archive. Select only the desired presets from `standard`, `chat`, `ptc`, `minimal` and `cordis`.

```sh
export DSH_INSTALL_DIR="/path/to/dsh-installation"
node tools/presets.mjs standard ptc > enhanced-presets.local.yml
```

The helper prints reviewable YAML. It does not read or write your profile. Compare the output with your current settings, then merge the selected rows into the profile’s top-level patch list. Replace a bare `[]` only on an empty profile. DSH replaces the preset’s entire configuration when applying these rows. Keep local edits and avoid duplicate IDs. Check the composed configuration, restart and use `/compact status` in a participating session. Regenerate stock overrides after upgrading DSH.

**Migrating older Enhanced presets.** To reproduce the older four-preset tuning, run `node tools/presets.mjs --legacy standard ptc minimal cordis`. On both hosts this sets a 16,384-token summary cap. On DSH 0.3 it also sets a 90% threshold, 4,096 headroom tokens and Smart Compaction. DSH 0.4 keeps native scheduling. Where supported it also requests timed questions, a 90-second fetch timeout and a 40,000-character fetch limit. The host retains its own preset ordering. Omit `--legacy` to leave those unrelated options alone.

To revert, remove only generated overrides or restore the original engine name in custom presets. On DSH 0.3, disabling adaptive scheduling in Settings leaves the Enhanced engine and its manual command installed.

## Upgrade and remove

- Keep a backup of the previous archive and profile. Review existing overrides before upgrading. A profile-level engine reference can outlive a package change. A setting saved by the previous version continues to use the same DSH storage domain.
- When migrating an installation using a manual insertion, remove the duplicate insertion before enabling the bundle. Preserve sibling rows and any custom configuration. The legacy `install.sh` route is for npm-managed DSH roots and modifies their dependencies. Review `./install.sh --help` before using it. It does not perform a DSH profile bundle install.
- An optional [file protection example](../examples/file-protection.patch.yml) enables DSH’s native read-before-edit policy where that host row exists. It is independent of Enhanced and does not cover shell commands.
- Before uninstalling, recover any deleted sessions you want to keep. Remove Enhanced engine references and plugin overrides from your profile. Run `dsh plugin --profile web remove dsh-enhanced`, restart when idle, then refresh. Confirm the host starts and the stock presets work. A manual root installation must be removed through its original package manager.
- To roll back, restore the prior profile and archive together. Preserve session data. Stopping or removing Enhanced also stops its Recycle Bin cleanup and its enforcement of Chat permissions.

## Build and test

Use a dedicated DSH installation containing `node_modules/@deepseek-ai` and the host’s Pi libraries. In the source checkout, use a clean dependency install and run the suite before packing.

```sh
export DSH_INSTALL_DIR="/path/to/test-dsh"
npm ci --ignore-scripts
npm test
npm run test:guarded
npm run pack:release
```

The release command writes a runtime archive to `dist` without development scripts or dependency test suites. The test runner creates a temporary DSH home and temporarily links host packages into the checkout. It refuses mismatched existing links and removes the links it created. Run the two test commands sequentially. Native tests use temporary files, a loopback server, permission checks, child processes and synthetic inference responses. Run them on Linux with DSH’s local isolation support. Set `DSH_ENHANCED_TEST_SYSTEMD=1` only when testing temporary replacement processes with an available Linux user service manager.

Before distribution, install the packed archive in a fresh profile, inspect preset changes, test sign-in, start a conversation, then remove the plugin and compare the restored configuration. Keep test profiles, dependency directories and generated archives outside version control.
