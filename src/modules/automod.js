// AutoMod propio: spam, duplicados, invitaciones, enlaces, menciones masivas, mayúsculas y palabras prohibidas.
const { PermissionFlagsBits } = require('discord.js');
const db = require('../lib/db');
const punish = require('../lib/punish');
const { findBadWord, isStaff, embed, Colors } = require('../lib/utils');

const INVITE_REGEX = /(discord\.(gg|io|me|li)|discord(app)?\.com\/invite|dsc\.gg)\/[\w-]+/i;
const LINK_REGEX = /https?:\/\/([^\s/<>]+)/gi;

// Historial reciente por usuario: guildId:userId -> [{ at, content, messageId, channelId }]
const history = new Map();
// Evita sancionar varias veces por la misma ráfaga de spam
const recentlyPunished = new Map();

setInterval(() => {
	const limit = Date.now() - 60_000;
	for (const [key, entries] of history) {
		const filtered = entries.filter((e) => e.at > limit);
		if (filtered.length) history.set(key, filtered);
		else history.delete(key);
	}
	for (const [key, at] of recentlyPunished) if (at < limit) recentlyPunished.delete(key);
}, 60_000).unref();

function isExempt(message, config) {
	const { member, channel } = message;
	if (!member) return true;
	if (isStaff(member)) return true;
	if (config.exemptChannelIds.includes(channel.id) || config.exemptChannelIds.includes(channel.parentId)) return true;
	return member.roles.cache.some((r) => config.exemptRoleIds.includes(r.id));
}

function domainAllowed(host, allowed) {
	const h = host.toLowerCase().replace(/^www\./, '');
	return allowed.some((d) => h === d || h.endsWith(`.${d}`));
}

/** Analiza un mensaje y devuelve la infracción detectada (o null). */
function detect(message, config, isEdit) {
	const content = message.content ?? '';
	const key = `${message.guild.id}:${message.author.id}`;
	const entries = history.get(key) ?? [];
	if (!isEdit) entries.push({ at: Date.now(), content: content.toLowerCase().trim(), messageId: message.id, channelId: message.channel.id });
	history.set(key, entries);

	if (config.antiSpam && !isEdit) {
		const windowStart = Date.now() - config.spamIntervalSec * 1000;
		const recent = entries.filter((e) => e.at >= windowStart);
		if (recent.length >= config.spamMaxMessages) {
			return { type: 'spam', reason: 'Spam (demasiados mensajes seguidos)', related: recent };
		}
	}

	const mentions = message.mentions.users.size + message.mentions.roles.size + (message.mentions.everyone ? 5 : 0);
	if (config.maxMentions > 0 && mentions >= config.maxMentions) {
		return { type: 'mentions', reason: `Menciones masivas (${mentions})` };
	}

	if (config.antiInvites && INVITE_REGEX.test(content)) {
		return { type: 'invite', reason: 'Invitaciones a otros servidores' };
	}

	if (config.antiLinks) {
		for (const match of content.matchAll(LINK_REGEX)) {
			if (!domainAllowed(match[1], config.allowedDomains)) {
				return { type: 'link', reason: `Enlace no permitido (${match[1]})` };
			}
		}
	}

	const badWord = findBadWord(content, config.badWords);
	if (badWord) return { type: 'badword', reason: 'Lenguaje prohibido' };

	if (config.antiDuplicates && !isEdit && content.length >= 5) {
		const windowStart = Date.now() - 30_000;
		const same = entries.filter((e) => e.at >= windowStart && e.content === content.toLowerCase().trim());
		if (same.length >= 3) return { type: 'duplicate', reason: 'Mensajes repetidos', related: same };
	}

	if (config.antiCaps) {
		const letters = content.replace(/[^a-zA-ZÀ-ÿ]/g, '');
		if (letters.length >= 12) {
			const upper = letters.replace(/[^A-ZÀ-Þ]/g, '').length;
			if ((upper / letters.length) * 100 >= config.capsPercent) {
				return { type: 'caps', reason: 'Exceso de mayúsculas', soft: true };
			}
		}
	}

	return null;
}

async function deleteRelated(message, related) {
	const byChannel = new Map();
	for (const e of related) {
		if (!byChannel.has(e.channelId)) byChannel.set(e.channelId, []);
		byChannel.get(e.channelId).push(e.messageId);
	}
	for (const [channelId, ids] of byChannel) {
		const channel = message.guild.channels.cache.get(channelId);
		if (channel?.isTextBased()) await channel.bulkDelete(ids, true).catch(() => null);
	}
}

async function notify(message, text) {
	const notice = await message.channel.send({
		content: `${message.author}`,
		embeds: [embed(Colors.warning).setDescription(`🤖 ${text}`)],
		allowedMentions: { users: [message.author.id] },
	}).catch(() => null);
	if (notice) setTimeout(() => notice.delete().catch(() => null), 6000);
}

/** Punto de entrada: se llama en messageCreate y messageUpdate. */
async function handle(message, { isEdit = false } = {}) {
	if (!message.guild || message.author?.bot || message.webhookId) return false;
	const config = db.guild(message.guild.id).automod;
	if (!config.enabled || isExempt(message, config)) return false;

	const infraction = detect(message, config, isEdit);
	if (!infraction) return false;

	const me = message.guild.members.me;
	if (!message.channel.permissionsFor(me)?.has(PermissionFlagsBits.ManageMessages)) return false;

	const key = `${message.guild.id}:${message.author.id}`;
	if (infraction.related) await deleteRelated(message, infraction.related);
	else await message.delete().catch(() => null);

	// Spam y menciones: aislamiento inmediato (una sola vez por ráfaga)
	if (infraction.type === 'spam' || infraction.type === 'mentions') {
		if (recentlyPunished.has(key)) return true;
		recentlyPunished.set(key, Date.now());
		history.delete(key);
		const minutes = infraction.type === 'mentions' ? 30 : 10;
		if (message.member.moderatable) {
			await punish.timeout(message.member, minutes * 60_000, { reason: `AutoMod: ${infraction.reason}` }).catch(() => null);
		}
		await punish.warn(message.member, { reason: `AutoMod: ${infraction.reason}`, auto: true }).catch(() => null);
		await notify(message, `Has sido aislado ${minutes} minutos: **${infraction.reason}**.`);
		return true;
	}

	if (infraction.soft) {
		await notify(message, `Tu mensaje ha sido eliminado: **${infraction.reason}**.`);
		return true;
	}

	const result = await punish.warn(message.member, { reason: `AutoMod: ${infraction.reason}`, auto: true }).catch(() => null);
	await notify(message, `Tu mensaje ha sido eliminado: **${infraction.reason}**. Advertencias activas: **${result?.count ?? '?'}**.`);
	return true;
}

module.exports = { handle };
