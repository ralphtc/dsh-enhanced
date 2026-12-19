// Seed a native session and register it with the store.
import { buildSessionHeader } from "@deepseek-ai/dsh-session";

export async function createSession(ctx, id, { seed, meta } = {}) {
	const data = await ctx.sessionData.create(buildSessionHeader(id, meta), seed === undefined ? {} : { seed });
	const session = ctx.sessions.prepare(data, { mode: "create" });
	await data.flush();
	ctx.sessions.enter(session);
	ctx.sessions.announce(session);
	return session;
}
