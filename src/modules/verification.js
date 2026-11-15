// Verificación automática con captcha (botón + formulario) para nuevos miembros.
const {
	ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle,
	MessageFlags, PermissionFlagsBits, ChannelType,
} = require('discord.js');
const db = require('../lib/db');
const { sendLog, dmUser } = require('../lib/modlog');
const { embed, Colors, fail } = require('../lib/utils');

const challenges = new Map();
const cooldowns = new Map();
const MAX_ATTEMPTS = 3;

function panelPayload(guild) {
	return {
		embeds: [embed(Colors.primary)
			.setTitle('🔐 Verificación')
			.setDescription(`¡Bienvenido/a a **${guild.name}**!\n\nPara acceder al resto del servidor pulsa el botón **Verificarme** y resuelve la pequeña prueba. Así evitamos bots y cuentas de spam.`)
			.setFooter({ text: 'Si tienes problemas, contacta con el staff.' })],
		components: [new ActionRowBuilder().addComponents(
			new ButtonBuilder().setCustomId('verify:start').setLabel('Verificarme').setEmoji('✅').setStyle(ButtonStyle.Success),
		)],
	};
}

function isVerified(member, config) {
	if (config.unverifiedRoleId && member.roles.cache.has(config.unverifiedRoleId)) return false;
	if (config.verifiedRoleId && !member.roles.cache.has(config.verifiedRoleId)) return false;
	return true;
}

function newChallenge() {
	const a = Math.floor(Math.random() * 10) + 2;
	const b = Math.floor(Math.random() * 10) + 1;
	const ops = [
		{ text: `${a} + ${b}`, answer: a + b },
		{ text: `${a} × ${b}`, answer: a * b },
		{ text: `${a + b} - ${b}`, answer: a },
	];
	return ops[Math.floor(Math.random() * ops.length)];
}

async function completeVerification(member) {
	const config = db.guild(member.guild.id);
	const v = config.verification;
	const roles = member.roles;
	if (v.unverifiedRoleId) await roles.remove(v.unverifiedRoleId, 'Verificación completada').catch(() => null);
	if (v.verifiedRoleId) await roles.add(v.verifiedRoleId, 'Verificación completada').catch(() => null);
	const autoRoles = config.welcome.autoRoleIds.filter((id) => member.guild.roles.cache.has(id));
	if (autoRoles.length) await roles.add(autoRoles, 'Roles automáticos').catch(() => null);
	await sendLog(member.guild, embed(Colors.success).setDescription(`✅ ${member} (\`${member.id}\`) ha completado la verificación.`));
}

async function handleButton(interaction) {
	const config = db.guild(interaction.guild.id).verification;
	if (!config.enabled) return fail(interaction, 'La verificación no está activada en este servidor.');
	if (isVerified(interaction.member, config)) {
		return interaction.reply({ content: '✅ Ya estás verificado/a.', flags: MessageFlags.Ephemeral });
	}

	const key = `${interaction.guild.id}:${interaction.user.id}`;
	const blockedUntil = cooldowns.get(key) ?? 0;
	if (blockedUntil > Date.now()) {
		return fail(interaction, `Has fallado demasiadas veces. Inténtalo de nuevo <t:${Math.floor(blockedUntil / 1000)}:R>.`);
	}

	const challenge = newChallenge();
	const previous = challenges.get(key);
	challenges.set(key, { answer: challenge.answer, attempts: previous?.attempts ?? 0, expires: Date.now() + 5 * 60_000 });

	const modal = new ModalBuilder()
		.setCustomId('verify:modal')
		.setTitle('Verificación')
		.addComponents(new ActionRowBuilder().addComponents(
			new TextInputBuilder()
				.setCustomId('answer')
				.setLabel(`¿Cuánto es ${challenge.text}?`)
				.setStyle(TextInputStyle.Short)
				.setRequired(true)
				.setMaxLength(4),
		));
	return interaction.showModal(modal);
}

async function handleModal(interaction) {
	const key = `${interaction.guild.id}:${interaction.user.id}`;
	const challenge = challenges.get(key);
	if (!challenge || challenge.expires < Date.now()) {
		challenges.delete(key);
		return fail(interaction, 'La prueba ha caducado. Pulsa de nuevo el botón de verificación.');
	}

	const answer = Number(interaction.fields.getTextInputValue('answer').trim());
	if (answer === challenge.answer) {
		challenges.delete(key);
		await completeVerification(interaction.member);
		return interaction.reply({ content: '🎉 ¡Verificación completada! Ya tienes acceso al servidor.', flags: MessageFlags.Ephemeral });
	}

	challenge.attempts += 1;
	if (challenge.attempts >= MAX_ATTEMPTS) {
		challenges.delete(key);
		cooldowns.set(key, Date.now() + 10 * 60_000);
		await sendLog(interaction.guild, embed(Colors.warning).setDescription(`⚠️ ${interaction.user} ha fallado la verificación ${MAX_ATTEMPTS} veces.`));
		return fail(interaction, 'Respuesta incorrecta. Has agotado los intentos; espera 10 minutos.');
	}
	return fail(interaction, `Respuesta incorrecta. Te quedan **${MAX_ATTEMPTS - challenge.attempts}** intentos. Pulsa el botón de nuevo.`);
}

