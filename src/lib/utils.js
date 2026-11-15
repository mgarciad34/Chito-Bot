const { EmbedBuilder, MessageFlags, PermissionFlagsBits } = require('discord.js');

const Colors = {
	primary: 0x5865f2,
	success: 0x57f287,
	warning: 0xfee75c,
	danger: 0xed4245,
	info: 0x3498db,
	music: 0x1db954,
};

const UNITS = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };

/** "1h30m" -> 5400000. Devuelve null si el formato no es válido. */
function parseDuration(input) {
	if (!input) return null;
	const text = String(input).toLowerCase().replace(/\s+/g, '');
	const regex = /(\d+)(s|m|h|d|w)/g;
	let total = 0;
	let consumed = 0;
	let match;
	while ((match = regex.exec(text)) !== null) {
		total += Number(match[1]) * UNITS[match[2]];
		consumed += match[0].length;
	}
	if (consumed !== text.length || total <= 0) return null;
	return total;
}

function formatDuration(ms) {
	if (!ms || ms < 1000) return '0s';
	const parts = [];
	const d = Math.floor(ms / UNITS.d);
	const h = Math.floor((ms % UNITS.d) / UNITS.h);
	const m = Math.floor((ms % UNITS.h) / UNITS.m);
	const s = Math.floor((ms % UNITS.m) / 1000);
	if (d) parts.push(`${d}d`);
	if (h) parts.push(`${h}h`);
	if (m) parts.push(`${m}m`);
	if (s && !d) parts.push(`${s}s`);
	return parts.join(' ');
}

function embed(color = Colors.primary) {
	return new EmbedBuilder().setColor(color).setTimestamp();
}

async function reply(interaction, options) {
	const payload = typeof options === 'string' ? { content: options } : options;
	if (interaction.deferred || interaction.replied) return interaction.followUp(payload);
	return interaction.reply(payload);
}

function replyEmbed(interaction, color, description, ephemeral = false) {
	return reply(interaction, {
		embeds: [embed(color).setDescription(description)],
		flags: ephemeral ? MessageFlags.Ephemeral : undefined,
	});
}

const ok = (i, text, ephemeral = false) => replyEmbed(i, Colors.success, `✅ ${text}`, ephemeral);
const fail = (i, text) => replyEmbed(i, Colors.danger, `❌ ${text}`, true);

/** Normaliza texto para detectar palabras prohibidas (tildes, leetspeak...). */
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
function normalize(text) {
	return text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/[013457@$!]/g, (c) => LEET[c] ?? c);
}

const squeeze = (word) => word.replace(/(.)\1+/g, '$1');

/** Comprueba si un mensaje contiene alguna palabra prohibida. Admite comodín final: "palabra*". */
function findBadWord(content, badWords) {
	if (!badWords.length) return null;
	const rawTokens = normalize(content).split(/[^a-zñ]+/).filter(Boolean);
	// Unir letras sueltas ("p u t a" -> "puta")
	const tokens = [...rawTokens];
	let run = '';
	for (const t of rawTokens) {
		if (t.length === 1) {
			run += t;
		}
		else {
			if (run.length > 2) tokens.push(run);
			run = '';
		}
	}
	if (run.length > 2) tokens.push(run);

	const squeezed = tokens.map(squeeze);
	for (const bad of badWords) {
		const prefix = bad.endsWith('*');
		const word = squeeze(normalize(prefix ? bad.slice(0, -1) : bad));
		if (!word) continue;
		const hit = squeezed.some((t) => (prefix ? t.startsWith(word) : t === word));
		if (hit) return bad;
	}
	return null;
}

/**
 * Comprueba si el moderador y el bot pueden actuar sobre el miembro objetivo.
 * Devuelve un mensaje de error o null.
 */
function checkHierarchy(interaction, target) {
	if (!target) return null;
	const { guild, member: mod } = interaction;
	const me = guild.members.me;
	if (target.id === mod.id) return 'No puedes aplicarte esta acción a ti mismo.';
	if (target.id === guild.ownerId) return 'No se puede actuar sobre el propietario del servidor.';
	if (target.id === me.id) return 'No puedo aplicarme esa acción a mí mismo.';
	if (mod.id !== guild.ownerId && target.roles.highest.position >= mod.roles.highest.position) {
		return 'Ese usuario tiene un rol igual o superior al tuyo.';
	}
	if (target.roles.highest.position >= me.roles.highest.position) {
		return 'Ese usuario tiene un rol igual o superior al mío. Sube mi rol en la jerarquía.';
	}
	return null;
}

function isStaff(member) {
	return member.permissions.has(PermissionFlagsBits.ManageMessages)
		|| member.permissions.has(PermissionFlagsBits.Administrator);
}

function fillTemplate(template, member) {
	return template
		.replaceAll('{usuario}', `<@${member.id}>`)
		.replaceAll('{nombre}', member.user.username)
		.replaceAll('{servidor}', member.guild.name)
		.replaceAll('{miembros}', String(member.guild.memberCount));
}

function truncate(text, max = 1024) {
	if (!text) return '';
	return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

module.exports = {
	Colors,
	parseDuration,
	formatDuration,
	embed,
	reply,
	ok,
	fail,
	normalize,
	findBadWord,
	checkHierarchy,
	isStaff,
	fillTemplate,
	truncate,
};
