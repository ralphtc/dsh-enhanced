/**
 * An app can be registered twice for one file type (Chrome installs two entries on Linux), and both rows
 * then look the same in DSH's "open with" menus. Keep one row per name and icon, the default one if it is
 * among them. DSH does the same for copies of an app on macOS.
 */
export function distinctApps(apps) {
	if (!Array.isArray(apps)) return apps;
	const rows = new Map();
	for (const app of apps) {
		const key = JSON.stringify([app?.name, app?.icon]);
		if (!rows.has(key) || (app.default && !rows.get(key).default)) rows.set(key, app);
	}
	return rows.size === apps.length ? apps : [...rows.values()];
}

/** One DSH service answers every "open with" menu: file cards, the side panel and right-click menus. */
export function registerFileApps(ctx) {
	ctx.inject?.(["desktopFiles"], scope => scope.effect(() => {
		const service = scope.desktopFiles;
		const list = service.applications;
		if (typeof list !== "function" || Object.hasOwn(service, "applications")) return () => {};
		service.applications = async (...args) => distinctApps(await list.apply(service, args));
		return () => { delete service.applications; };
	}, "dsh-enhanced one row per app"));
}