/** Se llama al entrar un miembro (si no ha sido expulsado por el anti-raid). */
async function onJoin(member) {
	const config = db.guild(member.guild.id).verification;
	if (!config.enabled || member.user.bot) return false;

	const ageDays = (Date.now() - member.user.createdTimestamp) / 86_400_000;
	if (config.minAccountAgeDays > 0 && ageDays < config.minAccountAgeDays) {
		await dmUser(member.user, member.guild, `Tu cuenta es demasiado nueva para entrar en **${member.guild.name}** (mínimo ${config.minAccountAgeDays} días). Vuelve a intentarlo más adelante.`);
		await member.kick(`Cuenta demasiado nueva (${ageDays.toFixed(1)} días)`).catch(() => null);
		await sendLog(member.guild, embed(Colors.warning).setDescription(`👶 ${member.user.tag} (\`${member.id}\`) expulsado: cuenta con ${ageDays.toFixed(1)} días (mínimo ${config.minAccountAgeDays}).`), 'mod');
		return true;
	}

	if (config.unverifiedRoleId) await member.roles.add(config.unverifiedRoleId, 'Pendiente de verificación').catch(() => null);
	return false;
}

/** Aplica el permiso "no ver canal" del rol sin verificar a un canal nuevo. */
async function onChannelCreate(channel) {
	if (!channel.guild) return;
	const config = db.guild(channel.guild.id).verification;
	if (!config.enabled || !config.unverifiedRoleId || channel.id === config.channelId) return;
	await channel.permissionOverwrites.edit(config.unverifiedRoleId, { ViewChannel: false }, { reason: 'Verificación: ocultar a no verificados' }).catch(() => null);
}

/**
 * Configuración automática: crea el rol "Sin verificar" y el canal #verificación,
 * oculta todo el servidor a los no verificados y publica el panel.
 */
async function setup(guild, { channel, verifiedRole, minAccountAgeDays, kickUnverifiedHours }) {
	const config = db.guild(guild.id).verification;
	const reason = 'Configuración de la verificación';

	let unverified = config.unverifiedRoleId ? guild.roles.cache.get(config.unverifiedRoleId) : null;
	if (!unverified) {
		unverified = await guild.roles.create({ name: 'Sin verificar', color: 0x808080, permissions: [], reason });
	}

	let verifyChannel = channel;
	if (!verifyChannel) {
		verifyChannel = await guild.channels.create({
			name: 'verificación',
			type: ChannelType.GuildText,
			reason,
			position: 0,
		});
	}

	await verifyChannel.permissionOverwrites.edit(unverified.id, { ViewChannel: true, SendMessages: false, ReadMessageHistory: true }, { reason });
	await verifyChannel.permissionOverwrites.edit(guild.roles.everyone.id, { SendMessages: false }, { reason });

	let hidden = 0;
	for (const ch of guild.channels.cache.values()) {
		if (ch.id === verifyChannel.id || ch.isThread()) continue;
		const ok = await ch.permissionOverwrites.edit(unverified.id, { ViewChannel: false }, { reason }).then(() => true).catch(() => false);
		if (ok) hidden++;
	}
	// Si el canal de verificación está dentro de una categoría oculta, se asegura su visibilidad
	if (verifyChannel.parentId) {
		await verifyChannel.permissionOverwrites.edit(unverified.id, { ViewChannel: true, SendMessages: false, ReadMessageHistory: true }, { reason });
	}

	Object.assign(config, {
		enabled: true,
		channelId: verifyChannel.id,
		unverifiedRoleId: unverified.id,
		verifiedRoleId: verifiedRole?.id ?? null,
		minAccountAgeDays: minAccountAgeDays ?? config.minAccountAgeDays,
		kickUnverifiedHours: kickUnverifiedHours ?? config.kickUnverifiedHours,
	});
	db.save();

	await verifyChannel.send(panelPayload(guild));
	return { verifyChannel, unverified, hidden };
}

/** Expulsa a quienes llevan demasiado tiempo sin verificarse. */
async function kickStale(client) {
	for (const guild of client.guilds.cache.values()) {
		const config = db.guild(guild.id).verification;
		if (!config.enabled || !config.kickUnverifiedHours || !config.unverifiedRoleId) continue;
		const role = guild.roles.cache.get(config.unverifiedRoleId);
		if (!role) continue;
		const limit = Date.now() - config.kickUnverifiedHours * 3_600_000;
		for (const member of role.members.values()) {
			if (member.joinedTimestamp && member.joinedTimestamp < limit && member.kickable) {
				await dmUser(member.user, guild, `Has sido expulsado de **${guild.name}** por no completar la verificación en ${config.kickUnverifiedHours} h. Puedes volver a entrar cuando quieras.`);
				await member.kick('No completó la verificación a tiempo').catch(() => null);
				await sendLog(guild, embed(Colors.warning).setDescription(`⏰ ${member.user.tag} expulsado por no verificarse en ${config.kickUnverifiedHours} h.`), 'mod');
			}
		}
	}
	const now = Date.now();
	for (const [k, c] of challenges) if (c.expires < now) challenges.delete(k);
	for (const [k, t] of cooldowns) if (t < now) cooldowns.delete(k);
}

module.exports = { panelPayload, handleButton, handleModal, onJoin, onChannelCreate, setup, kickStale, completeVerification, isVerified };

// Comprobación de permisos usada por /verificacion
module.exports.requiredPermissions = [PermissionFlagsBits.ManageRoles, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.KickMembers];
