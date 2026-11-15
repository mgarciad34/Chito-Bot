// Acciones de moderación centralizadas (las usan los comandos y el AutoMod).
const db = require('./db');
const { logModAction, dmUser } = require('./modlog');
const { formatDuration, Colors } = require('./utils');

const MAX_TIMEOUT = 28 * 24 * 60 * 60 * 1000;

async function timeout(member, durationMs, { reason, moderator } = {}) {
	const ms = Math.min(durationMs, MAX_TIMEOUT);
	await dmUser(member.user, member.guild, `Has sido **aislado** durante **${formatDuration(ms)}**.\n**Motivo:** ${reason || 'Sin especificar'}`);
	await member.timeout(ms, reason);
	await logModAction(member.guild, { action: 'timeout', target: member.user, moderator, reason, durationMs: ms });
}

async function kick(member, { reason, moderator } = {}) {
	await dmUser(member.user, member.guild, `Has sido **expulsado** del servidor.\n**Motivo:** ${reason || 'Sin especificar'}`, Colors.danger);
	await member.kick(reason);
	await logModAction(member.guild, { action: 'kick', target: member.user, moderator, reason });
}

async function ban(guild, user, { reason, moderator, durationMs, deleteSeconds = 0 } = {}) {
	const durationText = durationMs ? ` durante **${formatDuration(durationMs)}**` : ' de forma **permanente**';
	await dmUser(user, guild, `Has sido **baneado**${durationText}.\n**Motivo:** ${reason || 'Sin especificar'}`, Colors.danger);
	await guild.members.ban(user.id, { reason, deleteMessageSeconds: deleteSeconds });
	if (durationMs) db.addTempban(guild.id, user.id, Date.now() + durationMs);
	else db.removeTempban(guild.id, user.id);
	await logModAction(guild, { action: 'ban', target: user, moderator, reason, durationMs });
}

async function unban(guild, userId, { reason, moderator } = {}) {
	const user = await guild.client.users.fetch(userId).catch(() => null);
	await guild.members.unban(userId, reason);
	db.removeTempban(guild.id, userId);
	await logModAction(guild, { action: 'unban', target: user, moderator, reason });
}

/**
 * Añade una advertencia y aplica la sanción automática si se alcanza un umbral.
 * Devuelve { warnId, count, escalation } donde escalation es la acción aplicada (o null).
 */
async function warn(member, { reason, moderator, auto = false }) {
	const { guild } = member;
	const warnId = db.addWarning(guild.id, member.id, { reason, moderatorId: moderator?.id ?? null, auto });
	const count = db.activeWarnings(guild.id, member.id).length;

	await dmUser(member.user, guild, `Has recibido una **advertencia** (${count} activas).\n**Motivo:** ${reason}`);
	await logModAction(guild, { action: auto ? 'automod' : 'warn', target: member.user, moderator, reason, extra: `Advertencias activas: **${count}** · ID: \`${warnId}\`` });

	const escalation = await escalate(member, count);
	return { warnId, count, escalation };
}

async function escalate(member, count) {
	const thresholds = [...db.guild(member.guild.id).warns.thresholds].sort((a, b) => a.count - b.count);
	const rule = thresholds.filter((t) => count >= t.count).pop();
	if (!rule) return null;

	const reason = `Sanción automática: ${count} advertencias activas`;
	const me = member.guild.members.me;
	if (!member.manageable || member.roles.highest.position >= me.roles.highest.position) return null;

	try {
		if (rule.action === 'timeout') await timeout(member, rule.durationMs ?? 3_600_000, { reason });
		else if (rule.action === 'kick') await kick(member, { reason });
		else if (rule.action === 'ban') await ban(member.guild, member.user, { reason, durationMs: rule.durationMs });
		return rule;
	}
	catch (err) {
		console.warn('[sanciones] No se pudo aplicar la sanción automática:', err.message);
		return null;
	}
}

module.exports = { timeout, kick, ban, unban, warn, MAX_TIMEOUT };
