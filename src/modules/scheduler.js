// Tareas periódicas: fin de baneos temporales, fin del modo raid y expulsión de no verificados.
const db = require('../lib/db');
const punish = require('../lib/punish');
const antiraid = require('./antiraid');
const verification = require('./verification');

async function processTempbans(client) {
	for (const tb of db.expiredTempbans()) {
		const guild = client.guilds.cache.get(tb.guildId);
		if (!guild) continue;
		try {
			await punish.unban(guild, tb.userId, { reason: 'Fin del baneo temporal' });
		}
		catch {
			// Puede que ya estuviera desbaneado
			db.removeTempban(tb.guildId, tb.userId);
		}
	}
}

function start(client) {
	const safe = (fn) => () => fn(client).catch((err) => console.error('[scheduler]', err));
	setInterval(safe(processTempbans), 60_000);
	setInterval(safe(antiraid.tick), 30_000);
	setInterval(safe(verification.kickStale), 10 * 60_000);
	safe(processTempbans)();
	safe(antiraid.tick)();
}

module.exports = { start };
