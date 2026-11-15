const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const db = require('../lib/db');
const punish = require('../lib/punish');
const { ok, fail, embed, Colors, parseDuration, formatDuration, checkHierarchy, truncate } = require('../lib/utils');
const { sendLog } = require('../lib/modlog');

const category = 'Moderación';

async function getMember(interaction, user) {
	return interaction.guild.members.cache.get(user.id) ?? interaction.guild.members.fetch(user.id).catch(() => null);
}

module.exports = [
	{
		category,
		data: new SlashCommandBuilder()
			.setName('ban')
			.setDescription('Banea a un usuario (permanente o temporal)')
			.setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
			.addUserOption((o) => o.setName('usuario').setDescription('Usuario a banear').setRequired(true))
			.addStringOption((o) => o.setName('motivo').setDescription('Motivo').setMaxLength(400))
			.addStringOption((o) => o.setName('duracion').setDescription('Duración del baneo, p.ej. 7d, 12h (vacío = permanente)'))
			.addIntegerOption((o) => o.setName('borrar_mensajes').setDescription('Borrar mensajes de los últimos X días (0-7)').setMinValue(0).setMaxValue(7)),
		async execute(interaction) {
			const user = interaction.options.getUser('usuario');
			const reason = interaction.options.getString('motivo') || 'Sin especificar';
			const durationText = interaction.options.getString('duracion');
			const durationMs = durationText ? parseDuration(durationText) : null;
			if (durationText && !durationMs) return fail(interaction, 'Duración no válida. Usa formatos como `30m`, `12h`, `7d`.');

			const member = await getMember(interaction, user);
			const error = checkHierarchy(interaction, member);
			if (error) return fail(interaction, error);

			await punish.ban(interaction.guild, user, {
				reason, moderator: interaction.user, durationMs,
				deleteSeconds: (interaction.options.getInteger('borrar_mensajes') ?? 0) * 86400,
			});
			return ok(interaction, `**${user.tag}** ha sido baneado${durationMs ? ` durante **${formatDuration(durationMs)}**` : ''}. Motivo: ${reason}`);
		},
	},
	{
		category,
		data: new SlashCommandBuilder()
			.setName('unban')
			.setDescription('Retira el baneo a un usuario')
			.setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
			.addStringOption((o) => o.setName('id').setDescription('ID del usuario').setRequired(true))
			.addStringOption((o) => o.setName('motivo').setDescription('Motivo')),
		async execute(interaction) {
			const id = interaction.options.getString('id').replace(/\D/g, '');
			const ban = await interaction.guild.bans.fetch(id).catch(() => null);
			if (!ban) return fail(interaction, 'Ese usuario no está baneado.');
			await punish.unban(interaction.guild, id, { reason: interaction.options.getString('motivo') || 'Sin especificar', moderator: interaction.user });
			return ok(interaction, `**${ban.user.tag}** ha sido desbaneado.`);
		},
	},
	{
		category,
		data: new SlashCommandBuilder()
			.setName('expulsar')
			.setDescription('Expulsa a un miembro del servidor')
			.setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
			.addUserOption((o) => o.setName('usuario').setDescription('Miembro a expulsar').setRequired(true))
			.addStringOption((o) => o.setName('motivo').setDescription('Motivo').setMaxLength(400)),
		async execute(interaction) {
			const member = await getMember(interaction, interaction.options.getUser('usuario'));
			if (!member) return fail(interaction, 'Ese usuario no está en el servidor.');
			const error = checkHierarchy(interaction, member);
			if (error) return fail(interaction, error);
			const reason = interaction.options.getString('motivo') || 'Sin especificar';
			await punish.kick(member, { reason, moderator: interaction.user });
			return ok(interaction, `**${member.user.tag}** ha sido expulsado. Motivo: ${reason}`);
		},
	},
	{
		category,
		data: new SlashCommandBuilder()
			.setName('aislar')
			.setDescription('Aísla (timeout) a un miembro durante un tiempo')
			.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
			.addUserOption((o) => o.setName('usuario').setDescription('Miembro a aislar').setRequired(true))
			.addStringOption((o) => o.setName('duracion').setDescription('Duración, p.ej. 10m, 2h, 1d (máx. 28d)').setRequired(true))
			.addStringOption((o) => o.setName('motivo').setDescription('Motivo').setMaxLength(400)),
		async execute(interaction) {
			const member = await getMember(interaction, interaction.options.getUser('usuario'));
			if (!member) return fail(interaction, 'Ese usuario no está en el servidor.');
			const error = checkHierarchy(interaction, member);
			if (error) return fail(interaction, error);
			const ms = parseDuration(interaction.options.getString('duracion'));
			if (!ms) return fail(interaction, 'Duración no válida. Usa formatos como `10m`, `2h`, `1d`.');
			if (ms > punish.MAX_TIMEOUT) return fail(interaction, 'El máximo son 28 días.');
			const reason = interaction.options.getString('motivo') || 'Sin especificar';
			await punish.timeout(member, ms, { reason, moderator: interaction.user });
			return ok(interaction, `**${member.user.tag}** aislado durante **${formatDuration(ms)}**. Motivo: ${reason}`);
		},
	},
	{
		category,
		data: new SlashCommandBuilder()
			.setName('desaislar')
			.setDescription('Quita el aislamiento a un miembro')
			.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
			.addUserOption((o) => o.setName('usuario').setDescription('Miembro').setRequired(true)),
		async execute(interaction) {
			const member = await getMember(interaction, interaction.options.getUser('usuario'));
			if (!member) return fail(interaction, 'Ese usuario no está en el servidor.');
			if (!member.isCommunicationDisabled()) return fail(interaction, 'Ese miembro no está aislado.');
			await member.timeout(null, `Por ${interaction.user.tag}`);
			const { logModAction } = require('../lib/modlog');
			await logModAction(interaction.guild, { action: 'untimeout', target: member.user, moderator: interaction.user, reason: 'Aislamiento retirado manualmente' });
			return ok(interaction, `Se ha retirado el aislamiento a **${member.user.tag}**.`);
		},
	},
	{
		category,
		data: new SlashCommandBuilder()
			.setName('warn')
			.setDescription('Advierte a un miembro (las sanciones se aplican solas al acumular advertencias)')
			.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
			.addUserOption((o) => o.setName('usuario').setDescription('Miembro').setRequired(true))
			.addStringOption((o) => o.setName('motivo').setDescription('Motivo').setRequired(true).setMaxLength(400)),
		async execute(interaction) {
			const member = await getMember(interaction, interaction.options.getUser('usuario'));
			if (!member) return fail(interaction, 'Ese usuario no está en el servidor.');
			const error = checkHierarchy(interaction, member);
			if (error) return fail(interaction, error);
			const reason = interaction.options.getString('motivo');
			const { count, escalation, warnId } = await punish.warn(member, { reason, moderator: interaction.user });
			let text = `**${member.user.tag}** ha sido advertido (\`${warnId}\`). Advertencias activas: **${count}**.`;
			if (escalation) {
				const names = { timeout: `aislado ${formatDuration(escalation.durationMs)}`, kick: 'expulsado', ban: 'baneado' };
				text += `\n⚖️ Sanción automática aplicada: **${names[escalation.action]}**.`;
			}
			return ok(interaction, text);
		},
	},
	{
		category,
		data: new SlashCommandBuilder()
			.setName('advertencias')
			.setDescription('Muestra las advertencias de un usuario')
			.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
			.addUserOption((o) => o.setName('usuario').setDescription('Usuario').setRequired(true)),
		async execute(interaction) {
			const user = interaction.options.getUser('usuario');
			const all = db.userWarnings(interaction.guild.id, user.id);
			const active = new Set(db.activeWarnings(interaction.guild.id, user.id).map((w) => w.id));
			if (!all.length) return ok(interaction, `**${user.tag}** no tiene advertencias.`, true);
			const lines = all.slice(-15).reverse().map((w) =>
				`${active.has(w.id) ? '🟡' : '⚪'} \`${w.id}\` <t:${Math.floor(w.at / 1000)}:R> · ${w.moderatorId ? `<@${w.moderatorId}>` : '🤖'} · ${truncate(w.reason, 120)}`,
			);
			return interaction.reply({
				embeds: [embed(Colors.warning)
					.setTitle(`Advertencias de ${user.tag}`)
					.setDescription(lines.join('\n'))
					.setFooter({ text: `Activas: ${active.size} · Total: ${all.length} · 🟡 activa ⚪ caducada` })],
				flags: MessageFlags.Ephemeral,
			});
		},
	},
	{
		category,
		data: new SlashCommandBuilder()
			.setName('quitarwarn')
			.setDescription('Elimina una advertencia o todas las de un usuario')
			.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
			.addUserOption((o) => o.setName('usuario').setDescription('Usuario').setRequired(true))
			.addStringOption((o) => o.setName('id').setDescription('ID de la advertencia (vacío = todas)')),
		async execute(interaction) {
			const user = interaction.options.getUser('usuario');
			const id = interaction.options.getString('id');
			if (id) {
				if (!db.removeWarning(interaction.guild.id, user.id, id)) return fail(interaction, 'No existe esa advertencia.');
				return ok(interaction, `Advertencia \`${id}\` eliminada de **${user.tag}**.`);
			}
			const count = db.clearWarnings(interaction.guild.id, user.id);
			return ok(interaction, `Se han eliminado **${count}** advertencias de **${user.tag}**.`);
		},
	},
	{
		category,
		data: new SlashCommandBuilder()
			.setName('purgar')
			.setDescription('Borra mensajes recientes del canal')
			.setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
			.addIntegerOption((o) => o.setName('cantidad').setDescription('Número de mensajes (1-100)').setRequired(true).setMinValue(1).setMaxValue(100))
			.addUserOption((o) => o.setName('usuario').setDescription('Borrar solo los de este usuario'))
			.addBooleanOption((o) => o.setName('solo_bots').setDescription('Borrar solo mensajes de bots')),
		async execute(interaction) {
			const amount = interaction.options.getInteger('cantidad');
			const user = interaction.options.getUser('usuario');
			const onlyBots = interaction.options.getBoolean('solo_bots');
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			let messages = await interaction.channel.messages.fetch({ limit: 100 });
			if (user) messages = messages.filter((m) => m.author.id === user.id);
			if (onlyBots) messages = messages.filter((m) => m.author.bot);
			const toDelete = [...messages.values()].slice(0, amount);
			const deleted = await interaction.channel.bulkDelete(toDelete, true);
			await sendLog(interaction.guild, embed(Colors.info).setDescription(`🧹 ${interaction.user} ha borrado **${deleted.size}** mensajes en ${interaction.channel}.`), 'mod');
			return interaction.editReply(`🧹 Se han borrado **${deleted.size}** mensajes${deleted.size < toDelete.length ? ' (los de más de 14 días no se pueden borrar en bloque)' : ''}.`);
		},
	},
	{
		category,
		data: new SlashCommandBuilder()
			.setName('modolento')
			.setDescription('Activa el modo lento en el canal')
			.setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
			.addIntegerOption((o) => o.setName('segundos').setDescription('Segundos entre mensajes (0 = desactivar)').setRequired(true).setMinValue(0).setMaxValue(21600)),
		async execute(interaction) {
			const seconds = interaction.options.getInteger('segundos');
			await interaction.channel.setRateLimitPerUser(seconds, `Por ${interaction.user.tag}`);
			return ok(interaction, seconds ? `Modo lento activado: **${seconds}s**.` : 'Modo lento desactivado.');
		},
	},
	{
		category,
		data: new SlashCommandBuilder()
			.setName('bloquear')
			.setDescription('Bloquea o desbloquea un canal para @everyone')
			.setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
			.addBooleanOption((o) => o.setName('bloquear').setDescription('true = bloquear, false = desbloquear').setRequired(true))
			.addChannelOption((o) => o.setName('canal').setDescription('Canal (por defecto, el actual)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
		async execute(interaction) {
			const channel = interaction.options.getChannel('canal') ?? interaction.channel;
			const lock = interaction.options.getBoolean('bloquear');
			await channel.permissionOverwrites.edit(interaction.guild.roles.everyone.id, { SendMessages: lock ? false : null }, { reason: `Por ${interaction.user.tag}` });
			if (channel.id !== interaction.channel.id || !lock) {
				await channel.send({ embeds: [embed(lock ? Colors.danger : Colors.success).setDescription(lock ? '🔒 Este canal ha sido bloqueado.' : '🔓 Este canal ha sido desbloqueado.')] }).catch(() => null);
			}
			return ok(interaction, `${channel} ${lock ? 'bloqueado 🔒' : 'desbloqueado 🔓'}.`);
		},
	},
];
