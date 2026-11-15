// Anti-raid: detecta oleadas de entradas y activa el "modo raid" automáticamente.
const { GuildVerificationLevel, PermissionFlagsBits } = require('discord.js');
const db = require('../lib/db');
const { sendLog, dmUser } = require('../lib/modlog');
const { embed, Colors } = require('../lib/utils');

const joins = new Map();

function isActive(guildId) {
	return db.guild(guildId).antiraid.activeUntil > Date.now();
}

async function activate(guild, reason) {
	const config = db.guild(guild.id).antiraid;
	const wasActive = isActive(guild.id);
	config.activeUntil = Date.now() + config.durationMinutes * 60_000;

	if (!wasActive && guild.members.me.permissions.has(PermissionFlagsBits.ManageGuild)) {
		config.previousVerificationLevel = guild.verificationLevel;
		if (guild.verificationLevel < GuildVerificationLevel.VeryHigh) {
			await guild.setVerificationLevel(GuildVerificationLevel.VeryHigh, 'Anti-raid activado').catch(() => null);
		}
	}
	db.save();

	if (!wasActive) {
		await sendLog(guild, embed(Colors.danger)
			.setTitle('🚨 Modo anti-raid ACTIVADO')
			.setDescription(`${reason}\n\nDurante **${config.durationMinutes} minutos** los nuevos miembros serán **${config.action === 'kick' ? 'expulsados' : 'aislados'}** automáticamente y el nivel de verificación del servidor se ha subido al máximo.\n\nUsa \`/antiraid desactivar\` para terminarlo antes.`), 'mod');
	}
}

async function deactivate(guild, manual = false) {
	const config = db.guild(guild.id).antiraid;
	config.activeUntil = 0;
	if (config.previousVerificationLevel !== null && guild.members.me.permissions.has(PermissionFlagsBits.ManageGuild)) {
		await guild.setVerificationLevel(config.previousVerificationLevel, 'Anti-raid finalizado').catch(() => null);
	}
	config.previousVerificationLevel = null;
	db.save();
	await sendLog(guild, embed(Colors.success)
		.setTitle('✅ Modo anti-raid desactivado')
		.setDescription(manual ? 'Desactivado manualmente.' : 'Ha terminado el tiempo del modo anti-raid.'), 'mod');
}

/** Se llama en cada guildMemberAdd. Devuelve true si el miembro ha sido sancionado. */
async function onJoin(member) {
	const { guild } = member;
	const config = db.guild(guild.id).antiraid;
	if (!config.enabled || member.user.bot) return false;

	const now = Date.now();
	const list = (joins.get(guild.id) ?? []).filter((t) => t > now - config.intervalSec * 1000);
	list.push(now);
	joins.set(guild.id, list);

	if (!isActive(guild.id) && list.length >= config.joinThreshold) {
		await activate(guild, `Se han detectado **${list.length} entradas** en ${config.intervalSec} segundos.`);
	}

	if (!isActive(guild.id)) return false;

	const reason = 'Anti-raid: el servidor está en modo protección, inténtalo de nuevo más tarde';
	try {
		if (config.action === 'kick' && member.kickable) {
			await dmUser(member.user, guild, '🚨 El servidor está en **modo anti-raid** y no admite nuevos miembros temporalmente. Vuelve a intentarlo en unos minutos.');
			await member.kick(reason);
			return true;
		}
		if (config.action === 'timeout' && member.moderatable) {
			await member.timeout(config.durationMinutes * 60_000, reason);
			return false;
		}
	}
	catch (err) {
		console.warn('[antiraid]', err.message);
	}
	return false;
}

/** Comprobación periódica para desactivar el modo raid cuando expira. */
async function tick(client) {
	for (const guild of client.guilds.cache.values()) {
		const config = db.guild(guild.id).antiraid;
		if (config.activeUntil && config.activeUntil <= Date.now()) await deactivate(guild);
	}
}

module.exports = { onJoin, activate, deactivate, isActive, tick };
