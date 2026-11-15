const { EmbedBuilder } = require('discord.js');
const db = require('./db');
const { embed, Colors, formatDuration, truncate } = require('./utils');

const ACTION_STYLE = {
	warn: { color: Colors.warning, label: '⚠️ Advertencia' },
	timeout: { color: Colors.warning, label: '🔇 Aislamiento' },
	untimeout: { color: Colors.success, label: '🔊 Fin de aislamiento' },
	kick: { color: Colors.danger, label: '👢 Expulsión' },
	ban: { color: Colors.danger, label: '🔨 Baneo' },
	unban: { color: Colors.success, label: '♻️ Desbaneo' },
	automod: { color: Colors.warning, label: '🤖 AutoMod' },
	raid: { color: Colors.danger, label: '🚨 Anti-raid' },
	info: { color: Colors.info, label: 'ℹ️ Información' },
};

async function getChannel(guild, type) {
	const config = db.guild(guild.id);
	const id = type === 'mod' ? (config.modLogChannelId || config.logChannelId) : config.logChannelId;
	if (!id) return null;
	const channel = guild.channels.cache.get(id) ?? await guild.channels.fetch(id).catch(() => null);
	return channel?.isTextBased() ? channel : null;
}

/** Envía un embed (o payload) al canal de registros general. */
async function sendLog(guild, payload, type = 'general') {
	const channel = await getChannel(guild, type);
	if (!channel) return;
	const data = payload instanceof EmbedBuilder ? { embeds: [payload] } : payload;
	await channel.send(data).catch((err) => console.warn(`[logs] No se pudo enviar al canal de logs (${guild.name}):`, err.message));
}

/** Registra una acción de moderación en el canal de moderación. */
async function logModAction(guild, { action, target, moderator, reason, durationMs, extra }) {
	const style = ACTION_STYLE[action] ?? ACTION_STYLE.info;
	const e = embed(style.color)
		.setTitle(style.label)
		.addFields(
			{ name: 'Usuario', value: target ? `${target} (\`${target.id}\`)` : 'Desconocido', inline: true },
			{ name: 'Moderador', value: moderator ? `${moderator}` : 'Sistema', inline: true },
		);
	if (durationMs) e.addFields({ name: 'Duración', value: formatDuration(durationMs), inline: true });
	e.addFields({ name: 'Motivo', value: truncate(reason || 'Sin especificar') });
	if (extra) e.addFields({ name: 'Detalles', value: truncate(extra) });
	if (target?.displayAvatarURL) e.setThumbnail(target.displayAvatarURL());
	await sendLog(guild, e, 'mod');
}

/** Intenta enviar un MD al usuario; no falla si los tiene cerrados. */
async function dmUser(user, guild, text, color = Colors.warning) {
	try {
		await user.send({ embeds: [embed(color).setAuthor({ name: guild.name, iconURL: guild.iconURL() ?? undefined }).setDescription(text)] });
		return true;
	}
	catch {
		return false;
	}
}

module.exports = { sendLog, logModAction, dmUser };
